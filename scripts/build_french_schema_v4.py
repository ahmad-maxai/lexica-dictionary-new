#!/usr/bin/env python3
"""
LEXICA — Assignment 033: French Corpus Recovery & Schema v4 SQLite Builder

Compiles a genuine, open-licensed, non-fabricated French lexical corpus into:
  - lexica_french_core.db (+ .gz)
  - lexica_french_extended.db (+ .gz)
  - french_pack_manifest.json
  - docs/assignment-033/french_core_audit_report.json

Verified open-licensed sources ingested:
  1. French Wiktionary (fr.wiktionary.org via Kaikki.org, CC BY-SA 4.0 & GFDL)
     -> Native French monolingual definitions, verb groups (1er/2e/3e groupe),
        grammatical gender, plurals, conjugations, IPA, audio, etymology,
        register/regional/domain labels, synonyms, antonyms, examples.
  2. English Wiktionary French via Kaikki.org (en.wiktionary.org, CC BY-SA 4.0 & GFDL)
     -> Genuine English glosses & translations, conjugation tables, Wikimedia/Lingua
        Libre audio URLs, etymology, bilingual examples, synonyms & antonyms.
  3. Wikidata Lexemes French (wd:Q150, CC0 1.0)
     -> Structured French/English lexeme senses & P5185 grammatical gender.
  4. Open Multilingual WordNet French — WOLF (omw-fra, CeCILL-C) + Princeton WordNet 3.0
     -> French synset lemmas linked to English WordNet 3.0 glosses & equivalents.
  5. Tatoeba French-English Sentence Corpus (CC BY 2.0 FR)
     -> Authentic human-authored French usage sentences and English translations.

Usage:
  python3 scripts/build_french_schema_v4.py --sources-dir /tmp/french_sources --out-dir .
"""

from __future__ import annotations

import argparse
import bz2
import hashlib
import heapq
import json
import re
import resource
import sqlite3
import subprocess
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

PACK_VERSION_CORE = "0.7.0-fr-core"
PACK_VERSION_EXT = "0.7.0-fr-extended"
DATASET_VERSION = "2026.12-french-schema-v4-v0.7.0"
RELEASE_TAG = "prototype-fr-core-v0.7.0"
REPO_SLUG = "ahmad-maxai/lexica-dictionary-new"

SOURCES_METADATA = [
    (
        1,
        "frwiktionary",
        "French Wiktionary (fr.wiktionary.org via Kaikki.org)",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors (fr.wiktionary.org) & Tatu Ylonen (Kaikki.org / Wiktextract). Genuine French-native definitions, verb groups, conjugations, gender, IPA, etymology & literary examples.",
        "https://kaikki.org/frwiktionary/Fran%C3%A7ais/index.html",
        "2026-11-02",
    ),
    (
        2,
        "kaikki-en-wikt-fr",
        "English Wiktionary French via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors & Tatu Ylonen (Kaikki.org / Wiktextract). Licensed under CC BY-SA 4.0 & GFDL. English glosses, conjugation tables, Wikimedia/Lingua Libre audio & bilingual examples.",
        "https://kaikki.org/dictionary/French/index.html",
        "2026-10-30",
    ),
    (
        3,
        "wikidata-q150",
        "Wikidata Lexemes (French Q150)",
        "CC0 1.0",
        "Public domain structured French lexeme senses and P5185 grammatical gender from Wikidata contributors (CC0 1.0).",
        "https://www.wikidata.org/",
        "2026-12-05",
    ),
    (
        4,
        "omw-fra",
        "Open Multilingual WordNet French — WOLF (with Princeton WN 3.0 Glosses)",
        "CeCILL-C; WordNet 3.0",
        "WOLF (Wordnet Libre du Francais, Sagot & Fiser, INRIA, CeCILL-C) linked with Princeton WordNet 3.0 English synsets & glosses.",
        "https://github.com/omwn/omw-data/tree/main/wns/fra",
        "2014-wolf-1.0b4 / PWN-3.0",
    ),
    (
        5,
        "tatoeba-fra",
        "Tatoeba French-English Sentence Corpus",
        "CC BY 2.0 FR",
        "French usage sentences and human English translations contributed by Tatoeba Project contributors (CC BY 2.0 FR).",
        "https://tatoeba.org/",
        "2026-12-05",
    ),
]

FRENCH_LETTER_RE = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]")
WHITESPACE_RE = re.compile(r"\s+")
WIKI_NOISE_RE = re.compile(r"(\{\{|\}\}|\[\[|\]\]|<ref|<span|http://|https://)")
FRENCH_PRONOUN_PREFIX_RE = re.compile(
    r"^(?:qu[’']\s*(?:il/elle/on|ils/elles|il/elle|il|elle|on)|"
    r"que\s+(?:je|tu|nous|vous|ils/elles|ils|elles)|"
    r"qu[’']\s*(?:j[’'])?|"
    r"(?:il/elle/on|ils/elles|il/elle|je|tu|il|elle|on|nous|vous|ils|elles|se)\s+|"
    r"(?:j|s|n)[’'])",
    re.I,
)

PLACEHOLDER_PATTERNS = [
    re.compile(r"^french lexical entry", re.I),
    re.compile(r"^definition needed\.?$", re.I),
    re.compile(r"^à définir\.?$", re.I),
    re.compile(r"^n/?a\.?$", re.I),
    re.compile(r"^tbd\.?$", re.I),
    re.compile(r"^todo\.?$", re.I),
    re.compile(r"^empty$|^placeholder$", re.I),
]

POS_NORMALIZE = {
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
    "det": "det",
    "article": "det",
    "phrase": "phrase",
    "prep_phrase": "phrase",
    "proverb": "phrase",
    "idiom": "phrase",
    "prefix": "affix",
    "suffix": "affix",
    "affix": "affix",
    "contraction": "contraction",
    "particle": "particle",
    "character": "character",
    "symbol": "symbol",
}

EXCLUDED_POS = {"typographic variant", "romanization", "punctuation", "letter"}

REGIONAL_MAP = {
    "france": "France",
    "paris": "France (Paris)",
    "québec": "Québec",
    "quebec": "Québec",
    "canada": "Canada",
    "belgium": "Belgian French",
    "belgique": "Belgian French",
    "switzerland": "Swiss French",
    "suisse": "Swiss French",
    "africa": "African French",
    "afrique": "African French",
    "louisiana": "Louisiana French",
    "louisiane": "Louisiana French",
    "acadia": "Acadian French",
    "acadie": "Acadian French",
    "haiti": "Haitian French",
    "haïti": "Haitian French",
    "réunion": "Réunion",
    "maghreb": "Maghreb",
}

REGISTER_TAGS = {
    "formal",
    "soutenu",
    "informal",
    "familiar",
    "familier",
    "colloquial",
    "slang",
    "argot",
    "vulgar",
    "vulgaire",
    "literary",
    "littéraire",
    "poetic",
    "archaic",
    "archaïque",
    "dated",
    "vieilli",
    "figurative",
    "figuré",
    "pejorative",
    "péjoratif",
    "rare",
    "regional",
    "régional",
    "humorous",
    "ironic",
    "ironique",
    "childish",
    "elevated",
}


def nfc(text: str | None) -> str:
    return unicodedata.normalize("NFC", text or "")


def normalize_french_search(text: str) -> str:
    if not text:
        return ""
    s = nfc(text).lower().strip()
    s = s.replace("œ", "oe").replace("æ", "ae").replace("ß", "ss")
    s = re.sub(r"[’'‘ʼ`]", "'", s)
    decomposed = unicodedata.normalize("NFD", s)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return WHITESPACE_RE.sub(" ", unicodedata.normalize("NFC", stripped)).strip()


def fold_compact_key(text: str) -> str:
    return re.sub(r"['\-\s]", "", normalize_french_search(text))


def is_valid_french_headword(hw: str) -> bool:
    if not hw:
        return False
    t = nfc(hw).strip()
    if len(t) < 1 or len(t) > 95:
        return False
    if "\ufffd" in t or any(ord(ch) < 32 for ch in t):
        return False
    if t.startswith(("#", ":", "*", "=", "|", "{", "[")):
        return False
    if not FRENCH_LETTER_RE.search(t):
        return False
    if WIKI_NOISE_RE.search(t):
        return False
    if any(0x1F300 <= ord(ch) <= 0x1FAFF for ch in t):
        return False
    return True


def is_clean_lexical_term(term: str | None) -> bool:
    if not term:
        return False
    t = nfc(term).strip()
    if len(t) < 2 or len(t) > 70:
        return False
    if any(0x1F300 <= ord(ch) <= 0x1FAFF for ch in t):
        return False
    if not FRENCH_LETTER_RE.search(t):
        return False
    if WIKI_NOISE_RE.search(t):
        return False
    return True


def clean_gloss(text: str | None) -> str | None:
    if not text:
        return None
    t = nfc(WHITESPACE_RE.sub(" ", text).strip())
    if len(t) < 2:
        return None
    if WIKI_NOISE_RE.search(t):
        return None
    if any(p.match(t) for p in PLACEHOLDER_PATTERNS):
        return None
    return t[:520]


def is_form_of_entry(d: dict[str, Any]) -> bool:
    senses = d.get("senses") or []
    if not senses:
        return True
    for s in senses:
        tags = s.get("tags") or []
        if "form-of" not in tags and not s.get("form_of"):
            return False
    return True


def extract_gender(d: dict[str, Any], pos: str) -> str | None:
    if pos not in ("noun", "adj", "name", "pron", "det", "num"):
        return None
    tags = {str(t).lower() for t in (d.get("tags") or [])}
    raw_tags = {str(t).lower() for t in (d.get("raw_tags") or [])}
    has_m = "masculine" in tags or "masculin" in raw_tags
    has_f = "feminine" in tags or "féminin" in raw_tags
    if has_m and has_f:
        return "masculine/feminine"
    if has_m:
        return "masculine"
    if has_f:
        return "feminine"
    if "neuter" in tags:
        return "neuter"
    if "invariable" in tags and pos in ("noun", "adj"):
        return "invariable"
    return None


def extract_verb_group(d: dict[str, Any], pos: str) -> str | None:
    if pos != "verb":
        return None
    raw = " ".join(str(x) for x in (d.get("raw_tags") or [])).lower()
    tags = {str(x).lower() for x in (d.get("tags") or [])}
    if "1ᵉʳ groupe" in raw or "1er groupe" in raw or "first-group" in tags:
        return "1er groupe"
    if "2ᵉ groupe" in raw or "2e groupe" in raw or "second-group" in tags:
        return "2e groupe"
    if "3ᵉ groupe" in raw or "3e groupe" in raw or "third-group" in tags:
        return "3e groupe"
    if "auxiliary" in tags or "auxiliaire" in raw:
        return "auxiliary"
    if "irregular" in tags or "irrégulier" in raw:
        return "irregular"
    if "defective" in tags or "défectif" in raw:
        return "defective"
    return None


def extract_register_and_region(d: dict[str, Any]) -> tuple[str | None, str]:
    all_tags = [str(t) for t in (d.get("tags") or []) + (d.get("raw_tags") or [])]
    for s in (d.get("senses") or [])[:2]:
        all_tags.extend(str(t) for t in (s.get("tags") or []) + (s.get("raw_tags") or []))
    reg_found = []
    dialect = "Standard French"
    for t in all_tags:
        tl = t.lower().strip()
        if tl in REGISTER_TAGS and tl not in reg_found:
            reg_found.append(tl)
        if tl in REGIONAL_MAP and dialect == "Standard French":
            dialect = REGIONAL_MAP[tl]
    register_label = ", ".join(reg_found[:3]) if reg_found else None
    return register_label, dialect


def format_form_label(tags: list[str] | None, raw_tags: list[str] | None) -> str:
    clean_tags = [
        str(t).replace("-", " ")
        for t in (tags or [])
        if str(t).lower() not in ("table-tags", "inflection-template", "form-of")
    ]
    if not clean_tags and raw_tags:
        clean_tags = [str(t) for t in raw_tags[:2]]
    label = " ".join(clean_tags[:4]).strip()
    return sys.intern(label[:48] if label else "inflection")


def extract_conjugated_token(raw_form: str, pos: str) -> str | None:
    if not raw_form:
        return None
    f = nfc(WHITESPACE_RE.sub(" ", raw_form).strip())
    if not f or f in ("-", "—", "no-table-tags"):
        return None
    if pos == "verb":
        f = FRENCH_PRONOUN_PREFIX_RE.sub("", f).strip()
        if " " in f:
            return None
    if len(f) < 1 or len(f) > 50 or not FRENCH_LETTER_RE.search(f):
        return None
    if WIKI_NOISE_RE.search(f):
        return None
    return f


def detect_dialect_from_sounds(sounds: list[dict[str, Any]]) -> str | None:
    for snd in sounds:
        for rt in (snd.get("raw_tags") or []) + (snd.get("tags") or []):
            rl = str(rt).lower().strip()
            if rl in REGIONAL_MAP:
                return REGIONAL_MAP[rl]
    return None


def clean_ipa_str(ipa: str | None) -> str | None:
    if not ipa:
        return None
    t = WHITESPACE_RE.sub(" ", ipa).strip()
    if not t or len(t) > 80:
        return None
    return t


def extract_examples(sense: dict[str, Any]) -> list[dict[str, str]]:
    out = []
    for ex in (sense.get("examples") or [])[:2]:
        txt = nfc(WHITESPACE_RE.sub(" ", ex.get("text") or "").strip())
        if not txt or len(txt) < 6 or len(txt) > 250 or WIKI_NOISE_RE.search(txt):
            continue
        tr = nfc(WHITESPACE_RE.sub(" ", ex.get("translation") or ex.get("english") or "").strip())
        ref = nfc(WHITESPACE_RE.sub(" ", ex.get("ref") or "").strip())
        item: dict[str, str] = {"sourceText": txt, "targetText": tr[:220] if tr else ""}
        if ref and len(ref) <= 100:
            item["culturalContext"] = ref
        out.append(item)
    return out


def extract_compact_frwikt_payload(d: dict[str, Any], pos: str, gloss_items: list[Any]) -> dict[str, Any]:
    reg_lbl, dialect_lbl = extract_register_and_region(d)
    gender = extract_gender(d, pos)
    vgroup = extract_verb_group(d, pos)
    primary_ipa = None
    all_ipas = []
    audio_refs = []
    for snd in d.get("sounds") or []:
        ipa_v = clean_ipa_str(snd.get("ipa"))
        if ipa_v:
            if not primary_ipa:
                primary_ipa = ipa_v
            if len(all_ipas) < 4:
                all_ipas.append({"ipa": ipa_v, "tags": (snd.get("tags") or snd.get("raw_tags") or [])[:3]})
        if (snd.get("audio") or snd.get("mp3_url")) and len(audio_refs) < 2:
            audio_refs.append({
                "file": snd.get("audio") or "",
                "oggUrl": snd.get("ogg_url"),
                "mp3Url": snd.get("mp3_url"),
                "license": "Wikimedia Commons / CC BY-SA",
            })

    ety_out = None
    if d.get("etymology_texts"):
        ety = " ".join(str(x) for x in d["etymology_texts"] if x)
        ety = re.sub(r"^référence nécessaire \(résoudre le problème\)\s*", "", ety, flags=re.I)
        ety_out = nfc(WHITESPACE_RE.sub(" ", ety).strip())[:420] or None

    forms_out = []
    conj_out = []
    for fm in d.get("forms") or []:
        raw_f = fm.get("form") or ""
        ftags = fm.get("tags") or []
        frtags = fm.get("raw_tags") or []
        lbl = format_form_label(ftags, frtags)
        tok = extract_conjugated_token(raw_f, pos)
        if tok and len(forms_out) < 36:
            forms_out.append((tok, lbl))
        if pos == "verb" and raw_f and raw_f != "no-table-tags" and len(conj_out) < 32:
            clean_raw = nfc(WHITESPACE_RE.sub(" ", raw_f).strip())
            if clean_raw and not WIKI_NOISE_RE.search(clean_raw):
                conj_out.append({"form": clean_raw, "label": lbl})

    syns = [nfc(s.get("word") or "") for s in (d.get("synonyms") or []) if is_clean_lexical_term(s.get("word"))][:6]
    ants = [nfc(a.get("word") or "") for a in (d.get("antonyms") or []) if is_clean_lexical_term(a.get("word"))][:4]
    rels = [nfc(r.get("word") or "") for r in (d.get("related") or []) if is_clean_lexical_term(r.get("word"))][:8]
    drvs = [nfc(r.get("word") or "") for r in (d.get("derived") or []) if is_clean_lexical_term(r.get("word"))][:8]

    return {
        "gender": gender,
        "verb_group": vgroup,
        "register": reg_lbl,
        "dialect": dialect_lbl,
        "primary_ipa": primary_ipa,
        "all_ipas": all_ipas,
        "audio_refs": audio_refs,
        "etymology": ety_out,
        "forms": forms_out,
        "conjugations": conj_out,
        "synonyms": syns,
        "antonyms": ants,
        "related_words": rels,
        "derived_words": drvs,
        "gloss_items": gloss_items[:3],
    }


def apply_frwikt_payload(b: dict[str, Any], payload: dict[str, Any]) -> None:
    if payload["gender"] and not b["gender"]:
        b["gender"] = payload["gender"]
    if payload["verb_group"] and not b["verb_group"]:
        b["verb_group"] = payload["verb_group"]
    if payload["register"] and not b["register"]:
        b["register"] = payload["register"]
    if payload["dialect"] != "Standard French" and b["dialect"] == "Standard French":
        b["dialect"] = payload["dialect"]
    if payload["primary_ipa"] and not b["primary_ipa"]:
        b["primary_ipa"] = payload["primary_ipa"]
    if len(b["all_ipas"]) < 6:
        b["all_ipas"].extend(payload["all_ipas"][: 6 - len(b["all_ipas"])])
    if len(b["audio_refs"]) < 3:
        b["audio_refs"].extend(payload["audio_refs"][: 3 - len(b["audio_refs"])])
    if payload["etymology"] and not b["etymology"]:
        b["etymology"] = payload["etymology"]
    hw = b["headword"]
    for tok, lbl in payload["forms"]:
        if tok != hw:
            b["forms"].append((tok, lbl))
    if len(b["conjugations"]) < 40:
        b["conjugations"].extend(payload["conjugations"][: 40 - len(b["conjugations"])])
    b["synonyms"].extend(payload["synonyms"])
    b["antonyms"].extend(payload["antonyms"])
    b["related_words"].extend(payload["related_words"])
    b["derived_words"].extend(payload["derived_words"])
    for g_txt, s_reg, s_dom, s_loc, exs, syns, ants in payload["gloss_items"]:
        b["senses"].append((1, g_txt, None, "french_monolingual", "community_reviewed", s_reg, s_dom, s_loc, exs, syns, ants))


def load_pwn3_glosses(dict_dir: Path) -> dict[str, str]:
    glosses: dict[str, str] = {}
    for fname, suffix in [("data.noun", "n"), ("data.verb", "v"), ("data.adj", "a"), ("data.adv", "r")]:
        fpath = dict_dir / fname
        if not fpath.exists():
            continue
        with open(fpath, "r", encoding="latin-1") as f:
            for line in f:
                if line.startswith("  ") or "|" not in line:
                    continue
                head, gloss = line.split("|", 1)
                offset = head.split(" ", 1)[0].strip()
                if len(offset) == 8 and offset.isdigit():
                    clean_g = WHITESPACE_RE.sub(" ", gloss).strip()
                    if clean_g:
                        glosses[f"{offset}-{suffix}"] = clean_g[:260]
    return glosses


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def fast_gzip_file(src_path: Path, dst_gz_path: Path) -> None:
    if dst_gz_path.exists():
        dst_gz_path.unlink()
    with open(dst_gz_path, "wb") as out_f:
        subprocess.run(["gzip", "-n", "-6", "-c", str(src_path)], stdout=out_f, check=True)


def iter_gzip_lines(gz_path: Path):
    proc = subprocess.Popen(
        ["gzip", "-dc", str(gz_path)],
        stdout=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        bufsize=1024 * 1024,
    )
    assert proc.stdout is not None
    try:
        for line in proc.stdout:
            yield line
    finally:
        proc.stdout.close()
        proc.wait()


def main() -> None:
    t_start = time.perf_counter()
    parser = argparse.ArgumentParser(description="Build LEXICA French Schema v4 Core + Extended SQLite databases")
    parser.add_argument("--sources-dir", default="/tmp/french_sources")
    parser.add_argument("--out-dir", default=".")
    parser.add_argument("--max-frwikt-only", type=int, default=20000)
    args = parser.parse_args()

    sdir = Path(args.sources_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    docs_dir = out_dir / "docs" / "assignment-033"
    docs_dir.mkdir(parents=True, exist_ok=True)

    core_db = out_dir / "lexica_french_core.db"
    ext_db = out_dir / "lexica_french_extended.db"
    core_gz = out_dir / "lexica_french_core.db.gz"
    ext_gz = out_dir / "lexica_french_extended.db.gz"
    manifest_path = out_dir / "french_pack_manifest.json"
    audit_path = docs_dir / "french_core_audit_report.json"

    for p in (core_db, ext_db):
        if p.exists():
            p.unlink()

    stats: Counter[str] = Counter()
    all_keys: dict[tuple[str, str], dict[str, Any]] = {}
    fold_to_keys: dict[str, list[tuple[str, str]]] = defaultdict(list)

    def ensure_bucket(hw: str, pos: str, dialect: str = "Standard French") -> dict[str, Any]:
        key = (hw, pos)
        b = all_keys.get(key)
        if b is None:
            b = {
                "headword": hw,
                "pos": pos,
                "gender": None,
                "verb_group": None,
                "register": None,
                "dialect": dialect,
                "script_variant": None,
                "primary_ipa": None,
                "all_ipas": [],
                "audio_refs": [],
                "etymology": None,
                "conjugations": [],
                "related_words": [],
                "derived_words": [],
                "forms": [],
                "synonyms": [],
                "antonyms": [],
                "senses": [],
            }
            all_keys[key] = b
            fold_to_keys[normalize_french_search(hw)].append(key)
        elif dialect != "Standard French" and b["dialect"] == "Standard French":
            b["dialect"] = dialect
        return b

    deferred_inflections: list[tuple[str, str, str, str]] = []

    # ------------------------------------------------------------------
    # [1/5] English Wiktionary French via Kaikki.org (EN glosses + conjugations + audio)
    # ------------------------------------------------------------------
    print("[1/5] Loading English Wiktionary French via Kaikki.org...", flush=True)
    en_wikt_path = sdir / "kaikki/kaikki.org-dictionary-French.jsonl.gz"
    if en_wikt_path.exists():
        for line in iter_gzip_lines(en_wikt_path):
            stats["enwikt_raw_records"] += 1
            d = json.loads(line)
            raw_pos = (d.get("pos") or "noun").lower().strip()
            if raw_pos in EXCLUDED_POS:
                continue
            pos = POS_NORMALIZE.get(raw_pos, "other")
            hw = nfc((d.get("word") or "").strip())
            if not is_valid_french_headword(hw):
                stats["enwikt_rejected_invalid_hw"] += 1
                continue

            senses_raw = d.get("senses") or []
            if is_form_of_entry(d):
                for s in senses_raw[:1]:
                    lbl = format_form_label(s.get("tags"), s.get("raw_tags"))
                    for fo in (s.get("form_of") or [])[:1]:
                        parent = nfc((fo.get("word") or "").strip())
                        if is_valid_french_headword(parent) and hw != parent:
                            deferred_inflections.append((hw, parent, pos, lbl))
                stats["enwikt_form_of_records"] += 1
                continue

            gloss_items = []
            for s in senses_raw[:4]:
                g_list = s.get("glosses") or []
                if not g_list:
                    continue
                g_txt = clean_gloss(" — ".join(dict.fromkeys(str(g) for g in g_list[:2])))
                if not g_txt:
                    continue
                exs = extract_examples(s)
                syns = [nfc(x["word"]) for x in (s.get("synonyms") or []) if x.get("word") and is_clean_lexical_term(x["word"])][:5]
                ants = [nfc(x["word"]) for x in (s.get("antonyms") or []) if x.get("word") and is_clean_lexical_term(x["word"])][:3]
                s_reg = ", ".join(str(t).lower() for t in (s.get("tags") or []) if str(t).lower() in REGISTER_TAGS)[:60] or None
                s_dom = ", ".join(str(t).lower() for t in (s.get("topics") or []))[:60] or None
                s_loc = detect_dialect_from_sounds([{"tags": s.get("tags") or [], "raw_tags": s.get("raw_tags") or []}])
                gloss_items.append((g_txt, s_reg, s_dom, s_loc, exs, syns, ants))

            if not gloss_items:
                stats["enwikt_skipped_nogloss"] += 1
                continue

            reg_lbl, dialect_lbl = extract_register_and_region(d)
            gender = extract_gender(d, pos)
            vgroup = extract_verb_group(d, pos)
            b = ensure_bucket(hw, pos, dialect_lbl)
            if gender and not b["gender"]:
                b["gender"] = gender
            if vgroup and not b["verb_group"]:
                b["verb_group"] = vgroup
            if reg_lbl and not b["register"]:
                b["register"] = reg_lbl

            for snd in d.get("sounds") or []:
                ipa_v = clean_ipa_str(snd.get("ipa"))
                if ipa_v:
                    if not b["primary_ipa"]:
                        b["primary_ipa"] = ipa_v
                    if len(b["all_ipas"]) < 6:
                        b["all_ipas"].append({"ipa": ipa_v, "tags": (snd.get("tags") or snd.get("raw_tags") or [])[:3]})
                if snd.get("audio") and len(b["audio_refs"]) < 2:
                    b["audio_refs"].append({
                        "file": snd["audio"],
                        "oggUrl": snd.get("ogg_url"),
                        "mp3Url": snd.get("mp3_url"),
                        "license": "Wikimedia Commons / CC BY-SA",
                    })

            if not b["etymology"] and d.get("etymology_text"):
                b["etymology"] = nfc(WHITESPACE_RE.sub(" ", d["etymology_text"]).strip())[:420]

            conj_count = len(b["conjugations"])
            for fm in d.get("forms") or []:
                raw_f = fm.get("form") or ""
                ftags = fm.get("tags") or []
                frtags = fm.get("raw_tags") or []
                if "alternative" in ftags:
                    alt = nfc(raw_f.strip())
                    if is_valid_french_headword(alt) and alt != hw and not b["script_variant"]:
                        b["script_variant"] = alt
                    continue
                lbl = format_form_label(ftags, frtags)
                tok = extract_conjugated_token(raw_f, pos)
                if tok and tok != hw and len(b["forms"]) < 48:
                    b["forms"].append((tok, lbl))
                if pos == "verb" and raw_f and raw_f != "no-table-tags" and conj_count < 36:
                    clean_raw = nfc(WHITESPACE_RE.sub(" ", raw_f).strip())
                    if clean_raw and not WIKI_NOISE_RE.search(clean_raw):
                        b["conjugations"].append({"form": clean_raw, "label": lbl})
                        conj_count += 1

            for syn in d.get("synonyms") or []:
                sw = nfc(syn.get("word") or "")
                if is_clean_lexical_term(sw) and len(b["synonyms"]) < 8:
                    b["synonyms"].append(sw)
            for ant in d.get("antonyms") or []:
                aw = nfc(ant.get("word") or "")
                if is_clean_lexical_term(aw) and len(b["antonyms"]) < 6:
                    b["antonyms"].append(aw)
            for rel in d.get("related") or []:
                rw = nfc(rel.get("word") or "")
                if is_clean_lexical_term(rw) and len(b["related_words"]) < 10:
                    b["related_words"].append(rw)
            for drv in d.get("derived") or []:
                dw = nfc(drv.get("word") or "")
                if is_clean_lexical_term(dw) and len(b["derived_words"]) < 10:
                    b["derived_words"].append(dw)

            for g_txt, s_reg, s_dom, s_loc, exs, syns, ants in gloss_items:
                b["senses"].append((2, None, g_txt, "english_gloss", "community_reviewed", s_reg, s_dom, s_loc, exs, syns, ants))
            stats["enwikt_accepted_lemmas"] += 1

    print(f"   -> EN-Wiktionary lemmas: {stats['enwikt_accepted_lemmas']:,}, form-of refs: {len(deferred_inflections):,}", flush=True)

    # ------------------------------------------------------------------
    # [2/5] French Wiktionary (fr.wiktionary.org via Kaikki.org, Native French)
    # ------------------------------------------------------------------
    print("[2/5] Merging & enriching with French Wiktionary (fr.wiktionary.org)...", flush=True)
    fr_wikt_path = sdir / "frwikt/kaikki.org-dictionary-Francais.jsonl.gz"
    frwikt_heap: list[tuple[int, int, str, str, dict[str, Any]]] = []
    seq_tiebreak = 0

    if fr_wikt_path.exists():
        for line in iter_gzip_lines(fr_wikt_path):
            stats["frwikt_raw_records"] += 1
            if stats["frwikt_raw_records"] % 500000 == 0:
                print(f"      ... scanned {stats['frwikt_raw_records']:,} frwiktionary lines (matched {stats['frwikt_matched_lemmas']:,})", flush=True)
            d = json.loads(line)
            raw_pos = (d.get("pos") or "noun").lower().strip()
            if raw_pos in EXCLUDED_POS:
                continue
            pos = POS_NORMALIZE.get(raw_pos, "other")
            hw = nfc((d.get("word") or "").strip())
            if not is_valid_french_headword(hw):
                stats["frwikt_rejected_invalid_hw"] += 1
                continue

            senses_raw = d.get("senses") or []
            if is_form_of_entry(d):
                for s in senses_raw[:1]:
                    lbl = format_form_label(s.get("tags"), s.get("raw_tags"))
                    for fo in (s.get("form_of") or [])[:1]:
                        parent = nfc((fo.get("word") or "").strip())
                        if parent != hw and (parent, pos) in all_keys and len(all_keys[(parent, pos)]["forms"]) < 64:
                            all_keys[(parent, pos)]["forms"].append((hw, lbl))
                            stats["attached_inflected_forms_direct"] += 1
                stats["frwikt_form_of_records"] += 1
                continue

            gloss_items = []
            for s in senses_raw[:3]:
                g_list = s.get("glosses") or []
                if not g_list:
                    continue
                g_txt = clean_gloss(str(g_list[-1]))
                if not g_txt:
                    continue
                exs = extract_examples(s)
                syns = [nfc(x["word"]) for x in (s.get("synonyms") or []) if x.get("word") and is_clean_lexical_term(x["word"])][:5]
                ants = [nfc(x["word"]) for x in (s.get("antonyms") or []) if x.get("word") and is_clean_lexical_term(x["word"])][:3]
                s_reg = ", ".join(str(t).lower() for t in (s.get("tags") or []) if str(t).lower() in REGISTER_TAGS)[:60] or None
                s_dom = ", ".join(str(t).lower() for t in (s.get("topics") or []))[:60] or None
                s_loc = detect_dialect_from_sounds([{"tags": s.get("tags") or [], "raw_tags": s.get("raw_tags") or []}])
                gloss_items.append((g_txt, s_reg, s_dom, s_loc, exs, syns, ants))

            if not gloss_items:
                stats["frwikt_skipped_nogloss"] += 1
                continue

            key = (hw, pos)
            if key in all_keys:
                payload = extract_compact_frwikt_payload(d, pos, gloss_items)
                apply_frwikt_payload(all_keys[key], payload)
                stats["frwikt_matched_lemmas"] += 1
            else:
                if pos == "name" or len(hw) > 36:
                    stats["frwikt_skipped_name_or_long"] += 1
                    continue
                score = 0
                if pos in ("verb", "adj", "adv", "prep", "pron", "conj"):
                    score += 3
                if extract_verb_group(d, pos):
                    score += 4
                if extract_gender(d, pos):
                    score += 2
                if any(snd.get("ipa") for snd in (d.get("sounds") or [])):
                    score += 2
                if d.get("etymology_texts"):
                    score += 2
                if any(gi[4] for gi in gloss_items):
                    score += 3
                if len(gloss_items) >= 2:
                    score += 2
                if score >= 5:
                    payload = extract_compact_frwikt_payload(d, pos, gloss_items)
                    seq_tiebreak += 1
                    item = (score, -len(hw), seq_tiebreak, hw, pos, payload)
                    if len(frwikt_heap) < args.max_frwikt_only:
                        heapq.heappush(frwikt_heap, item)
                    elif item > frwikt_heap[0]:
                        heapq.heapreplace(frwikt_heap, item)
                else:
                    stats["frwikt_skipped_low_richness"] += 1

    for _sc, _nl, _tb, hw, pos, payload in sorted(frwikt_heap, key=lambda x: (-x[0], len(x[3]), x[3])):
        b = ensure_bucket(hw, pos, payload["dialect"])
        apply_frwikt_payload(b, payload)
        stats["frwikt_supplement_lemmas"] += 1
    frwikt_heap.clear()

    print(
        f"   -> FR-Wiktionary matched: {stats['frwikt_matched_lemmas']:,}, "
        f"rich supplement accepted: {stats['frwikt_supplement_lemmas']:,}",
        flush=True,
    )

    # ------------------------------------------------------------------
    # [3/5] Wikidata Lexemes French (wd:Q150, CC0 1.0)
    # ------------------------------------------------------------------
    print("[3/5] Loading Wikidata French Lexemes (wd:Q150)...", flush=True)
    wd_path = sdir / "wikidata/fr_lexemes.jsonl"
    if wd_path.exists():
        with open(wd_path, "r", encoding="utf-8") as f:
            for line in f:
                stats["wikidata_raw_records"] += 1
                r = json.loads(line)
                lm = nfc((r.get("lemma") or "").strip())
                pos = POS_NORMALIZE.get((r.get("pos") or "noun").lower().strip(), "noun")
                if not is_valid_french_headword(lm):
                    continue
                def_fr = clean_gloss(r.get("defFr"))
                def_en = clean_gloss(r.get("defEn"))
                if not def_fr and not def_en:
                    continue
                b = ensure_bucket(lm, pos, "Standard French")
                g = (r.get("gender") or "").lower().strip()
                if g in ("masculine", "feminine", "neuter") and not b["gender"]:
                    b["gender"] = g
                dtype = "bilingual_explanation" if (def_fr and def_en) else ("french_monolingual" if def_fr else "english_gloss")
                b["senses"].append((3, def_fr, def_en, dtype, "community_reviewed", None, None, None, [], [], []))
                stats["wikidata_accepted_senses"] += 1
    print(f"   -> Wikidata senses accepted: {stats['wikidata_accepted_senses']:,}", flush=True)

    # ------------------------------------------------------------------
    # [4/5] Open Multilingual WordNet French — WOLF + Princeton WN 3.0 Glosses
    # ------------------------------------------------------------------
    print("[4/5] Loading OMW French (WOLF) + Princeton WordNet 3.0...", flush=True)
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
                    eng_syn_lemmas[parts[0]].append(parts[2].replace("_", " "))

    omw_pos_map = {"n": "noun", "v": "verb", "a": "adj", "s": "adj", "r": "adv"}
    fra_tab = sdir / "omw/wn-data-fra.tab"
    if fra_tab.exists():
        with open(fra_tab, "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("#") or not line.strip():
                    continue
                stats["omw_raw_rows"] += 1
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3 and parts[1] in ("lemma", "fra:lemma"):
                    syn_id = parts[0].strip()
                    lemma = nfc(parts[2].strip().replace("_", " "))
                    pos = omw_pos_map.get(syn_id.split("-")[-1], "noun")
                    if not is_valid_french_headword(lemma):
                        continue
                    if (lemma, pos) not in all_keys and len(lemma.split()) > 2:
                        continue
                    alt_syn_id = f"{syn_id[:-2]}-a" if syn_id.endswith("-s") else syn_id
                    en_words = eng_syn_lemmas.get(syn_id) or eng_syn_lemmas.get(alt_syn_id, [])
                    pwn_def = pwn_glosses.get(syn_id) or pwn_glosses.get(alt_syn_id)
                    if not pwn_def and not en_words:
                        continue
                    gloss_txt = f"{'; '.join(en_words[:4])} — {pwn_def}" if (en_words and pwn_def) else (pwn_def or "; ".join(en_words[:5]))
                    b = ensure_bucket(lemma, pos, "Standard French")
                    b["senses"].append((4, None, gloss_txt[:380], "english_gloss", "community_reviewed", None, None, None, [], [], []))
                    stats["omw_accepted_senses"] += 1
    pwn_glosses.clear()
    eng_syn_lemmas.clear()
    print(f"   -> OMW French senses accepted: {stats['omw_accepted_senses']:,}", flush=True)

    # Attach deferred inflections from EN-Wikt onto parent lemmas
    attached_inflections = stats["attached_inflected_forms_direct"]
    for surf, parent, pos, lbl in deferred_inflections:
        key = (parent, pos)
        if key in all_keys:
            if len(all_keys[key]["forms"]) < 64:
                all_keys[key]["forms"].append((surf, lbl))
                attached_inflections += 1
        else:
            cands = fold_to_keys.get(normalize_french_search(parent), [])
            matched = [k for k in cands if k[1] == pos] or cands[:1]
            for mk in matched:
                if len(all_keys[mk]["forms"]) < 64:
                    all_keys[mk]["forms"].append((surf, lbl))
                    attached_inflections += 1
    deferred_inflections.clear()
    stats["attached_inflected_forms"] = attached_inflections
    print(f"   -> Attached inflected/conjugated forms: {attached_inflections:,}", flush=True)

    # ------------------------------------------------------------------
    # [5/5] Tatoeba French-English Bilingual Usage Examples (CC BY 2.0 FR)
    # ------------------------------------------------------------------
    print("[5/5] Loading Tatoeba French-English usage examples...", flush=True)
    tatoeba_by_token: dict[str, list[dict[str, str]]] = defaultdict(list)
    fra_path = sdir / "tatoeba/fra_sentences.tsv.bz2"
    links_path = sdir / "tatoeba/fra-eng_links.tsv.bz2"
    eng_path = sdir / "tatoeba/eng_sentences.tsv.bz2"

    if fra_path.exists() and links_path.exists() and eng_path.exists():
        fra_sents: dict[str, str] = {}
        with bz2.open(fra_path, "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3:
                    sid = parts[0].strip()
                    sent = nfc(WHITESPACE_RE.sub(" ", parts[2]).strip())
                    if 10 <= len(sent) <= 170 and FRENCH_LETTER_RE.search(sent):
                        fra_sents[sid] = sent
        eng_ids_needed: set[str] = set()
        fra_to_eng: dict[str, str] = {}
        with bz2.open(links_path, "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 2 and parts[0] in fra_sents:
                    fra_to_eng[parts[0]] = parts[1]
                    eng_ids_needed.add(parts[1])
        eng_sents: dict[str, str] = {}
        with bz2.open(eng_path, "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) >= 3 and parts[0] in eng_ids_needed:
                    eng_sents[parts[0]] = WHITESPACE_RE.sub(" ", parts[2]).strip()

        valid_norm_tokens = set(fold_to_keys.keys())
        for sid, fr_text in fra_sents.items():
            eid = fra_to_eng.get(sid)
            en_text = eng_sents.get(eid, "") if eid else ""
            if not en_text:
                continue
            for tok in set(re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ'-]{2,}", fr_text)):
                tok_n = normalize_french_search(tok)
                if tok_n in valid_norm_tokens and len(tatoeba_by_token[tok_n]) < 2:
                    tatoeba_by_token[tok_n].append({
                        "sourceText": fr_text,
                        "targetText": en_text,
                        "attribution": "Tatoeba Project (CC BY 2.0 FR)",
                    })
        fra_sents.clear()
        fra_to_eng.clear()
        eng_sents.clear()
    fold_to_keys.clear()
    print(f"   -> Tatoeba token-example buckets: {len(tatoeba_by_token):,}", flush=True)

    # ------------------------------------------------------------------
    # Build Schema v4 SQLite Core & Extended Databases
    # ------------------------------------------------------------------
    final_records = [b for b in all_keys.values() if b["senses"]]
    all_keys.clear()
    final_records.sort(key=lambda r: (normalize_french_search(r["headword"]), r["headword"], r["pos"]))
    print(f"Writing {len(final_records):,} verified Schema v4 French entries to SQLite...", flush=True)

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
            gender_or_class TEXT,
            verb_group TEXT,
            primary_ipa TEXT,
            audio_file TEXT,
            dialect TEXT,
            register_label TEXT,
            definition_fr TEXT,
            definition_en TEXT,
            primary_definition TEXT NOT NULL,
            definition_type TEXT NOT NULL CHECK(definition_type IN ('french_monolingual','bilingual_explanation','english_gloss','machine_translated','unavailable')),
            verification_status TEXT NOT NULL CHECK(verification_status IN ('human_verified','community_reviewed','unverified_import','conflict_flagged','rejected')),
            has_conflict INTEGER NOT NULL DEFAULT 0,
            source_id INTEGER NOT NULL REFERENCES sources(id)
        );
        CREATE TABLE word_forms (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL REFERENCES entries(id),
            form TEXT NOT NULL,
            form_norm TEXT,
            form_label TEXT
        );
        CREATE VIRTUAL TABLE entries_fts USING fts5(
            headword,
            definition_fr,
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
            definition_fr TEXT,
            definition_en TEXT,
            definition_type TEXT NOT NULL,
            source_id INTEGER NOT NULL,
            verification_status TEXT NOT NULL,
            register_label TEXT,
            domain_label TEXT,
            region_label TEXT,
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
            conjugation_json TEXT,
            related_words TEXT,
            derived_words TEXT,
            verb_group TEXT,
            gender_or_class TEXT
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

    def_type_counts: Counter[str] = Counter()
    source_counts: Counter[int] = Counter()
    dialect_counts: Counter[str] = Counter()
    gender_counts: Counter[str] = Counter()
    vgroup_counts: Counter[str] = Counter()
    conflict_review_id = 1
    with_examples_count = 0
    with_ipa_count = 0
    with_audio_count = 0
    with_etym_count = 0
    wf_id = 1
    sense_id = 1

    entries_batch = []
    fts_batch = []
    forms_batch = []
    senses_batch = []
    ext_batch = []
    conflicts_batch = []

    def flush_batches():
        if entries_batch:
            c_conn.executemany("INSERT INTO entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);", entries_batch)
            entries_batch.clear()
        if fts_batch:
            c_conn.executemany("INSERT INTO entries_fts(rowid, headword, definition_fr, definition_en, primary_definition) VALUES (?, ?, ?, ?, ?);", fts_batch)
            fts_batch.clear()
        if forms_batch:
            c_conn.executemany("INSERT INTO word_forms VALUES (?, ?, ?, ?, ?);", forms_batch)
            forms_batch.clear()
        if senses_batch:
            e_conn.executemany("INSERT INTO senses_ext VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);", senses_batch)
            senses_batch.clear()
        if ext_batch:
            e_conn.executemany("INSERT INTO entry_extensions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);", ext_batch)
            ext_batch.clear()
        if conflicts_batch:
            e_conn.executemany("INSERT INTO conflict_reviews VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);", conflicts_batch)
            conflicts_batch.clear()

    for idx, b in enumerate(final_records, start=1):
        hw = b["headword"]
        hw_l = hw.lower()
        hw_norm = normalize_french_search(hw)
        hw_norm_opt = None if hw_norm == hw_l else hw_norm
        pos_id = get_pos_id(b["pos"])

        seen_senses = set()
        dedup_senses = []
        for s in b["senses"]:
            sk = (s[0], s[1] or "", s[2] or "")
            if sk not in seen_senses:
                seen_senses.add(sk)
                dedup_senses.append(s)

        ordered_senses = sorted(
            dedup_senses,
            key=lambda s: (0 if (s[1] and s[2]) else (1 if s[1] else 2), s[0]),
        )
        best_src, best_fr, best_en, best_dtype, best_verif, best_reg, _bd, _bl, _ex, _sy, _an = ordered_senses[0]

        if best_fr and not best_en:
            en_cands = [s[2] for s in ordered_senses if s[2]]
            if en_cands:
                best_en = en_cands[0]
                best_dtype = "bilingual_explanation"
        elif best_en and not best_fr:
            fr_cands = [s[1] for s in ordered_senses if s[1]]
            if fr_cands:
                best_fr = fr_cands[0]
                best_dtype = "bilingual_explanation"

        src_ids = {s[0] for s in ordered_senses}
        fr_defs_u = {normalize_french_search(s[1]) for s in ordered_senses if s[1]}
        en_defs_u = {s[2].lower() for s in ordered_senses if s[2]}
        has_conflict = 1 if len(src_ids) > 1 and (len(fr_defs_u) > 2 or len(en_defs_u) > 2) else 0
        if has_conflict:
            best_verif = "conflict_flagged"

        primary_def_display = best_fr if best_fr else (best_en or "")
        sv = b["script_variant"]
        sv_norm = normalize_french_search(sv) if sv else None
        if sv_norm == sv:
            sv_norm = None

        audio_file = b["audio_refs"][0]["file"] if b["audio_refs"] else None
        if b["primary_ipa"]:
            with_ipa_count += 1
        if audio_file:
            with_audio_count += 1
        if b["etymology"]:
            with_etym_count += 1
        if b["gender"]:
            gender_counts[b["gender"]] += 1
        if b["verb_group"]:
            vgroup_counts[b["verb_group"]] += 1

        reg_out = b["register"] or best_reg
        def_type_counts[best_dtype] += 1
        source_counts[best_src] += 1
        dialect_counts[b["dialect"]] += 1

        entries_batch.append((
            idx, hw, hw_l, hw_norm_opt, sv, sv_norm, pos_id, b["gender"], b["verb_group"],
            b["primary_ipa"], audio_file, b["dialect"], reg_out, best_fr, best_en,
            primary_def_display, best_dtype, best_verif, has_conflict, best_src,
        ))

        compact_hw = fold_compact_key(hw)
        fts_hw_tokens = " ".join(dict.fromkeys(tok for tok in [hw, hw_norm, compact_hw if compact_hw != hw_norm else ""] if tok))
        fts_fr_tokens = " ".join(dict.fromkeys(tok for tok in [best_fr or "", normalize_french_search(best_fr or "")] if tok))
        fts_prim_tokens = fts_fr_tokens if best_fr else (best_en or "")
        fts_batch.append((idx, fts_hw_tokens, fts_fr_tokens, best_en or "", fts_prim_tokens))

        seen_forms: dict[str, str] = {}
        for frm, flbl in b["forms"]:
            fl = frm.lower()
            if fl != hw_l and fl not in seen_forms:
                seen_forms[fl] = flbl
        if compact_hw and compact_hw != hw_norm and compact_hw not in seen_forms:
            seen_forms[compact_hw] = "orthographic variant"
        for frm_l, flbl in list(seen_forms.items())[:64]:
            fn = normalize_french_search(frm_l)
            forms_batch.append((wf_id, idx, frm_l, None if fn == frm_l else fn, flbl))
            wf_id += 1

        tatoeba_exs = tatoeba_by_token.get(hw_norm, [])
        entry_had_ex = False
        for s_num, (s_src, s_fr, s_en, s_dtype, s_verif, s_reg, s_dom, s_loc, s_exs, s_syns, s_ants) in enumerate(ordered_senses, start=1):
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
            senses_batch.append((
                sense_id, idx, s_num, b["pos"], s_fr, s_en, s_dtype, s_src, s_verif,
                s_reg, s_dom, s_loc, json.dumps(merged_ex, ensure_ascii=False),
                json.dumps(syn_list, ensure_ascii=False), json.dumps(ant_list, ensure_ascii=False),
            ))
            sense_id += 1
        if entry_had_ex:
            with_examples_count += 1

        dedup_ipas = []
        seen_ipa = set()
        for item in b["all_ipas"]:
            ki = (item["ipa"], tuple(item.get("tags") or []))
            if ki not in seen_ipa:
                seen_ipa.add(ki)
                dedup_ipas.append(item)

        conj_dedup = []
        seen_conj = set()
        for citem in b["conjugations"]:
            ck = (citem["form"], citem["label"])
            if ck not in seen_conj:
                seen_conj.add(ck)
                conj_dedup.append(citem)

        rel_words = list(dict.fromkeys(b["related_words"]))[:10]
        drv_words = list(dict.fromkeys(b["derived_words"]))[:10]

        if dedup_ipas or b["etymology"] or b["audio_refs"] or has_conflict or conj_dedup or rel_words or drv_words:
            cnote = "Cross-source French/English glosses preserved separately for linguist review." if has_conflict else None
            ext_batch.append((
                idx,
                json.dumps(dedup_ipas[:6], ensure_ascii=False),
                b["etymology"],
                json.dumps(b["audio_refs"], ensure_ascii=False) if b["audio_refs"] else None,
                cnote,
                json.dumps(conj_dedup[:36], ensure_ascii=False) if conj_dedup else None,
                json.dumps(rel_words, ensure_ascii=False) if rel_words else None,
                json.dumps(drv_words, ensure_ascii=False) if drv_words else None,
                b["verb_group"],
                b["gender"],
            ))

        if has_conflict:
            conflict_versions = []
            for s_src, s_fr, s_en, s_dtype, s_verif, _sr, _sd, _sl, _sx, _sy, _sa in ordered_senses[:8]:
                sm = source_lookup.get(s_src, {"code": "unknown", "name": "Unknown", "license": ""})
                conflict_versions.append({
                    "sourceCode": sm["code"],
                    "sourceName": sm["name"],
                    "license": sm["license"],
                    "definitionFr": s_fr,
                    "definitionEn": s_en,
                    "definitionType": s_dtype,
                    "verificationStatus": s_verif,
                })
            conflicts_batch.append((
                conflict_review_id, idx, hw, b["pos"],
                json.dumps(conflict_versions, ensure_ascii=False),
                "Multiple distinct definitions supplied across French Wiktionary, English Wiktionary, Wikidata, and WOLF/WordNet.",
                "pending", "conflict_flagged", None,
            ))
            conflict_review_id += 1

        if idx % 5000 == 0:
            flush_batches()

    flush_batches()
    final_records.clear()
    tatoeba_by_token.clear()

    print("Building SQLite B-tree indexes...", flush=True)
    c_conn.execute("CREATE INDEX idx_entries_headword_lower ON entries(headword_lower);")
    c_conn.execute("CREATE INDEX idx_entries_headword_norm ON entries(headword_norm) WHERE headword_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_entries_script_variant ON entries(script_variant) WHERE script_variant IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_entries_def_type ON entries(definition_type);")
    c_conn.execute("CREATE INDEX idx_entries_dialect ON entries(dialect);")
    c_conn.execute("CREATE INDEX idx_entries_vgroup ON entries(verb_group) WHERE verb_group IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_word_forms_form ON word_forms(form);")
    c_conn.execute("CREATE INDEX idx_word_forms_form_norm ON word_forms(form_norm) WHERE form_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_word_forms_entry_id ON word_forms(entry_id);")
    e_conn.execute("CREATE INDEX idx_senses_ext_entry_id ON senses_ext(entry_id);")

    sql_entries = int(c_conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0])
    sql_distinct_hw = int(c_conn.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries;").fetchone()[0])
    sql_distinct_norm = int(c_conn.execute("SELECT COUNT(DISTINCT COALESCE(headword_norm, headword_lower)) FROM entries;").fetchone()[0])
    sql_word_forms = int(c_conn.execute("SELECT COUNT(*) FROM word_forms;").fetchone()[0])
    sql_total_senses = int(e_conn.execute("SELECT COUNT(*) FROM senses_ext;").fetchone()[0])
    sql_conflicts = int(e_conn.execute("SELECT COUNT(*) FROM conflict_reviews;").fetchone()[0])

    core_meta = [
        ("pack_id", "fr-lexica-schema-v4"),
        ("schema_version", "4"),
        ("pack_layer", "core"),
        ("pack_version", PACK_VERSION_CORE),
        ("dataset_version", DATASET_VERSION),
        ("accepted_entries", str(sql_entries)),
        ("distinct_headwords", str(sql_distinct_hw)),
        ("distinct_normalized_lemmas", str(sql_distinct_norm)),
        ("core_primary_senses", str(sql_entries)),
        ("total_senses", str(sql_total_senses)),
        ("total_word_forms", str(sql_word_forms)),
        ("french_monolingual_count", str(def_type_counts["french_monolingual"])),
        ("bilingual_count", str(def_type_counts["bilingual_explanation"])),
        ("english_gloss_count", str(def_type_counts["english_gloss"])),
        ("machine_translated_count", "0"),
        ("conflict_count", str(sql_conflicts)),
    ]
    c_conn.executemany("INSERT INTO metadata VALUES (?, ?);", core_meta)

    ext_meta = [
        ("pack_id", "fr-lexica-schema-v4-extended"),
        ("schema_version", "4"),
        ("pack_layer", "extended"),
        ("pack_version", PACK_VERSION_EXT),
        ("dataset_version", DATASET_VERSION),
        ("total_senses", str(sql_total_senses)),
        ("conflict_count", str(sql_conflicts)),
    ]
    e_conn.executemany("INSERT INTO metadata VALUES (?, ?);", ext_meta)

    c_conn.commit()
    e_conn.commit()

    qc_core = c_conn.execute("PRAGMA integrity_check;").fetchone()[0]
    qc_ext = e_conn.execute("PRAGMA integrity_check;").fetchone()[0]
    assert qc_core == "ok", f"Core integrity check failed: {qc_core}"
    assert qc_ext == "ok", f"Extended integrity check failed: {qc_ext}"

    fts_fr_cafe = len(c_conn.execute("SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'cafe' LIMIT 10;").fetchall())
    fts_en_book = len(c_conn.execute("SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'definition_en: book' LIMIT 10;").fetchall())

    c_conn.close()
    e_conn.close()

    print("Compressing Core & Extended SQLite databases with gzip...", flush=True)
    fast_gzip_file(core_db, core_gz)
    fast_gzip_file(ext_db, ext_gz)

    core_bytes = core_db.stat().st_size
    core_gz_bytes = core_gz.stat().st_size
    core_sha = sha256_file(core_db)
    core_gz_sha = sha256_file(core_gz)

    ext_bytes = ext_db.stat().st_size
    ext_gz_bytes = ext_gz.stat().st_size
    ext_sha = sha256_file(ext_db)
    ext_gz_sha = sha256_file(ext_gz)

    release_base = f"https://github.com/{REPO_SLUG}/releases/download/{RELEASE_TAG}"

    manifest = {
        "packId": "fr-lexica-schema-v4",
        "targetLanguage": "fr",
        "format": "sqlite-gzip",
        "packLayer": "core",
        "schemaVersion": 4,
        "packVersion": PACK_VERSION_CORE,
        "datasetVersion": DATASET_VERSION,
        "releaseTag": RELEASE_TAG,
        "downloadUrl": f"{release_base}/lexica_french_core.db.gz",
        "compressedSizeBytes": core_gz_bytes,
        "compressedSha256": core_gz_sha,
        "uncompressedSizeBytes": core_bytes,
        "uncompressedSha256": core_sha,
        "acceptedEntries": sql_entries,
        "distinctHeadwords": sql_distinct_hw,
        "distinctNormalizedLemmas": sql_distinct_norm,
        "totalSenses": sql_total_senses,
        "corePrimarySenses": sql_entries,
        "totalWordForms": sql_word_forms,
        "frenchMonolingualCount": def_type_counts["french_monolingual"],
        "bilingualExplanationCount": def_type_counts["bilingual_explanation"],
        "englishGlossOnlyCount": def_type_counts["english_gloss"],
        "machineTranslatedCount": 0,
        "conflictCount": sql_conflicts,
        "extendedCompanion": {
            "packId": "fr-lexica-schema-v4-extended",
            "packLayer": "extended",
            "schemaVersion": 4,
            "packVersion": PACK_VERSION_EXT,
            "optional": True,
            "autoDownload": False,
            "compressedSizeBytes": ext_gz_bytes,
            "compressedSha256": ext_gz_sha,
            "uncompressedSizeBytes": ext_bytes,
            "uncompressedSha256": ext_sha,
            "downloadUrl": f"{release_base}/lexica_french_extended.db.gz",
        },
        "attribution": {
            "sourceName": "French Wiktionary, Kaikki EN-Wiktionary French, Wikidata Q150, WOLF/OMW French & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC0 1.0; CeCILL-C; WordNet 3.0; CC BY 2.0 FR",
            "attributionText": (
                "Genuine open-licensed French lexicography compiled from fr.wiktionary.org via Kaikki.org (CC BY-SA 4.0 & GFDL), "
                "en.wiktionary.org French via Kaikki.org (CC BY-SA 4.0 & GFDL), Wikidata Lexemes Q150 (CC0 1.0), "
                "Open Multilingual WordNet French — WOLF + Princeton WordNet 3.0 (CeCILL-C; WordNet 3.0), and Tatoeba Project (CC BY 2.0 FR)."
            ),
            "sourceUrl": "https://fr.wiktionary.org/",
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
        "appVsDataLicensingNote": (
            "French dictionary data is compiled from open-licensed corpora (CC BY-SA 4.0, CC0 1.0, CeCILL-C, WordNet 3.0, CC BY 2.0 FR). "
            "The LEXICA application interface and client software are proprietary."
        ),
    }

    report = {
        "packId": "fr-lexica-schema-v4",
        "datasetVersion": DATASET_VERSION,
        "schemaVersion": 4,
        "integrityCheckCore": qc_core,
        "integrityCheckExtended": qc_ext,
        "acceptedEntries": sql_entries,
        "distinctHeadwords": sql_distinct_hw,
        "distinctNormalizedLemmas": sql_distinct_norm,
        "totalSenses": sql_total_senses,
        "totalWordForms": sql_word_forms,
        "definitionTypeBreakdown": dict(def_type_counts),
        "primarySourceBreakdown": {
            SOURCES_METADATA[sid - 1][1]: cnt for sid, cnt in source_counts.items()
        },
        "genderBreakdown": dict(gender_counts),
        "verbGroupBreakdown": dict(vgroup_counts),
        "dialectBreakdown": dict(dialect_counts.most_common(12)),
        "entriesWithExamples": with_examples_count,
        "entriesWithIpa": with_ipa_count,
        "entriesWithAudio": with_audio_count,
        "entriesWithEtymology": with_etym_count,
        "conflictCount": sql_conflicts,
        "ftsVerification": {"match_cafe": fts_fr_cafe, "match_en_book": fts_en_book},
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
    print(json.dumps(report, indent=2, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
