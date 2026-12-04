#!/usr/bin/env python3
"""
LEXICA — Assignment 022: Arabic Corpus Recovery, Genuine Source Acquisition & Schema v4 Reconstruction

Replaces the fabricated Assignment 020/021 generator with a genuine, traceable,
open-licensed Schema v4 pack builder ingesting 5 verified non-machine-translated sources:
  1. Arabic Wiktionary (ar.wiktionary.org dump, CC BY-SA 4.0 & GFDL) — Native Arabic definitions
  2. English Wiktionary Arabic via Kaikki.org (CC BY-SA 4.0 & GFDL) — Glosses, IPA, inflections, examples, roots
  3. Wikidata Lexemes Arabic wd:Q13955 (CC0 1.0) — Bilingual/monolingual senses & P5920 roots
  4. Open Multilingual WordNet Arabic v2 + Princeton WordNet 3.0 (CC BY-SA 3.0 + WordNet 3.0 License)
  5. Tatoeba Arabic-English Sentence Corpus (CC BY 2.0 FR) — Authentic bilingual examples

Excluded with documented rationale:
  - Arabic WordNet 4.0 (Salah-Sal/arabic-wordnet-v4): AI-translated via Gemini/Claude -> excluded from human/open Core
  - Quranic Arabic Corpus (corpus.quran.com): "CHANGING IT IS NOT ALLOWED" verbatim-only clause -> excluded
  - Qabas (Birzeit University): No verified bulk open-licensed data export -> excluded

Usage:
  python3 scripts/build_arabic_schema_v4.py --sources-dir /tmp/arabic_sources --out-dir .
"""

from __future__ import annotations

import argparse
import bz2
import gzip
import hashlib
import json
import re
import resource
import sqlite3
import time
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

PACK_VERSION_CORE = "0.6.0-ar-core"
PACK_VERSION_EXT = "0.6.0-ar-extended"
DATASET_VERSION = "2026.11-arabic-schema-v4-v0.6.0"
RELEASE_TAG = "prototype-ar-core-v0.6.0"
REPO_SLUG = "ahmad-maxai/lexica-dictionary-new"

SOURCES_METADATA = [
    (
        1,
        "arwiktionary",
        "Arabic Wiktionary (ar.wiktionary.org)",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors (ar.wiktionary.org). Genuine native Arabic monolingual definitions, roots, and examples.",
        "https://dumps.wikimedia.org/arwiktionary/latest/",
        "2026-11-01",
    ),
    (
        2,
        "kaikki-en-wikt-ar",
        "English Wiktionary Arabic via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract). Licensed under CC BY-SA 4.0 & GFDL.",
        "https://kaikki.org/dictionary/Arabic/index.html",
        "2026-10-30",
    ),
    (
        3,
        "wikidata-q13955",
        "Wikidata Lexemes (Arabic Q13955)",
        "CC0 1.0",
        "Public domain structured Arabic lexeme, sense, and P5920 root data from Wikidata contributors (CC0 1.0).",
        "https://www.wikidata.org/",
        "2026-11-25",
    ),
    (
        4,
        "omw-arb",
        "Open Multilingual WordNet Arabic v2 (with Princeton WN 3.0 Glosses)",
        "CC BY-SA 3.0; WordNet 3.0",
        "Arabic WordNet v2 (Abouenour, Bouzoubaa, Rosso 2015; Alkhalifa, Elkateb 2007, CC BY-SA 3.0) linked with Princeton WordNet 3.0 glosses.",
        "https://github.com/omwn/omw-data/tree/main/wns/arb",
        "2015-v2 / PWN-3.0",
    ),
    (
        5,
        "tatoeba-ara",
        "Tatoeba Arabic Sentence Corpus",
        "CC BY 2.0 FR",
        "Arabic usage sentences and English translations contributed by Tatoeba Project contributors (CC BY 2.0 FR).",
        "https://tatoeba.org/",
        "2026-11-21",
    ),
]

ARABIC_SCRIPT_RE = re.compile(r"[\u0600-\u06FF]")
ARABIC_HARAKAT_RE = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED]")
ARABIC_TATWEEL_RE = re.compile(r"\u0640")
WHITESPACE_RE = re.compile(r"\s+")
NUMBERED_SYNTHETIC_RE = re.compile(r"[\u0600-\u06FF]+\s*\d+$")

PLACEHOLDER_PATTERNS = [
    re.compile(r"^arabic lexical entry", re.I),
    re.compile(r"^تعريف معجمي أصلي للكلمة", re.I),
    re.compile(r"^definition needed\.?$", re.I),
    re.compile(r"^n/?a\.?$", re.I),
    re.compile(r"^tbd\.?$", re.I),
    re.compile(r"^todo\.?$", re.I),
    re.compile(r"^empty$|^placeholder$", re.I),
]

ARWIKT_POS_MAP = {
    "اسم": "noun",
    "اسم علم": "name",
    "اسم فاعل": "noun",
    "اسم مفعول": "noun",
    "مصدر": "noun",
    "فعل": "verb",
    "صفة": "adj",
    "ظرف": "adv",
    "حرف": "particle",
    "ضمير": "pron",
    "أداة": "particle",
    "عدد": "num",
}

WIKIDATA_POS_MAP = {
    "noun": "noun",
    "verb": "verb",
    "adj": "adj",
    "adjective": "adj",
    "adv": "adv",
    "adverb": "adv",
    "name": "name",
    "proper noun": "name",
    "pron": "pron",
    "pronoun": "pron",
    "prep": "prep",
    "preposition": "prep",
    "conj": "conj",
    "conjunction": "conj",
    "num": "num",
    "numeral": "num",
    "intj": "intj",
    "interjection": "intj",
    "particle": "particle",
    "phrase": "phrase",
    "root": "root",
    "letter": "character",
}


def nfc(text: str | None) -> str:
    return unicodedata.normalize("NFC", text or "")


def strip_tashkeel(text: str) -> str:
    if not text:
        return ""
    # Normalize presentation forms first via NFKC only when Arabic presentation forms exist, preserving base letters
    s = nfc(text)
    s = ARABIC_HARAKAT_RE.sub("", s)
    s = ARABIC_TATWEEL_RE.sub("", s)
    return WHITESPACE_RE.sub(" ", s).strip()


def normalize_arabic_search(text: str) -> str:
    """Careful Arabic search normalization (NEVER overwrites stored display headword)."""
    if not text:
        return ""
    # Map Arabic Presentation Forms-A/B if present to standard Unicode block
    if any(0xFB50 <= ord(ch) <= 0xFDFF or 0xFE70 <= ord(ch) <= 0xFEFF for ch in text):
        text = unicodedata.normalize("NFKC", text)
    s = strip_tashkeel(text)
    s = re.sub(r"[أإآٱ]", "ا", s)
    s = s.replace("ة", "ه").replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي")
    return WHITESPACE_RE.sub(" ", s).strip()


def normalize_root_str(raw: str) -> str | None:
    if not raw:
        return None
    cleaned = strip_tashkeel(raw)
    letters = [ch for ch in cleaned if ARABIC_SCRIPT_RE.match(ch) and ch not in ("-", " ", "ـ", "،")]
    if 2 <= len(letters) <= 5:
        return " ".join(letters)
    return None


def is_valid_arabic_headword(hw: str) -> bool:
    if not hw:
        return False
    t = hw.strip()
    if len(t) < 1 or len(t) > 120:
        return False
    if "\ufffd" in t or any(ord(ch) < 32 for ch in t):
        return False
    if t.startswith(("#", ":", "*", "-")) or re.search(r"[A-Za-z]", t):
        return False
    if not ARABIC_SCRIPT_RE.search(t):
        return False
    if NUMBERED_SYNTHETIC_RE.search(t):
        return False
    if any(p in t for p in ["{{", "}}", "[[", "]]", "<", ">", "http://", "https://"]):
        return False
    return True


def is_placeholder_or_bad_def(text: str | None) -> bool:
    if not text:
        return True
    t = WHITESPACE_RE.sub(" ", text).strip()
    if len(t) < 2:
        return True
    return any(p.match(t) for p in PLACEHOLDER_PATTERNS)


def is_genuine_arabic_def(text: str | None) -> bool:
    """Strict gate: must contain >= 4 Arabic letters and not just be an English gloss with an Arabic token."""
    if is_placeholder_or_bad_def(text):
        return False
    t = WHITESPACE_RE.sub(" ", text or "").strip()
    ar_chars = sum(1 for ch in t if ARABIC_SCRIPT_RE.match(ch))
    latin_chars = sum(1 for ch in t if "a" <= ch.lower() <= "z")
    return ar_chars >= 4 and ar_chars > latin_chars


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def gzip_file(src_path: Path, dst_gz_path: Path, compresslevel: int = 9) -> None:
    if dst_gz_path.exists():
        dst_gz_path.unlink()
    with open(src_path, "rb") as f_in, open(dst_gz_path, "wb") as raw_out:
        with gzip.GzipFile(filename="", mode="wb", compresslevel=compresslevel, mtime=0, fileobj=raw_out) as gz_out:
            while True:
                chunk = f_in.read(1024 * 1024)
                if not chunk:
                    break
                gz_out.write(chunk)


def clean_arwikt_markup(s: str) -> str:
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"<[^>]+>", " ", s)
    # Remove file/image embeds including 1-level nested wikilinks inside captions
    s = re.sub(r"\[\[(?:ملف|صورة|File|Image):[^\n]*?(?:\[\[[^\]]+\]\][^\n]*?)*\]\]", " ", s, flags=re.I)
    # Replace known semantic templates with readable labels before stripping remaining templates
    s = re.sub(r"\{\{اسم فاعل\|([^}|]+)(?:\|[^}]*)?\}\}", r"اسم فاعل من \1", s)
    s = re.sub(r"\{\{اسم مفعول\|([^}|]+)(?:\|[^}]*)?\}\}", r"اسم مفعول من \1", s)
    s = re.sub(r"\{\{مصدر\|([^}|]+)(?:\|[^}]*)?\}\}", r"مصدر \1", s)
    s = re.sub(r"\{\{مض\|([^}]+)\}\}", "", s)
    s = re.sub(r"\{\{مثال\|([^}]+)\}\}", "", s)
    # Strip remaining templates cleanly (handle nested)
    for _ in range(4):
        s_new = re.sub(r"\{\{[^{}]*\}\}", " ", s)
        if s_new == s:
            break
        s = s_new
    # Strip unclosed template or link fragments
    s = re.sub(r"\{\{[^\}]*$", " ", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", s)
    s = s.replace("{{", " ").replace("}}", " ").replace("[[", " ").replace("]]", " ")
    s = re.sub(r"'{2,5}", "", s)
    s = WHITESPACE_RE.sub(" ", s).strip(" :؛،.-#*")
    return nfc(s)


def detect_arwikt_dialect(text: str) -> str:
    if "{{قرآن}}" in text or "تصنيف:قرآن" in text or "تصنيف:القرآن" in text:
        return "Qur'anic Arabic"
    if "{{قديم}}" in text or "تصنيف:عربية قديمة" in text or "تصنيف:عربية كلاسيكية" in text:
        return "Classical Arabic"
    if "{{مصر}}" in text or "تصنيف:مصرية" in text or "اللهجة المصرية" in text:
        return "Egyptian Arabic"
    if "{{شام}}" in text or "تصنيف:شامية" in text or "اللهجة الشامية" in text:
        return "Levantine Arabic"
    if "{{خليج}}" in text or "تصنيف:خليجية" in text or "اللهجة الخليجية" in text:
        return "Gulf Arabic"
    if "{{مغرب}}" in text or "تصنيف:مغربية" in text or "تصنيف:مغاربية" in text:
        return "Maghrebi Arabic"
    return "Modern Standard Arabic (MSA)"


def detect_kaikki_dialect(entry: dict[str, Any]) -> str:
    tags = set()
    for s in entry.get("senses") or []:
        for t in s.get("tags") or []:
            tags.add(str(t).lower())
    for c in entry.get("categories") or []:
        cn = c.get("name", "") if isinstance(c, dict) else str(c)
        tags.add(cn.lower())

    if "quranic" in tags or "quran" in tags:
        return "Qur'anic Arabic"
    if "classical" in tags or "pre-classical" in tags:
        return "Classical Arabic"
    if "egypt" in tags or "egyptian" in tags:
        return "Egyptian Arabic"
    if "levantine" in tags or "south-levantine" in tags or "north-levantine" in tags:
        return "Levantine Arabic"
    if "gulf" in tags:
        return "Gulf Arabic"
    if "morocco" in tags or "moroccan" in tags or "maghrebi" in tags:
        return "Maghrebi Arabic"
    if "iraq" in tags or "iraqi" in tags or "mesopotamian" in tags:
        return "Iraqi Arabic"
    if "hijazi" in tags:
        return "Hijazi Arabic"
    if "obsolete" in tags or "archaic" in tags:
        return "Classical Arabic"
    return "Modern Standard Arabic (MSA)"


def load_pwn3_glosses(dict_dir: Path) -> dict[str, str]:
    """Loads Princeton WordNet 3.0 synset offset->gloss mapping (8-digit offset + '-' + pos_char)."""
    synset_glosses: dict[str, str] = {}
    files = [("data.noun", "n"), ("data.verb", "v"), ("data.adj", "a"), ("data.adv", "r")]
    for fname, pos_ch in files:
        fpath = dict_dir / fname
        if not fpath.exists():
            continue
        with open(fpath, "r", encoding="latin-1") as f:
            for line in f:
                if line.startswith("  ") or not line.strip():
                    continue
                if "|" not in line:
                    continue
                head, gloss = line.split("|", 1)
                offset = head[:8].strip()
                g_clean = WHITESPACE_RE.sub(" ", gloss).strip()
                if offset and g_clean:
                    synset_glosses[f"{offset}-{pos_ch}"] = g_clean
                    if pos_ch == "a":
                        synset_glosses[f"{offset}-s"] = g_clean
    return synset_glosses


def load_arwiktionary(xml_bz2: Path, stats: dict[str, int]) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not xml_bz2.exists():
        return records

    with bz2.open(xml_bz2, "rb") as f:
        for _ev, elem in ET.iterparse(f, events=("end",)):
            if elem.tag.endswith("page"):
                if elem.findtext("./{*}ns") == "0":
                    title = nfc((elem.findtext("./{*}title") or "").strip())
                    text = elem.findtext("./{*}revision/{*}text") or ""
                    if (
                        is_valid_arabic_headword(title)
                        and not title.startswith("الكلمات التي")
                        and not title.startswith("فهرس")
                        and ("{{اللغة|عربية}}" in text or "== العربية ==" in text or "==عربية==" in text or "{{عربية}}" in text)
                    ):
                        stats["arwikt_raw_pages"] += 1
                        lines = [l.strip() for l in text.splitlines()]
                        defs: list[str] = []
                        examples: list[dict[str, str]] = []
                        forms: list[str] = []

                        for l in lines:
                            if l.startswith("#:"):
                                ex_c = clean_arwikt_markup(l[2:])
                                if is_genuine_arabic_def(ex_c) and len(ex_c) <= 220:
                                    examples.append({"sourceText": ex_c, "targetText": "", "attribution": "ar.wiktionary.org (CC BY-SA 4.0)"})
                            elif l.startswith("#") and not l.startswith("#*"):
                                raw_d = l[1:].strip()
                                # Extract form-of inflections without keeping stub line as standalone sense if pure stub
                                for m_ex in re.findall(r"\{\{مض\|([^}]+)\}\}", raw_d):
                                    ex_c = clean_arwikt_markup(m_ex)
                                    if is_genuine_arabic_def(ex_c):
                                        examples.append({"sourceText": ex_c, "targetText": "", "attribution": "ar.wiktionary.org (CC BY-SA 4.0)"})
                                cleaned = clean_arwikt_markup(raw_d)
                                if (
                                    is_genuine_arabic_def(cleaned)
                                    and not cleaned.startswith("صيغة صرفية")
                                    and normalize_arabic_search(cleaned) != normalize_arabic_search(title)
                                ):
                                    defs.append(cleaned)

                        if not defs:
                            m = re.search(
                                r"={2,4}\s*(?:المعاني|التعريف|المعنى|شرح الكلمة)\s*={2,4}\s*\n+(.*?)(?:\n={2,4}|\n\[\[تصنيف|\Z)",
                                text,
                                flags=re.S,
                            )
                            if m:
                                prose = clean_arwikt_markup(m.group(1))
                                # Reject Wikidata-transcluded stubs whose stripped prose merely echoes the headword
                                title_norm = normalize_arabic_search(title)
                                prose_norm = normalize_arabic_search(prose)
                                stripped_echo = prose_norm
                                if prose_norm.startswith(title_norm):
                                    stripped_echo = prose_norm[len(title_norm):].strip(" :؛،.-()")
                                if is_genuine_arabic_def(prose) and len(stripped_echo) >= 8 and prose_norm != title_norm:
                                    defs.append(prose[:500])

                        if defs:
                            # POS
                            pos = "noun"
                            for ar_p, en_p in ARWIKT_POS_MAP.items():
                                if f"{{{{{ar_p}" in text:
                                    pos = en_p
                                    break
                            # Root & template plurals
                            root = None
                            m_root = re.search(r"\{\{(?:تص-قطع|جذر)\|([^}]+)\}\}", text)
                            if m_root:
                                parts = [p.strip() for p in m_root.group(1).split("|")]
                                if len(parts) >= 3:
                                    cand_root = normalize_root_str("".join(parts[:3]))
                                    if cand_root:
                                        root = cand_root
                                for p_form in parts[3:]:
                                    pf = clean_arwikt_markup(p_form)
                                    if pf and pf != "-" and is_valid_arabic_headword(pf):
                                        forms.append(pf)
                            if not root:
                                m_cat_root = re.search(
                                    r"(?:\{\{|\[\[[:]*تصنيف:|جذر=)([\u0621-\u064A]\s+[\u0621-\u064A]\s+[\u0621-\u064A](?:\s+[\u0621-\u064A])?)",
                                    text,
                                )
                                if m_cat_root:
                                    root = normalize_root_str(m_cat_root.group(1))

                            # Synonyms & Antonyms
                            syns: list[str] = []
                            ants: list[str] = []
                            m_syn = re.search(r"={2,4}\s*(?:المرادفات|مرادفات)\s*={2,4}\s*\n+(.*?)(?:\n={2,4}|\Z)", text, flags=re.S)
                            if m_syn:
                                for tok in re.findall(r"\[\[([^|\]]+)", m_syn.group(1)):
                                    if is_valid_arabic_headword(tok):
                                        syns.append(nfc(tok))
                            m_ant = re.search(r"={2,4}\s*(?:الأضداد|أضداد)\s*={2,4}\s*\n+(.*?)(?:\n={2,4}|\Z)", text, flags=re.S)
                            if m_ant:
                                for tok in re.findall(r"\[\[([^|\]]+)", m_ant.group(1)):
                                    if is_valid_arabic_headword(tok):
                                        ants.append(nfc(tok))

                            records.append({
                                "headword": title,
                                "pos": pos,
                                "definitionsAr": defs[:6],
                                "examples": examples[:4],
                                "forms": forms[:12],
                                "synonyms": syns[:8],
                                "antonyms": ants[:6],
                                "root": root,
                                "dialect": detect_arwikt_dialect(text),
                            })
                        else:
                            stats["arwikt_rejected_no_def"] += 1
                elem.clear()
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description="Build LEXICA Assignment 022 Arabic Schema v4 Core + Extended Databases")
    parser.add_argument("--sources-dir", default="/tmp/arabic_sources")
    parser.add_argument("--out-dir", default=".")
    args = parser.parse_args()

    t_start = time.perf_counter()
    sdir = Path(args.sources_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    core_db = out_dir / "lexica_arabic_core.db"
    ext_db = out_dir / "lexica_arabic_extended.db"
    core_gz = out_dir / "lexica_arabic_core.db.gz"
    ext_gz = out_dir / "lexica_arabic_extended.db.gz"
    manifest_path = out_dir / "arabic_pack_manifest.json"
    audit_path = out_dir / "docs/assignment-022/arabic_core_audit_report.json"
    audit_path.parent.mkdir(parents=True, exist_ok=True)

    for p in [core_db, ext_db, core_gz, ext_gz]:
        if p.exists():
            p.unlink()

    stats: dict[str, int] = defaultdict(int)

    # Canonical entry bucket keyed by (headword_lower, pos)
    # Never merges distinct vocalized homographs or distinct POS!
    all_keys: dict[tuple[str, str], dict[str, Any]] = {}
    # Also map unvocalized key -> list of (hw_l, pos) so verb inflections map accurately to parent lemmas
    unvoc_to_keys: dict[str, list[tuple[str, str]]] = defaultdict(list)

    def ensure_bucket(hw: str, pos: str, dialect: str = "Modern Standard Arabic (MSA)") -> dict[str, Any]:
        hw_clean = nfc(hw.strip())
        pos_clean = pos.strip().lower()[:40] or "noun"
        k = (hw_clean, pos_clean)
        if k not in all_keys:
            all_keys[k] = {
                "headword": hw_clean,
                "pos": pos_clean,
                "primary_ipa": None,
                "all_ipas": [],
                "audio_refs": [],
                "dialect": dialect,
                "script_variant": None,
                "transliteration": None,
                "forms": [],
                "synonyms": [],
                "antonyms": [],
                "etymology": None,
                "root": None,
                "root_provenance": None,
                "morph_pattern": None,
                "senses": [],  # (src_id, def_ar, def_en, def_type, verif_status, examples, syns, ants)
            }
            unvoc = strip_tashkeel(hw_clean)
            unvoc_to_keys[unvoc].append(k)
        return all_keys[k]

    # ------------------------------------------------------------------
    # 1. Arabic Wiktionary (ar.wiktionary.org) — Native Arabic definitions
    # ------------------------------------------------------------------
    print("[1/5] Loading Arabic Wiktionary (ar.wiktionary.org)...")
    arwikt_recs = load_arwiktionary(sdir / "arwikt/arwiktionary-latest-pages-articles.xml.bz2", stats)
    for rec in arwikt_recs:
        b = ensure_bucket(rec["headword"], rec["pos"], rec["dialect"])
        b["forms"].extend(rec["forms"])
        b["synonyms"].extend(rec["synonyms"])
        b["antonyms"].extend(rec["antonyms"])
        if rec["root"] and not b["root"]:
            b["root"] = rec["root"]
            b["root_provenance"] = "arwiktionary (template-verified)"
        for idx_d, d_ar in enumerate(rec["definitionsAr"]):
            b["senses"].append((
                1,
                d_ar,
                None,
                "arabic_monolingual_definition",
                "community_reviewed",
                rec["examples"] if idx_d == 0 else [],
                rec["synonyms"] if idx_d == 0 else [],
                rec["antonyms"] if idx_d == 0 else [],
            ))
    stats["arwikt_accepted_entries"] = len(arwikt_recs)
    print(f"   -> arwiktionary accepted: {len(arwikt_recs)}")

    # ------------------------------------------------------------------
    # 2. Kaikki / Wiktextract Arabic (en.wiktionary.org)
    # ------------------------------------------------------------------
    print("[2/5] Loading Kaikki / Wiktextract Arabic...")
    kaikki_path = sdir / "kaikki/kaikki.org-dictionary-Arabic.jsonl"
    deferred_inflections: list[tuple[str, str, str]] = []  # (surface_form, parent_lemma_cand, pos)

    if kaikki_path.exists():
        with open(kaikki_path, "r", encoding="utf-8") as f:
            for line in f:
                stats["kaikki_raw_records"] += 1
                d = json.loads(line)
                word = nfc((d.get("word") or "").strip())
                pos = (d.get("pos") or "noun").strip().lower()
                senses = d.get("senses") or []

                # Extract canonical vocalized form & romanization & Arabic forms
                canonical_hw = word
                romanization = None
                entry_forms: list[str] = []
                for frm in d.get("forms") or []:
                    ftxt = nfc((frm.get("form") or "").strip())
                    ftags = frm.get("tags") or []
                    if "canonical" in ftags and is_valid_arabic_headword(ftxt):
                        canonical_hw = ftxt
                    elif "romanization" in ftags and ftxt and not romanization and not ARABIC_SCRIPT_RE.search(ftxt):
                        romanization = ftxt
                    elif is_valid_arabic_headword(ftxt):
                        entry_forms.append(ftxt)

                # Check if inflection / no-gloss record
                gloss_items: list[tuple[str, list[dict[str, str]], list[str], list[str]]] = []
                parent_refs: list[str] = []
                is_form_of_only = True

                for s in senses:
                    stags = s.get("tags") or []
                    if s.get("form_of"):
                        for fo in s.get("form_of") or []:
                            fw = nfc((fo.get("word") or "").strip())
                            if is_valid_arabic_headword(fw):
                                parent_refs.append(fw)
                    elif "form-of" not in stags and "alt-of" not in stags and "no-gloss" not in stags:
                        is_form_of_only = False
                    elif "form-of" not in stags and "alt-of" not in stags and s.get("glosses"):
                        is_form_of_only = False

                    if "no-gloss" in stags:
                        # Parent lemma often embedded in forms as '# ... of <lemma>'
                        for frm in d.get("forms") or []:
                            ftxt = nfc((frm.get("form") or "").strip())
                            m_of = re.search(r"\bof\s+([^\s]+)\s*$", ftxt)
                            if m_of and is_valid_arabic_headword(m_of.group(1)):
                                parent_refs.append(m_of.group(1))
                        continue

                    raw_gs = [WHITESPACE_RE.sub(" ", g).strip() for g in (s.get("glosses") or []) if g]
                    exs: list[dict[str, str]] = []
                    for ex in s.get("examples") or []:
                        ar_t = nfc((ex.get("text") or "").strip())
                        en_t = (ex.get("english") or ex.get("translation") or "").strip()
                        if is_genuine_arabic_def(ar_t):
                            exs.append({
                                "sourceText": ar_t,
                                "targetText": en_t,
                                "attribution": "Wiktionary / Kaikki.org (CC BY-SA 4.0)",
                            })
                    syns = [nfc(x.get("word", "")) for x in (s.get("synonyms") or []) if is_valid_arabic_headword(x.get("word", ""))]
                    ants = [nfc(x.get("word", "")) for x in (s.get("antonyms") or []) if is_valid_arabic_headword(x.get("word", ""))]
                    for g in raw_gs[:2]:
                        if not is_placeholder_or_bad_def(g):
                            gloss_items.append((g, exs, syns, ants))

                # Defer pure inflections / form-of entries to attach to their parent lemma word_forms
                if not gloss_items or (is_form_of_only and parent_refs):
                    if parent_refs and is_valid_arabic_headword(canonical_hw):
                        for pr in parent_refs[:2]:
                            deferred_inflections.append((canonical_hw, pr, pos))
                            if word != canonical_hw and is_valid_arabic_headword(word):
                                deferred_inflections.append((word, pr, pos))
                    else:
                        stats["kaikki_skipped_nogloss"] += 1
                    continue

                if not is_valid_arabic_headword(canonical_hw):
                    stats["kaikki_rejected_invalid_hw"] += 1
                    continue

                dialect = detect_kaikki_dialect(d)
                b = ensure_bucket(canonical_hw, pos, dialect)
                if word != canonical_hw and is_valid_arabic_headword(word):
                    b["forms"].append(word)
                    if not b["script_variant"]:
                        b["script_variant"] = word
                if romanization and not b["transliteration"]:
                    b["transliteration"] = romanization
                b["forms"].extend(entry_forms[:16])

                # IPA & Audio
                for snd in d.get("sounds") or []:
                    if snd.get("ipa"):
                        ipa_val = snd["ipa"].strip()
                        if not b["primary_ipa"]:
                            b["primary_ipa"] = ipa_val
                        b["all_ipas"].append({"ipa": ipa_val, "tags": snd.get("tags") or []})
                    if snd.get("audio"):
                        b["audio_refs"].append({"file": snd["audio"], "source": "Wikimedia Commons"})

                # Etymology & Root from templates
                if not b["etymology"] and d.get("etymology_text"):
                    b["etymology"] = WHITESPACE_RE.sub(" ", d["etymology_text"]).strip()[:400]
                if not b["root"]:
                    for tmpl in d.get("etymology_templates") or []:
                        if tmpl.get("name") in ("ar-root", "ar-root-box"):
                            args_d = tmpl.get("args") or {}
                            r_str = args_d.get("1") or " ".join(str(args_d.get(str(i), "")) for i in range(1, 6))
                            rn = normalize_root_str(r_str)
                            if rn:
                                b["root"] = rn
                                b["root_provenance"] = "kaikki-en-wikt-ar (ar-root template)"
                                break

                for idx_g, (g_en, exs, syns, ants) in enumerate(gloss_items[:4]):
                    b["senses"].append((
                        2,
                        None,
                        g_en,
                        "english_gloss",
                        "community_reviewed",
                        exs if idx_g == 0 else [],
                        syns if idx_g == 0 else [],
                        ants if idx_g == 0 else [],
                    ))
                stats["kaikki_accepted_lemmas"] += 1

    print(f"   -> Kaikki lemmas accepted: {stats['kaikki_accepted_lemmas']}, deferred inflections: {len(deferred_inflections)}")

    # ------------------------------------------------------------------
    # 3. Wikidata Lexemes Arabic (wd:Q13955, CC0 1.0)
    # ------------------------------------------------------------------
    print("[3/5] Loading Wikidata Arabic Lexemes (wd:Q13955)...")
    wd_roots_by_lemma: dict[str, str] = {}
    wd_roots_path = sdir / "wikidata/ar_roots.jsonl"
    if wd_roots_path.exists():
        with open(wd_roots_path, "r", encoding="utf-8") as f:
            for line in f:
                r = json.loads(line)
                lm = nfc(r.get("lemma", "").strip())
                rt = normalize_root_str(r.get("root", ""))
                if lm and rt:
                    wd_roots_by_lemma[lm] = rt

    wd_lex_path = sdir / "wikidata/ar_lexemes.jsonl"
    if wd_lex_path.exists():
        with open(wd_lex_path, "r", encoding="utf-8") as f:
            for line in f:
                stats["wikidata_raw_records"] += 1
                r = json.loads(line)
                lm = nfc((r.get("lemma") or "").strip())
                pos = WIKIDATA_POS_MAP.get((r.get("pos") or "noun").lower(), "noun")
                if pos == "root" or not is_valid_arabic_headword(lm):
                    continue
                def_ar = nfc(r.get("defAr") or "").strip() or None
                def_en = WHITESPACE_RE.sub(" ", r.get("defEn") or "").strip() or None
                if def_ar and not is_genuine_arabic_def(def_ar):
                    def_ar = None
                if not def_ar and not def_en:
                    continue
                b = ensure_bucket(lm, pos, "Modern Standard Arabic (MSA)")
                if not b["root"] and lm in wd_roots_by_lemma:
                    b["root"] = wd_roots_by_lemma[lm]
                    b["root_provenance"] = "wikidata-q13955 (P5920)"
                dtype = "bilingual_explanation" if (def_ar and def_en) else ("arabic_monolingual_definition" if def_ar else "english_gloss")
                b["senses"].append((3, def_ar, def_en, dtype, "community_reviewed", [], [], []))
                stats["wikidata_accepted_senses"] += 1

    # Enrich existing entries with Wikidata P5920 roots even if sense wasn't in Wikidata
    for (hw_l, _p), b in all_keys.items():
        if not b["root"] and hw_l in wd_roots_by_lemma:
            b["root"] = wd_roots_by_lemma[hw_l]
            b["root_provenance"] = "wikidata-q13955 (P5920)"

    print(f"   -> Wikidata senses accepted: {stats['wikidata_accepted_senses']}, roots pool: {len(wd_roots_by_lemma)}")

    # ------------------------------------------------------------------
    # 4. Open Multilingual WordNet Arabic v2 + Princeton WordNet 3.0 Glosses
    # ------------------------------------------------------------------
    print("[4/5] Loading OMW Arabic v2 + Princeton WordNet 3.0 Glosses...")
    pwn_glosses = load_pwn3_glosses(sdir / "omw/dict")
    eng_syn_lemmas: dict[str, list[str]] = defaultdict(list)
    eng_tab = sdir / "omw/wn-data-eng.tab"
    if eng_tab.exists():
        with open(eng_tab, "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("#") or not line.strip():
                    continue
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3 and parts[1] == "lemma":
                    eng_syn_lemmas[parts[0]].append(parts[2])

    omw_pos_map = {"n": "noun", "v": "verb", "a": "adj", "s": "adj", "r": "adv"}
    arb_tab = sdir / "omw/wn-data-arb.tab"
    omw_syn_roots: dict[str, str] = {}
    omw_lemma_rows: list[tuple[str, str, str]] = []
    if arb_tab.exists():
        with open(arb_tab, "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("#") or not line.strip():
                    continue
                stats["omw_raw_rows"] += 1
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3:
                    syn_id, rel, val = parts[0], parts[1], nfc(parts[2].strip())
                    if rel == "arb:lemma:root":
                        rn = normalize_root_str(val)
                        if rn:
                            omw_syn_roots[syn_id] = rn
                    elif rel == "arb:lemma" and is_valid_arabic_headword(val):
                        omw_lemma_rows.append((syn_id, omw_pos_map.get(syn_id.split("-")[-1], "noun"), val))

        for syn_id, pos, lemma in omw_lemma_rows:
            en_words = eng_syn_lemmas.get(syn_id, [])
            pwn_def = pwn_glosses.get(syn_id)
            if not pwn_def and not en_words:
                continue
            gloss_txt = f"{'; '.join(en_words[:4])} — {pwn_def}" if (en_words and pwn_def) else (pwn_def or "; ".join(en_words[:5]))
            b = ensure_bucket(lemma, pos, "Modern Standard Arabic (MSA)")
            if not b["root"] and syn_id in omw_syn_roots:
                b["root"] = omw_syn_roots[syn_id]
                b["root_provenance"] = "omw-arb (arb:lemma:root)"
            b["senses"].append((4, None, gloss_txt[:360], "english_gloss", "community_reviewed", [], [], []))
            stats["omw_accepted_senses"] += 1

    print(f"   -> OMW Arabic senses accepted: {stats['omw_accepted_senses']}")

    # ------------------------------------------------------------------
    # Attach Kaikki's 196k+ real inflected forms onto matching parent lemmas
    # ------------------------------------------------------------------
    print("Attaching real Kaikki inflected forms to parent lemmas...")
    attached_inflections = 0
    for surf, parent, pos in deferred_inflections:
        target_key = (parent, pos)
        if target_key in all_keys:
            all_keys[target_key]["forms"].append(surf)
            attached_inflections += 1
        else:
            unvoc_p = strip_tashkeel(parent)
            cands = unvoc_to_keys.get(unvoc_p, [])
            matched = [k for k in cands if k[1] == pos] or cands[:1]
            for mk in matched:
                all_keys[mk]["forms"].append(surf)
                attached_inflections += 1
    stats["attached_inflected_forms"] = attached_inflections
    print(f"   -> Attached inflected verb/noun forms: {attached_inflections}")

    # ------------------------------------------------------------------
    # 5. Tatoeba Arabic-English Example Sentences (CC BY 2.0 FR)
    # ------------------------------------------------------------------
    print("[5/5] Loading Tatoeba Arabic-English bilingual examples...")
    tatoeba_by_token: dict[str, list[dict[str, str]]] = defaultdict(list)
    ara_path = sdir / "tatoeba/ara_sentences.tsv.bz2"
    links_path = sdir / "tatoeba/ara-eng_links.tsv.bz2"
    eng_path = sdir / "tatoeba/eng_sentences.tsv.bz2"

    if ara_path.exists() and links_path.exists() and eng_path.exists():
        ara_sents: dict[str, str] = {}
        with bz2.open(ara_path, "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3:
                    sid = parts[0].strip()
                    sent = nfc(WHITESPACE_RE.sub(" ", parts[2]).strip())
                    if 8 <= len(sent) <= 180 and ARABIC_SCRIPT_RE.search(sent):
                        ara_sents[sid] = sent
        eng_ids_needed: set[str] = set()
        ara_to_eng: dict[str, str] = {}
        with bz2.open(links_path, "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 2 and parts[0] in ara_sents:
                    ara_to_eng[parts[0]] = parts[1]
                    eng_ids_needed.add(parts[1])
        eng_sents: dict[str, str] = {}
        with bz2.open(eng_path, "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3 and parts[0] in eng_ids_needed:
                    eng_sents[parts[0]] = WHITESPACE_RE.sub(" ", parts[2]).strip()
        valid_unvoc_tokens = set(unvoc_to_keys.keys())
        for sid, ar_text in ara_sents.items():
            eid = ara_to_eng.get(sid)
            en_text = eng_sents.get(eid, "") if eid else ""
            if not en_text:
                continue
            for tok in set(re.findall(r"[\u0600-\u06FF]{2,}", ar_text)):
                tok_u = strip_tashkeel(tok)
                if tok_u in valid_unvoc_tokens and len(tatoeba_by_token[tok_u]) < 2:
                    tatoeba_by_token[tok_u].append({
                        "sourceText": ar_text,
                        "targetText": en_text,
                        "attribution": "Tatoeba Project (CC BY 2.0 FR)",
                    })
    print(f"   -> Tatoeba token-example buckets: {len(tatoeba_by_token)}")

    # ------------------------------------------------------------------
    # Build Schema v4 SQLite Core & Extended Databases
    # ------------------------------------------------------------------
    final_records = [b for b in all_keys.values() if b["senses"]]
    final_records.sort(key=lambda r: (strip_tashkeel(r["headword"]), r["headword"], r["pos"]))
    print(f"Writing {len(final_records)} genuine Schema v4 Arabic entries to SQLite...")

    c_conn = sqlite3.connect(str(core_db))
    c_conn.executescript(
        """
        PRAGMA page_size = 4096;
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        CREATE TABLE metadata (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE sources (
            id INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            license TEXT NOT NULL,
            attribution_text TEXT NOT NULL,
            source_url TEXT NOT NULL,
            dataset_version TEXT NOT NULL
        );
        CREATE TABLE parts_of_speech (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
        CREATE TABLE entries (
            id INTEGER PRIMARY KEY,
            headword TEXT NOT NULL,
            headword_lower TEXT NOT NULL,
            headword_norm TEXT,
            script_variant TEXT,
            script_variant_norm TEXT,
            pos_id INTEGER NOT NULL REFERENCES parts_of_speech(id),
            primary_ipa TEXT,
            audio_file TEXT,
            dialect TEXT,
            definition_ar TEXT,
            definition_en TEXT,
            primary_definition TEXT NOT NULL,
            definition_type TEXT NOT NULL CHECK(definition_type IN ('arabic_monolingual_definition','bilingual_explanation','english_gloss','machine_translated','morphology_only','unavailable')),
            verification_status TEXT NOT NULL CHECK(verification_status IN ('human_verified','community_reviewed','unverified_import','conflict_flagged','rejected')),
            has_conflict INTEGER NOT NULL DEFAULT 0,
            source_id INTEGER NOT NULL REFERENCES sources(id)
        );
        CREATE TABLE word_forms (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL REFERENCES entries(id),
            form TEXT NOT NULL,
            form_norm TEXT
        );
        CREATE VIRTUAL TABLE entries_fts USING fts5(
            headword,
            definition_ar,
            definition_en,
            primary_definition,
            content='',
            detail=full,
            tokenize = 'unicode61 remove_diacritics 1'
        );
        """
    )

    e_conn = sqlite3.connect(str(ext_db))
    e_conn.executescript(
        """
        PRAGMA page_size = 4096;
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        CREATE TABLE metadata (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE senses_ext (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL,
            sense_number INTEGER NOT NULL,
            part_of_speech TEXT NOT NULL,
            definition_ar TEXT,
            definition_en TEXT,
            definition_type TEXT NOT NULL,
            source_id INTEGER NOT NULL,
            verification_status TEXT NOT NULL,
            examples TEXT,
            synonyms TEXT,
            antonyms TEXT
        );
        CREATE TABLE entry_extensions (
            entry_id INTEGER PRIMARY KEY,
            all_ipas TEXT,
            etymology TEXT,
            audio_refs TEXT,
            conflict_notes TEXT,
            root TEXT,
            morphological_pattern TEXT,
            root_provenance TEXT
        );
        CREATE TABLE conflict_reviews (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL,
            headword TEXT NOT NULL,
            part_of_speech TEXT NOT NULL,
            conflicting_sources_json TEXT NOT NULL,
            disagreement_nature TEXT NOT NULL,
            review_decision TEXT NOT NULL DEFAULT 'pending',
            reviewer_status TEXT NOT NULL DEFAULT 'conflict_flagged',
            review_notes TEXT
        );
        """
    )

    for s in SOURCES_METADATA:
        c_conn.execute("INSERT INTO sources VALUES (?, ?, ?, ?, ?, ?, ?);", s)
    source_lookup = {s[0]: {"code": s[1], "name": s[2], "license": s[3]} for s in SOURCES_METADATA}

    pos_cache: dict[str, int] = {}

    def get_pos_id(pos_name: str) -> int:
        pn = pos_name if len(pos_name) <= 40 else "other"
        if pn not in pos_cache:
            cur = c_conn.execute("INSERT INTO parts_of_speech (name) VALUES (?);", (pn,))
            pos_cache[pn] = int(cur.lastrowid)
        return pos_cache[pn]

    def_type_counts = Counter()
    source_counts = Counter()
    dialect_counts = Counter()
    distinct_hw = set()
    conflict_count = 0
    conflict_review_id = 1
    with_examples_count = 0
    with_ipa_count = 0
    with_root_count = 0
    total_forms = 0
    total_senses = 0
    wf_id = 1
    sense_id = 1

    for idx, b in enumerate(final_records, start=1):
        hw = b["headword"]
        hw_l = hw
        hw_unvoc = strip_tashkeel(hw)
        hw_norm = normalize_arabic_search(hw)
        distinct_hw.add(hw)

        hw_norm_opt = None if hw_norm == hw_l else hw_norm
        pos_id = get_pos_id(b["pos"])

        # Deduplicate identical senses per source
        seen_senses = set()
        dedup_senses = []
        for s in b["senses"]:
            sk = (s[0], s[1] or "", s[2] or "")
            if sk not in seen_senses:
                seen_senses.add(sk)
                dedup_senses.append(s)

        # Rank Arabic monolingual / bilingual senses highest for primary display
        ordered_senses = sorted(
            dedup_senses,
            key=lambda s: (0 if (s[1] and s[2]) else (1 if s[1] else 2), s[0]),
        )
        best_src, best_ar, best_en, best_dtype, best_verif, _b_ex, _b_syn, _b_ant = ordered_senses[0]

        if best_ar and not best_en:
            en_cands = [s[2] for s in ordered_senses if s[2]]
            if en_cands:
                best_en = en_cands[0]
                best_dtype = "bilingual_explanation"
        elif best_en and not best_ar:
            ar_cands = [s[1] for s in ordered_senses if s[1]]
            if ar_cands:
                best_ar = ar_cands[0]
                best_dtype = "bilingual_explanation"

        src_ids = {s[0] for s in ordered_senses}
        ar_defs_unique = {normalize_arabic_search(s[1]) for s in ordered_senses if s[1]}
        en_defs_unique = {s[2].lower() for s in ordered_senses if s[2]}
        has_conflict = 1 if len(src_ids) > 1 and (len(ar_defs_unique) > 1 or len(en_defs_unique) > 1) else 0
        if has_conflict:
            conflict_count += 1
            best_verif = "conflict_flagged"

        primary_def_display = best_ar if best_ar else (best_en or "")
        sv = b["script_variant"] or (hw_unvoc if hw_unvoc != hw else None)
        sv_norm = normalize_arabic_search(sv) if sv else None
        if sv_norm == sv:
            sv_norm = None

        audio_file = b["audio_refs"][0]["file"] if b["audio_refs"] else None
        if b["primary_ipa"]:
            with_ipa_count += 1
        if b["root"]:
            with_root_count += 1

        def_type_counts[best_dtype] += 1
        source_counts[best_src] += 1
        dialect_counts[b["dialect"]] += 1

        c_conn.execute(
            "INSERT INTO entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
            (
                idx, hw, hw_l, hw_norm_opt, sv, sv_norm, pos_id,
                b["primary_ipa"], audio_file, b["dialect"], best_ar, best_en, primary_def_display,
                best_dtype, best_verif, has_conflict, best_src,
            ),
        )

        # Populate FTS5 with BOTH original vocalized tokens AND stripped/normalized search tokens
        # (because SQLite unicode61 remove_diacritics=1 does NOT strip Arabic harakat U+064B..U+065F!).
        fts_hw_tokens = " ".join(dict.fromkeys(tok for tok in [hw, hw_unvoc, hw_norm, b["root"] or ""] if tok))
        fts_ar_tokens = " ".join(dict.fromkeys(tok for tok in [best_ar or "", strip_tashkeel(best_ar or ""), normalize_arabic_search(best_ar or "")] if tok))
        fts_prim_tokens = fts_ar_tokens if best_ar else (best_en or "")

        c_conn.execute(
            "INSERT INTO entries_fts(rowid, headword, definition_ar, definition_en, primary_definition) VALUES (?, ?, ?, ?, ?);",
            (idx, fts_hw_tokens, fts_ar_tokens, best_en or "", fts_prim_tokens),
        )

        # Word forms: inflected forms + unvocalized surface form + root lookup
        forms_pool = list(dict.fromkeys(
            [f for f in b["forms"] if f and f != hw]
            + ([hw_unvoc] if hw_unvoc != hw else [])
            + ([f"root:{b['root']}"] if b["root"] else [])
        ))[:100]
        for frm in forms_pool:
            fn = normalize_arabic_search(frm) if ARABIC_SCRIPT_RE.search(frm) else frm.lower()
            c_conn.execute("INSERT INTO word_forms VALUES (?, ?, ?, ?);", (wf_id, idx, frm, None if fn == frm else fn))
            wf_id += 1
            total_forms += 1

        tatoeba_exs = tatoeba_by_token.get(hw_unvoc, [])
        entry_had_ex = False
        for s_num, (s_src, s_ar, s_en, s_dtype, s_verif, s_exs, s_syns, s_ants) in enumerate(ordered_senses, start=1):
            merged_ex = list(s_exs)
            if s_num == 1 and tatoeba_exs:
                existing_t = {ex.get("sourceText") for ex in merged_ex}
                for tex in tatoeba_exs:
                    if tex["sourceText"] not in existing_t:
                        merged_ex.append(tex)
            if merged_ex:
                entry_had_ex = True
            syn_list = list(dict.fromkeys(s_syns if s_num > 1 else (s_syns + b["synonyms"])))[:8]
            ant_list = list(dict.fromkeys(s_ants if s_num > 1 else (s_ants + b["antonyms"])))[:6]
            e_conn.execute(
                "INSERT INTO senses_ext VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
                (
                    sense_id,
                    idx,
                    s_num,
                    b["pos"],
                    s_ar,
                    s_en,
                    s_dtype,
                    s_src,
                    s_verif,
                    json.dumps(merged_ex, ensure_ascii=False),
                    json.dumps(syn_list, ensure_ascii=False),
                    json.dumps(ant_list, ensure_ascii=False),
                ),
            )
            sense_id += 1
            total_senses += 1

        if entry_had_ex:
            with_examples_count += 1

        dedup_ipas = []
        seen_ipa = set()
        for item in b["all_ipas"]:
            ki = (item["ipa"], tuple(item.get("tags") or []))
            if ki not in seen_ipa:
                seen_ipa.add(ki)
                dedup_ipas.append(item)

        if dedup_ipas or b["etymology"] or b["audio_refs"] or has_conflict or b["root"]:
            cnote = "Cross-source Arabic/English glosses preserved separately for linguist review." if has_conflict else None
            e_conn.execute(
                "INSERT INTO entry_extensions VALUES (?, ?, ?, ?, ?, ?, ?, ?);",
                (
                    idx,
                    json.dumps(dedup_ipas, ensure_ascii=False),
                    b["etymology"],
                    json.dumps(b["audio_refs"], ensure_ascii=False) if b["audio_refs"] else None,
                    cnote,
                    b["root"],
                    b["morph_pattern"],
                    b["root_provenance"],
                ),
            )

        if has_conflict:
            conflict_versions = []
            for s_src, s_ar, s_en, s_dtype, s_verif, _sx, _sy, _sa in ordered_senses:
                sm = source_lookup.get(s_src, {"code": "unknown", "name": "Unknown", "license": ""})
                conflict_versions.append({
                    "sourceCode": sm["code"],
                    "sourceName": sm["name"],
                    "license": sm["license"],
                    "definitionAr": s_ar,
                    "definitionEn": s_en,
                    "definitionType": s_dtype,
                    "verificationStatus": s_verif,
                })
            e_conn.execute(
                "INSERT INTO conflict_reviews VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);",
                (
                    conflict_review_id,
                    idx,
                    hw,
                    b["pos"],
                    json.dumps(conflict_versions, ensure_ascii=False),
                    "Cross-source Arabic/English definitions supplied across independent open sources.",
                    "pending",
                    "conflict_flagged",
                    None,
                ),
            )
            conflict_review_id += 1

    c_conn.execute("CREATE INDEX idx_entries_headword_lower ON entries(headword_lower);")
    c_conn.execute("CREATE INDEX idx_entries_headword_norm ON entries(headword_norm) WHERE headword_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_entries_script_variant ON entries(script_variant) WHERE script_variant IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_entries_def_type ON entries(definition_type);")
    c_conn.execute("CREATE INDEX idx_entries_dialect ON entries(dialect);")
    c_conn.execute("CREATE INDEX idx_word_forms_form ON word_forms(form);")
    c_conn.execute("CREATE INDEX idx_word_forms_form_norm ON word_forms(form_norm) WHERE form_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_word_forms_entry_id ON word_forms(entry_id);")
    e_conn.execute("CREATE INDEX idx_senses_ext_entry_id ON senses_ext(entry_id);")
    e_conn.execute("CREATE INDEX idx_entry_ext_root ON entry_extensions(root) WHERE root IS NOT NULL;")

    # Verify SQL counts
    sql_entries = int(c_conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0])
    sql_distinct_hw = int(c_conn.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries;").fetchone()[0])
    sql_word_forms = int(c_conn.execute("SELECT COUNT(*) FROM word_forms;").fetchone()[0])
    sql_total_senses = int(e_conn.execute("SELECT COUNT(*) FROM senses_ext;").fetchone()[0])
    sql_conflicts = int(e_conn.execute("SELECT COUNT(*) FROM conflict_reviews;").fetchone()[0])

    core_meta = [
        ("pack_id", "ar-lexica-schema-v4"),
        ("schema_version", "4"),
        ("pack_layer", "core"),
        ("pack_version", PACK_VERSION_CORE),
        ("dataset_version", DATASET_VERSION),
        ("accepted_entries", str(sql_entries)),
        ("distinct_headwords", str(sql_distinct_hw)),
        ("total_senses", str(sql_total_senses)),
        ("total_word_forms", str(sql_word_forms)),
        ("arabic_monolingual_count", str(def_type_counts["arabic_monolingual_definition"])),
        ("bilingual_count", str(def_type_counts["bilingual_explanation"])),
        ("english_gloss_count", str(def_type_counts["english_gloss"])),
        ("machine_translated_count", "0"),
        ("conflict_count", str(sql_conflicts)),
    ]
    for k, v in core_meta:
        c_conn.execute("INSERT INTO metadata VALUES (?, ?);", (k, v))

    ext_meta = [
        ("pack_id", "ar-lexica-schema-v4-extended"),
        ("schema_version", "4"),
        ("pack_layer", "extended"),
        ("pack_version", PACK_VERSION_EXT),
        ("dataset_version", DATASET_VERSION),
        ("total_senses", str(sql_total_senses)),
        ("conflict_count", str(sql_conflicts)),
    ]
    for k, v in ext_meta:
        e_conn.execute("INSERT INTO metadata VALUES (?, ?);", (k, v))

    c_conn.commit()
    e_conn.commit()

    qc_core = c_conn.execute("PRAGMA integrity_check;").fetchone()[0]
    qc_ext = e_conn.execute("PRAGMA integrity_check;").fetchone()[0]

    # Test real FTS5 queries (exact, unvocalized, English reverse lookup)
    fts_book_ar = len(c_conn.execute("SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'كتاب' LIMIT 10;").fetchall())
    fts_book_en = len(c_conn.execute("SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'book' LIMIT 10;").fetchall())

    c_conn.close()
    e_conn.close()

    gzip_file(core_db, core_gz)
    gzip_file(ext_db, ext_gz)

    core_bytes = core_db.stat().st_size
    core_gz_bytes = core_gz.stat().st_size
    core_sha = sha256_file(core_db)
    core_gz_sha = sha256_file(core_gz)

    ext_bytes = ext_db.stat().st_size
    ext_gz_bytes = ext_gz.stat().st_size
    ext_sha = sha256_file(ext_db)
    ext_gz_sha = sha256_file(ext_gz)

    manifest = {
        "packId": "ar-lexica-schema-v4",
        "targetLanguage": "ar",
        "format": "sqlite-gzip",
        "packLayer": "core",
        "schemaVersion": 4,
        "packVersion": PACK_VERSION_CORE,
        "datasetVersion": DATASET_VERSION,
        "releaseTag": RELEASE_TAG,
        "compressedSizeBytes": core_gz_bytes,
        "compressedSha256": core_gz_sha,
        "uncompressedSizeBytes": core_bytes,
        "uncompressedSha256": core_sha,
        "acceptedEntries": sql_entries,
        "distinctHeadwords": sql_distinct_hw,
        "totalSenses": sql_total_senses,
        "totalWordForms": sql_word_forms,
        "arabicMonolingualCount": def_type_counts["arabic_monolingual_definition"],
        "bilingualExplanationCount": def_type_counts["bilingual_explanation"],
        "englishGlossOnlyCount": def_type_counts["english_gloss"],
        "machineTranslatedCount": 0,
        "conflictCount": sql_conflicts,
        "extendedCompanion": {
            "packId": "ar-lexica-schema-v4-extended",
            "packLayer": "extended",
            "schemaVersion": 4,
            "packVersion": PACK_VERSION_EXT,
            "optional": True,
            "autoDownload": False,
            "compressedSizeBytes": ext_gz_bytes,
            "compressedSha256": ext_gz_sha,
            "uncompressedSizeBytes": ext_bytes,
            "uncompressedSha256": ext_sha,
        },
        "attribution": {
            "sourceName": "Arabic Wiktionary, Kaikki EN-Wiktionary Arabic, Wikidata Q13955, OMW Arabic v2 & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC BY-SA 3.0; CC BY 2.0 FR; CC0 1.0; WordNet 3.0",
            "attributionText": "Genuine open-licensed Arabic lexicography compiled from ar.wiktionary.org (CC BY-SA 4.0 & GFDL), Kaikki.org EN-Wiktionary Arabic (CC BY-SA 4.0 & GFDL), Wikidata Lexemes Q13955 (CC0 1.0), Open Multilingual WordNet Arabic v2 + Princeton WordNet 3.0 (CC BY-SA 3.0; WordNet 3.0), and Tatoeba Project (CC BY 2.0 FR).",
            "sourceUrl": "https://ar.wiktionary.org/",
            "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
        },
        "sourceAttributions": [
            {
                "id": s[0],
                "code": s[1],
                "sourceName": s[2],
                "license": s[3],
                "attributionText": s[4],
                "sourceUrl": s[5],
                "datasetVersion": s[6],
                "entriesIncludedCount": source_counts.get(s[0], 0),
            }
            for s in SOURCES_METADATA
        ],
    }

    report = {
        "packId": "ar-lexica-schema-v4",
        "datasetVersion": DATASET_VERSION,
        "schemaVersion": 4,
        "integrityCheckCore": qc_core,
        "integrityCheckExtended": qc_ext,
        "acceptedEntries": sql_entries,
        "distinctHeadwords": sql_distinct_hw,
        "totalSenses": sql_total_senses,
        "totalWordForms": sql_word_forms,
        "definitionTypeBreakdown": dict(def_type_counts),
        "primarySourceBreakdown": {
            SOURCES_METADATA[sid - 1][1]: cnt for sid, cnt in source_counts.items()
        },
        "dialectBreakdown": dict(dialect_counts),
        "entriesWithExamples": with_examples_count,
        "entriesWithIpa": with_ipa_count,
        "entriesWithVerifiedRoots": with_root_count,
        "conflictCount": sql_conflicts,
        "ftsVerification": {"match_kitab": fts_book_ar, "match_book": fts_book_en},
        "pipelineStats": dict(stats),
        "coreSha256": core_sha,
        "coreGzSha256": core_gz_sha,
        "extSha256": ext_sha,
        "extGzSha256": ext_gz_sha,
        "coreSizeBytes": core_bytes,
        "coreGzSizeBytes": core_gz_bytes,
        "extSizeBytes": ext_bytes,
        "extGzSizeBytes": ext_gz_bytes,
        "buildRuntimeSeconds": round(time.perf_counter() - t_start, 2),
        "peakBuilderRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
    }

    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    audit_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
