#!/usr/bin/env python3
"""
LEXICA — Assignment 034: Fulfulde Schema v4 Core + Extended SQLite Builder

Ingests audited open-licensed Fulfulde (Fula, macrolanguage ff) sources:
  1. Lexica Curated & Recovery Fulfulde Corpora (CC0 1.0 / Lexica Project License)
     - Includes all 20 Assignment 016-018 Recovery entries (fixing canonical Naggge -> Nagge
       while retaining Naggge in word_forms, and flagging ff-rec-004 'A jaaraama' and
       ff-rec-005 'Ndiyam' in conflict_reviews for external native-speaker verification)
     - Includes Lexica curated Nigerian Adamawa, Pulaar & Pular starter entries
  2. English Wiktionary Fula via Kaikki.org (CC BY-SA 4.0 & GFDL)
  3. French Wiktionary Peul via Kaikki.org (CC BY-SA 4.0 & GFDL)
     - Enriches overlapping entries with French definitions & preserves French-only entries as
       definition_type='french_gloss'
  4. Wikidata Lexemes Fula Q33454 & Fulfulde Q35022 (CC0 1.0)
     - Repaired non-standard Czech d-caron/stroke artifacts (ď/đ -> ɗ) with original forms
       preserved in word_forms and flagged in conflict_reviews
     - Resolves P5185 noun classes & P5137 sense concept glosses
  5. Unicode CLDR Fulfulde Latin (ff) & Adlam (ff-Adlm) (Unicode-3.0)
     - Months, weekdays, calendar/time units, territories, languages & currencies
     - Pairs Latin headword + Adlam script_variant + English reference gloss
  6. Tatoeba Project Pulaar (fuc) & Nigerian Fulfulde (fuv) Sentence Corpus (CC BY 2.0 FR / CC BY 4.0)
  7. Polyglotta Africana (Sigismund Koelle, 1854 via lexibank/CLDF, CC BY 4.0)
     - Historical Nigerian (Kano, Goburu) & Western (Timbo, Saalum) Fulfulde forms explicitly
       labelled Historical (Koelle 1854)

Usage:
  python3 scripts/build_fulfulde_schema_v4.py --out-dir .
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import json
import re
import sqlite3
import subprocess
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

PACK_ID_CORE = "ff-lexica-schema-v4"
PACK_ID_EXT = "ff-lexica-schema-v4-extended"
PACK_VERSION_CORE = "0.8.0-ff-core"
PACK_VERSION_EXT = "0.8.0-ff-extended"
DATASET_VERSION = "2026.12-fulfulde-schema-v4-v0.8.0"
RELEASE_TAG = "prototype-ff-core-v0.8.0"
RELEASE_BASE_URL = f"https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/{RELEASE_TAG}"

SOURCES_METADATA = [
    (
        1,
        "lexica-curated-ff",
        "Lexica Curated & Recovery Fulfulde Corpus (BUK CSNL / Project Research)",
        "CC0 1.0 / Lexica Project License",
        "Curated Nigerian Adamawa, Sokoto/Gombe, Pulaar, Pular & Pan-Fulfulde starter and recovery entries authored for LEXICA (AWAITING_EXTERNAL_REVIEW).",
        "https://github.com/ahmad-maxai/lexica-dictionary-new",
        DATASET_VERSION,
    ),
    (
        2,
        "kaikki-en-wikt-ff",
        "English Wiktionary Fula via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract). English glosses, IPA, etymology, dialect labels & forms.",
        "https://kaikki.org/dictionary/Fula/",
        "2026-12-07",
    ),
    (
        3,
        "kaikki-fr-wikt-ff",
        "French Wiktionary Peul via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors (fr.wiktionary.org) & Tatu Ylönen (Kaikki.org / Wiktextract). French glosses, IPA & Peul grammatical forms.",
        "https://kaikki.org/frwiktionary/Peul/index.html",
        "2026-12-07",
    ),
    (
        4,
        "wikidata-q33454",
        "Wikidata Lexemes (Fula Q33454 / Fulfulde Q35022)",
        "CC0 1.0",
        "Public domain structured Fula/Fulfulde lexemes, noun classes (P5185), concept links (P5137) & forms from Wikidata contributors.",
        "https://www.wikidata.org/wiki/Wikidata:Lexicographical_data",
        "2026-12-07",
    ),
    (
        5,
        "unicode-cldr-ff",
        "Unicode CLDR Fulfulde Latin (ff) & Adlam (ff-Adlm)",
        "Unicode-3.0",
        "Copyright Unicode, Inc. Open-licensed Fulfulde calendar terms, units, languages, currencies & territories in both Latin and Adlam scripts.",
        "https://github.com/unicode-org/cldr-json",
        "46-main",
    ),
    (
        6,
        "polyglotta-koelle-1854",
        "Polyglotta Africana (Sigismund Koelle 1854, via CLDF Lexibank)",
        "CC BY 4.0",
        "Sigismund Wilhelm Koelle (1854), Polyglotta Africana digitized via CLDF Lexibank. Strictly labelled historical comparative data (Kano, Goburu, Timbo, Saalum).",
        "https://github.com/lexibank/polyglottaafricana",
        "1854 / Lexibank CLDF",
    ),
    (
        7,
        "tatoeba-ff",
        "Tatoeba Fulfulde Sentence Corpus (fuc & fuv)",
        "CC BY 2.0 FR / CC BY 4.0",
        "Bilingual Pulaar (fuc) and Nigerian Fulfulde (fuv) usage sentences contributed by Tatoeba Project contributors.",
        "https://tatoeba.org/",
        "2026-12-07",
    ),
]

PLACEHOLDER_PATTERNS = [
    re.compile(r"^fulfulde lexical entry\.?$", re.I),
    re.compile(r"^fulfulde entry\.?$", re.I),
    re.compile(r"^fula entry\.?$", re.I),
    re.compile(r"^definition needed\.?$", re.I),
    re.compile(r"^n/?a\.?$", re.I),
    re.compile(r"^tbd\.?$", re.I),
    re.compile(r"^todo\.?$", re.I),
    re.compile(r"^(the|a|an|of|to|in|same as)$", re.I),
    re.compile(r"^(see|cf\.|alt\.)\s+.+$", re.I),
]

WHITESPACE_RE = re.compile(r"\s+")
ADLAM_RE = re.compile(r"[\U0001E900-\U0001E95F]")
FULFULDE_SPECIAL_RE = re.compile(r"[ɓɗƴŋɲñƁƊƳŊƝÑ]")
NON_STD_D_RE = re.compile(r"[ďđĎĐ]")

FULFULDE_MARKERS = {
    "ko", "nde", "nder", "e", "mo", "be", "ɓe", "ngol", "ngal", "ngel",
    "kal", "dam", "ɗam", "dum", "ɗum", "hono", "walla", "ngam", "gila",
    "dow", "les", "yeeso", "caggal", "neɗɗo", "neddo", "huunde", "hunde",
    "konngol", "firti", "waɗi", "wadi", "wonande", "fof", "fuu", "kala",
    "maa", "mum", "mun", "pulaaku", "salminaango", "salminande", "yimɓe",
    "daabaaji", "leydi", "suudu", "nyaamdu", "ñamri", "ndiyam", "kosam",
}

ENGLISH_MARKERS = {
    "the", "a", "an", "of", "and", "or", "in", "on", "at", "for", "with",
    "from", "to", "by", "as", "into", "is", "are", "was", "were", "used",
    "kind", "type", "person", "something", "anything", "which", "that",
    "who", "plural", "singular", "abbreviation", "abriviation", "variant",
    "alternative", "mind", "intelligence", "caution", "prudence",
}


def nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text or "")


def normalize_fulfulde_exact(text: str) -> str:
    return nfc(text).strip().lower()


def normalize_fulfulde_flexible(text: str) -> str:
    """Fold hooked letters, regional orthography, Lepsius diacritics & apostrophes to ASCII keys."""
    if not text:
        return ""
    s = nfc(text).strip().lower()
    s = (
        s.replace("ɓ", "b")
        .replace("ɗ", "d")
        .replace("ď", "d")
        .replace("đ", "d")
        .replace("ƴ", "y")
        .replace("ŋ", "n")
        .replace("ɲ", "ny")
        .replace("ñ", "ny")
    )
    nfd = unicodedata.normalize("NFD", s)
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return re.sub(r"[’'ʼ‘`\-]", " ", stripped).strip()


def normalize_fulfulde_compact(text: str) -> str:
    return re.sub(r"[\s\-’'ʼ‘`]+", "", normalize_fulfulde_flexible(text))


def canonicalize_bamako_nerdc(text: str) -> str:
    """Convert non-standard ď/đ substitution artifacts to canonical implosive ɗ."""
    return nfc(text).replace("ď", "ɗ").replace("Ď", "Ɗ").replace("đ", "ɗ").replace("Đ", "Ɗ")


def is_placeholder_or_empty(text: str | None) -> bool:
    if not text:
        return True
    t = WHITESPACE_RE.sub(" ", text).strip()
    if len(t) < 2 or not any(ch.isalnum() for ch in t):
        return True
    return any(p.match(t) for p in PLACEHOLDER_PATTERNS)


def looks_like_english_only(text: str | None) -> bool:
    t = WHITESPACE_RE.sub(" ", text or "").strip()
    if not t:
        return False
    if FULFULDE_SPECIAL_RE.search(t):
        return False
    tokens = [tok for tok in re.split(r"[^a-zA-Zɓɗƴŋɲñ’']+", t.lower()) if tok]
    if not tokens:
        return False
    ff_hits = sum(1 for tok in tokens if tok in FULFULDE_MARKERS)
    en_hits = sum(1 for tok in tokens if tok in ENGLISH_MARKERS)
    if re.match(r"^(to|a|an|the|used|one who|he who|she who|plural of)\s+[a-z]{2,}\b", t.lower()) and ff_hits == 0:
        return True
    if en_hits > 0 and ff_hits == 0:
        return True
    return len(tokens) >= 3 and ff_hits == 0 and bool(re.match(r"^[a-z\s,;().'/-]+$", t, re.I))


def extract_claim_qids(claims_dict: dict[str, Any] | None, props: tuple[str, ...]) -> list[str]:
    out: list[str] = []
    for prop in props:
        for st in (claims_dict or {}).get(prop) or []:
            if isinstance(st, str):
                if st.startswith("Q"):
                    out.append(st)
                continue
            if not isinstance(st, dict):
                continue
            dv = (st.get("mainsnak") or {}).get("datavalue") or {}
            val = dv.get("value")
            if isinstance(val, dict):
                qid = val.get("id")
                if isinstance(qid, str) and qid.startswith("Q"):
                    out.append(qid)
    return out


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


def clean_adlam_variant(text: str | None) -> str | None:
    if not text:
        return None
    s = nfc(text).replace("(Adlam)", "").strip()
    return s if s else None


def load_curated_and_recovery_entries() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    cmd = [
        "npx",
        "tsx",
        "-e",
        (
            "import { FULFULDE_RECOVERY_CORPUS } from './src/data/fulfuldeRecoveryCorpus';"
            "import { VERIFIED_SEED_ENTRIES } from './src/data/seedDictionary';"
            "import { DICTIONARY_ENTRIES } from './src/data/dictionaryData';"
            "console.log(JSON.stringify({"
            "  recovery: FULFULDE_RECOVERY_CORPUS,"
            "  starter: [...VERIFIED_SEED_ENTRIES.filter(e=>e.sourceLang==='ff'), ...DICTIONARY_ENTRIES.filter(e=>e.sourceLang==='ff')]"
            "}));"
        ),
    ]
    out = subprocess.check_output(cmd)
    payload = json.loads(out.decode("utf-8"))
    return payload["recovery"], payload["starter"]


def load_tatoeba_examples(tatoeba_path: Path) -> tuple[dict[str, list[dict[str, str]]], int]:
    if not tatoeba_path.exists():
        return {}, 0
    items = json.loads(tatoeba_path.read_text(encoding="utf-8"))
    by_token: dict[str, list[dict[str, str]]] = defaultdict(list)
    total_sentences = 0
    for item in items:
        sent = nfc(WHITESPACE_RE.sub(" ", item.get("text") or "").strip())
        if not sent:
            continue
        total_sentences += 1
        lang = item.get("lang") or "fuc"
        en_text = ""
        for tr in item.get("translations") or []:
            if isinstance(tr, dict) and tr.get("lang") == "eng" and tr.get("text"):
                en_text = WHITESPACE_RE.sub(" ", tr["text"]).strip()
                break
        if not en_text:
            continue
        attr = (
            "Tatoeba Project (fuv · Nigerian Fulfulde · CC BY 2.0 FR)"
            if lang == "fuv"
            else "Tatoeba Project (fuc · Pulaar · CC BY 2.0 FR)"
        )
        for tok in set(re.findall(r"[^\W\d_]{3,}", sent.lower(), re.UNICODE)):
            tok_norm = normalize_fulfulde_compact(tok)
            if len(by_token[tok_norm]) < 3:
                by_token[tok_norm].append({
                    "sourceText": sent,
                    "targetText": en_text,
                    "attribution": attr,
                })
    return by_token, total_sentences


def load_cldr_entries(cldr_dir: Path) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not cldr_dir.exists():
        return records

    def add_cldr(hw_lat: str, hw_adlm: str | None, en_gloss: str, pos: str, domain: str):
        hw_clean = nfc(WHITESPACE_RE.sub(" ", hw_lat).strip())
        en_clean = WHITESPACE_RE.sub(" ", en_gloss).strip()
        if not hw_clean or not en_clean or len(hw_clean) < 2:
            return
        if hw_clean.lower() == en_clean.lower():
            return
        if re.match(r"^[0-9\s\-./+%²³°µ]+$", hw_clean):
            return
        adlm_clean = nfc(WHITESPACE_RE.sub(" ", hw_adlm).strip()) if hw_adlm and ADLAM_RE.search(hw_adlm) else None
        records.append({
            "headword": hw_clean,
            "adlam": adlm_clean,
            "en_gloss": f"{en_clean} ({domain})",
            "pos": pos,
            "domain": domain,
        })

    # 1. Territories
    t_ff = json.loads((cldr_dir / "ff_territories.json").read_text(encoding="utf-8"))["main"]["ff"]["localeDisplayNames"]["territories"]
    t_adlm = json.loads((cldr_dir / "ff_Adlm_territories.json").read_text(encoding="utf-8"))["main"]["ff-Adlm"]["localeDisplayNames"]["territories"]
    t_en = json.loads((cldr_dir / "en_territories.json").read_text(encoding="utf-8"))["main"]["en"]["localeDisplayNames"]["territories"]
    for code, lat_val in t_ff.items():
        if "-alt-" in code or code not in t_en or lat_val == code:
            continue
        add_cldr(lat_val, t_adlm.get(code), f"{t_en[code]}", "proper noun", "country or territory name")

    # 2. Languages
    l_ff = json.loads((cldr_dir / "ff_languages.json").read_text(encoding="utf-8"))["main"]["ff"]["localeDisplayNames"]["languages"]
    l_adlm = json.loads((cldr_dir / "ff_Adlm_languages.json").read_text(encoding="utf-8"))["main"]["ff-Adlm"]["localeDisplayNames"]["languages"]
    l_en = json.loads((cldr_dir / "en_languages.json").read_text(encoding="utf-8"))["main"]["en"]["localeDisplayNames"]["languages"]
    for code, lat_val in l_ff.items():
        if "-alt-" in code or code not in l_en or lat_val == code:
            continue
        add_cldr(lat_val, l_adlm.get(code), f"{l_en[code]} language", "proper noun", "language name")

    # 3. Currencies
    c_ff = json.loads((cldr_dir / "ff_currencies.json").read_text(encoding="utf-8"))["main"]["ff"]["numbers"]["currencies"]
    c_adlm = json.loads((cldr_dir / "ff_Adlm_currencies.json").read_text(encoding="utf-8"))["main"]["ff-Adlm"]["numbers"]["currencies"]
    c_en = json.loads((cldr_dir / "en_currencies.json").read_text(encoding="utf-8"))["main"]["en"]["numbers"]["currencies"]
    for code, item in c_ff.items():
        disp = item.get("displayName") if isinstance(item, dict) else None
        en_disp = c_en.get(code, {}).get("displayName")
        adlm_disp = c_adlm.get(code, {}).get("displayName")
        if disp and en_disp:
            add_cldr(disp, adlm_disp, en_disp, "noun", "currency")

    # 4. Months & Weekdays
    cal_ff = json.loads((cldr_dir / "ff_ca_gregorian.json").read_text(encoding="utf-8"))["main"]["ff"]["dates"]["calendars"]["gregorian"]
    cal_adlm = json.loads((cldr_dir / "ff_Adlm_ca_gregorian.json").read_text(encoding="utf-8"))["main"]["ff-Adlm"]["dates"]["calendars"]["gregorian"]
    cal_en = json.loads((cldr_dir / "en_ca_gregorian.json").read_text(encoding="utf-8"))["main"]["en"]["dates"]["calendars"]["gregorian"]
    for k, lat_val in cal_ff["months"]["format"]["wide"].items():
        add_cldr(lat_val, cal_adlm["months"]["format"]["wide"].get(k), cal_en["months"]["format"]["wide"].get(k, ""), "noun", "calendar month")
    for k, lat_val in cal_ff["days"]["format"]["wide"].items():
        add_cldr(lat_val, cal_adlm["days"]["format"]["wide"].get(k), cal_en["days"]["format"]["wide"].get(k, ""), "noun", "day of the week")

    # 5. Date fields
    df_ff = json.loads((cldr_dir / "ff_dateFields.json").read_text(encoding="utf-8"))["main"]["ff"]["dates"]["fields"]
    df_adlm = json.loads((cldr_dir / "ff_Adlm_dateFields.json").read_text(encoding="utf-8"))["main"]["ff-Adlm"]["dates"]["fields"]
    df_en = json.loads((cldr_dir / "en_dateFields.json").read_text(encoding="utf-8"))["main"]["en"]["dates"]["fields"]
    for k, obj in df_ff.items():
        if "-" in k or not isinstance(obj, dict) or not obj.get("displayName"):
            continue
        en_disp = df_en.get(k, {}).get("displayName")
        adlm_disp = df_adlm.get(k, {}).get("displayName")
        if en_disp and obj["displayName"].lower() != en_disp.lower():
            add_cldr(obj["displayName"], adlm_disp, en_disp, "noun", "time expression")

    return records


def load_polyglotta_entries(poly_dir: Path) -> list[dict[str, Any]]:
    forms_path = poly_dir / "forms.csv"
    params_path = poly_dir / "parameters.csv"
    if not forms_path.exists() or not params_path.exists():
        return []
    params = {r["ID"]: (r.get("Name") or "").strip() for r in csv.DictReader(params_path.open("r", encoding="utf-8"))}
    lang_labels = {
        "XII-C-6-a": "Historical (Koelle 1854 · Timbo Pular)",
        "XII-C-6-b": "Historical (Koelle 1854 · Saalum Pulaar)",
        "XII-C-6-c": "Historical (Koelle 1854 · Goburu Fulfulde)",
        "XII-C-6-d": "Historical (Koelle 1854 · Kano Fulfulde)",
    }
    records: list[dict[str, Any]] = []
    with forms_path.open("r", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            lid = r.get("Language_ID") or ""
            if lid not in lang_labels:
                continue
            hw = nfc(WHITESPACE_RE.sub(" ", (r.get("Form") or "")).strip())
            gloss = params.get(r.get("Parameter_ID") or "", "")
            if not hw or hw in {"-", "?"} or not gloss or len(hw) > 50 or "~" in hw:
                continue
            records.append({
                "headword": hw,
                "en_gloss": gloss,
                "dialect": lang_labels[lid],
                "pos": "noun" if not gloss.lower().startswith("to ") else "verb",
            })
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description="Build LEXICA Fulfulde Schema v4 Core + Extended Packs")
    parser.add_argument("--sources-dir", default="/tmp/ff_sources_034")
    parser.add_argument("--out-dir", default=".")
    args = parser.parse_args()

    t_start = time.perf_counter()
    sources_dir = Path(args.sources_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    core_db = out_dir / "lexica_fulfulde_core.db"
    ext_db = out_dir / "lexica_fulfulde_extended.db"
    core_gz = out_dir / "lexica_fulfulde_core.db.gz"
    ext_gz = out_dir / "lexica_fulfulde_extended.db.gz"
    manifest_path = out_dir / "fulfulde_pack_manifest.json"
    for p in [core_db, ext_db, core_gz, ext_gz, manifest_path]:
        if p.exists():
            p.unlink()

    pos_normalize_map = {
        "name": "proper noun",
        "adj": "adjective",
        "adv": "adverb",
        "intj": "interjection",
        "pron": "pronoun",
        "conj": "conjunction",
        "num": "numeral",
        "prep": "preposition",
        "det": "determiner",
        "particle": "particle",
        "plura": "plural",
        "character": "letter",
        "greeting": "expression",
        "count noun": "noun",
        "noun phrase": "phrase",
        "verb phrase": "phrase",
        "adverbial phrase": "adverb",
        "adjectival locution": "adjective",
        "phrasal verb": "verb",
    }

    all_buckets: dict[tuple[str, str], dict[str, Any]] = {}

    def ensure_bucket(hw: str, pos: str, order_priority: int = 1) -> dict[str, Any]:
        hw_nfc = nfc(WHITESPACE_RE.sub(" ", hw).strip())
        pos_clean = pos_normalize_map.get(pos.strip().lower(), pos.strip().lower()) or "noun"
        k = (normalize_fulfulde_exact(hw_nfc), pos_clean)
        if k not in all_buckets:
            all_buckets[k] = {
                "headword": hw_nfc,
                "pos": pos_clean,
                "order_priority": order_priority,
                "script_variant": None,
                "gender_or_class": None,
                "primary_ipa": None,
                "all_ipas": [],
                "dialect": "Pan-Fulfulde",
                "register": None,
                "etymology": None,
                "forms": [],
                "synonyms": [],
                "antonyms": [],
                "related_words": [],
                "derived_words": [],
                "had_orthography_artifact": False,
                "forced_conflict_note": None,
                "senses": [],
            }
        else:
            all_buckets[k]["order_priority"] = min(all_buckets[k]["order_priority"], order_priority)
        return all_buckets[k]

    # 1. Load Curated & Recovery Corpora
    recovery_records, starter_records = load_curated_and_recovery_entries()
    print(f"Loaded Recovery entries: {len(recovery_records)}, Starter entries: {len(starter_records)}")

    for r in recovery_records:
        raw_hw = nfc(r["headword"].strip())
        is_naggge = raw_hw == "Naggge"
        hw = "Nagge" if is_naggge else raw_hw
        b = ensure_bucket(hw, r.get("partOfSpeech") or "noun", order_priority=0)
        if is_naggge:
            b["forms"].append(("Naggge", "recovered orthographic variant"))
        if r.get("headwordScriptVariant") and r["headwordScriptVariant"].get("text"):
            sv = clean_adlam_variant(r["headwordScriptVariant"]["text"])
            if sv:
                b["script_variant"] = sv
                b["forms"].append((sv, "Adlam script"))
        if r.get("genderOrClass") and not b["gender_or_class"]:
            b["gender_or_class"] = r["genderOrClass"]
        if r.get("ipa") and not b["primary_ipa"]:
            b["primary_ipa"] = r["ipa"]
            b["all_ipas"].append({"ipa": r["ipa"], "tags": [r.get("dialectLabel") or "Adamawa Fulfulde"]})
        if r.get("dialectLabel"):
            b["dialect"] = r["dialectLabel"]
        b["synonyms"].extend(r.get("synonyms") or [])
        b["antonyms"].extend(r.get("antonyms") or [])

        exs = [
            {
                "sourceText": nfc(ex["sourceText"]),
                "targetText": ex.get("targetText", ""),
                "culturalContext": ex.get("culturalContext"),
                "attribution": r.get("source") or "Lexica Assignment 016 Recovery Corpus",
            }
            for ex in (r.get("examples") or [])
            if ex.get("sourceText")
        ]

        rec_id = r["id"]
        needs_review = rec_id in {"ff-rec-004", "ff-rec-005"}
        verif = "conflict_flagged" if needs_review else "human_verified"
        if rec_id == "ff-rec-005":
            b["forced_conflict_note"] = (
                "Assignment 017 audit flagged Yoruba loanword 'Ohun' in definitionFf ('Ohun baɗɗum ngol...'); "
                "preserved separately as needs_review (AWAITING_EXTERNAL_REVIEW)."
            )
        elif rec_id == "ff-rec-004":
            b["forced_conflict_note"] = (
                "Assignment 017 audit flagged Pulaar greeting 'A jaaraama' for regional usage & naturalness verification "
                "(AWAITING_EXTERNAL_REVIEW)."
            )

        def_ff = nfc((r.get("definitionFf") or "").strip()) or None
        def_en = (r.get("definitionEn") or "").strip() or None
        dtype = "bilingual_explanation" if (def_ff and def_en) else ("fulfulde_monolingual" if def_ff else "english_gloss")
        b["senses"].append({
            "source_id": 1,
            "def_ff": def_ff,
            "def_en": def_en,
            "def_fr": None,
            "dtype": dtype,
            "verif": verif,
            "register": "Pulaaku / Curated Recovery" if not needs_review else "Needs native speaker review",
            "domain": r.get("variety"),
            "region": r.get("dialectLabel"),
            "examples": exs,
            "synonyms": list(r.get("synonyms") or []),
            "antonyms": list(r.get("antonyms") or []),
        })

    for e in starter_records:
        hw = nfc(e["headword"].strip())
        raw_pos = re.sub(r"\s*\([^)]*\)", "", (e.get("partOfSpeech") or "noun").strip().lower()) or "noun"
        b = ensure_bucket(hw, raw_pos, order_priority=0)
        if e.get("ipa") and not b["primary_ipa"]:
            b["primary_ipa"] = e["ipa"]
            b["all_ipas"].append({"ipa": e["ipa"], "tags": [e.get("dialect") or "Pan-Fulfulde"]})
        if e.get("dialect") and b["dialect"] == "Pan-Fulfulde":
            b["dialect"] = e["dialect"]
        if e.get("etymology") and not b["etymology"]:
            b["etymology"] = e["etymology"]
        if e.get("headwordScriptVariant") and e["headwordScriptVariant"].get("text") and not b["script_variant"]:
            sv = clean_adlam_variant(e["headwordScriptVariant"]["text"])
            if sv:
                b["script_variant"] = sv
                b["forms"].append((sv, "Adlam script"))
        for mf in e.get("morphologicalForms") or []:
            if mf.get("form"):
                b["forms"].append((nfc(mf["form"]), mf.get("label") or "inflection"))
        b["synonyms"].extend(e.get("synonyms") or [])
        b["antonyms"].extend(e.get("antonyms") or [])
        exs = [
            {
                "sourceText": nfc(ex.get("sourceText", "")),
                "targetText": ex.get("targetText", ""),
                "attribution": "Lexica Curated Fulfulde Corpus",
            }
            for ex in (e.get("examples") or [])
            if ex.get("sourceText") and "standard usage." not in ex.get("sourceText", "")
        ]
        def_ff = nfc((e.get("definition") or "").strip()) or None
        def_en = (e.get("definitionEn") or "").strip() or None
        if def_ff and looks_like_english_only(def_ff):
            if not def_en:
                def_en = def_ff
            def_ff = None
        if not def_ff and not def_en:
            continue
        dtype = "bilingual_explanation" if (def_ff and def_en) else ("fulfulde_monolingual" if def_ff else "english_gloss")
        # Avoid duplicate identical sense if recovery corpus already added it
        already = any(
            (s["def_ff"] or "") == (def_ff or "") and (s["def_en"] or "") == (def_en or "")
            for s in b["senses"]
        )
        if not already:
            b["senses"].append({
                "source_id": 1,
                "def_ff": def_ff,
                "def_en": def_en,
                "def_fr": None,
                "dtype": dtype,
                "verif": "human_verified",
                "register": e.get("register"),
                "domain": None,
                "region": e.get("dialect"),
                "examples": exs,
                "synonyms": list(e.get("synonyms") or []),
                "antonyms": list(e.get("antonyms") or []),
            })

    # 2. Kaikki EN-Wiktionary Fula (CC BY-SA 4.0 & GFDL)
    kaikki_en_path = sources_dir / "kaikki" / "kaikki_fula_en.jsonl"
    kaikki_en_used = 0
    with open(kaikki_en_path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            r = json.loads(line)
            hw = nfc((r.get("word") or "").strip())
            if not hw or is_placeholder_or_empty(hw):
                continue
            pos = (r.get("pos") or "noun").strip().lower()
            row_tags = set(r.get("tags") or [])
            sense_tags = set()
            ipas = []
            for snd in r.get("sounds") or []:
                if snd.get("ipa"):
                    ipas.append({"ipa": snd["ipa"], "tags": snd.get("tags") or ([snd["note"]] if snd.get("note") else [])})

            forms = []
            adlam_variants = [hw] if ADLAM_RE.search(hw) else []
            for frm in r.get("forms") or []:
                fv = nfc((frm.get("form") or "").strip())
                if not fv or fv == hw:
                    continue
                if ADLAM_RE.search(fv):
                    adlam_variants.append(fv)
                ftags = [t for t in (frm.get("tags") or []) if t != "table-tags"]
                forms.append((fv, ", ".join(ftags[:3]) if ftags else "inflection"))

            glosses = []
            synonyms = []
            antonyms = []
            examples = []
            for s in r.get("senses") or []:
                sense_tags.update(s.get("tags") or [])
                gs = s.get("glosses") or s.get("raw_glosses") or []
                if gs:
                    gtxt = WHITESPACE_RE.sub(" ", "; ".join(gs)).strip()
                    if not is_placeholder_or_empty(gtxt):
                        glosses.append(gtxt)
                for syn in s.get("synonyms") or []:
                    if isinstance(syn, dict) and syn.get("word"):
                        synonyms.append(nfc(syn["word"]))
                for ant in s.get("antonyms") or []:
                    if isinstance(ant, dict) and ant.get("word"):
                        antonyms.append(nfc(ant["word"]))
                for ex in s.get("examples") or []:
                    if isinstance(ex, dict) and ex.get("text") and len(ex["text"]) <= 240:
                        examples.append({
                            "sourceText": nfc(ex["text"].strip()),
                            "targetText": (ex.get("english") or ex.get("translation") or "").strip(),
                            "attribution": ex.get("ref") or "Kaikki EN-Wiktionary Fula (CC BY-SA 4.0)",
                        })
            if not glosses:
                continue
            kaikki_en_used += 1
            b = ensure_bucket(hw, pos, order_priority=1)
            all_tags = row_tags | sense_tags
            varieties = []
            if "Pular" in all_tags:
                varieties.append("Pular (Futa Jallon)")
            if "Pulaar" in all_tags:
                varieties.append("Pulaar (Futa Tooro)")
            if "Adamawa" in all_tags:
                varieties.append("Adamawa Fulfulde")
            if varieties and b["dialect"] == "Pan-Fulfulde":
                b["dialect"] = ", ".join(varieties)
            if ipas and not b["primary_ipa"]:
                b["primary_ipa"] = ipas[0]["ipa"]
            b["all_ipas"].extend(ipas)
            if adlam_variants and not b["script_variant"]:
                b["script_variant"] = adlam_variants[0]
            b["forms"].extend(forms)
            b["synonyms"].extend(synonyms)
            b["antonyms"].extend(antonyms)
            if r.get("etymology_text") and not b["etymology"]:
                b["etymology"] = r["etymology_text"]
            for idx_g, g in enumerate(list(dict.fromkeys(glosses))[:5]):
                b["senses"].append({
                    "source_id": 2,
                    "def_ff": None,
                    "def_en": g,
                    "def_fr": None,
                    "dtype": "english_gloss",
                    "verif": "community_reviewed",
                    "register": None,
                    "domain": None,
                    "region": ", ".join(varieties) if varieties else None,
                    "examples": examples[:4] if idx_g == 0 else [],
                    "synonyms": list(dict.fromkeys(synonyms))[:8] if idx_g == 0 else [],
                    "antonyms": list(dict.fromkeys(antonyms))[:6] if idx_g == 0 else [],
                })

    # 3. Kaikki FR-Wiktionary Peul (CC BY-SA 4.0 & GFDL)
    kaikki_fr_path = sources_dir / "kaikki" / "kaikki_peul_fr.jsonl"
    kaikki_fr_used = 0
    if kaikki_fr_path.exists():
        with open(kaikki_fr_path, "r", encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                r = json.loads(line)
                hw = nfc((r.get("word") or "").strip())
                if not hw or is_placeholder_or_empty(hw):
                    continue
                pos = (r.get("pos") or "noun").strip().lower()
                ipas = []
                for snd in r.get("sounds") or []:
                    if snd.get("ipa"):
                        ipas.append({"ipa": snd["ipa"], "tags": ["fr.wiktionary"] + (snd.get("tags") or [])})
                forms = []
                for frm in r.get("forms") or []:
                    fv = nfc((frm.get("form") or "").strip())
                    if fv and fv != hw:
                        ftags = [t for t in (frm.get("tags") or []) if t != "table-tags"]
                        forms.append((fv, ", ".join(ftags[:3]) if ftags else "variant"))
                fr_glosses = []
                examples = []
                for s in r.get("senses") or []:
                    gs = s.get("glosses") or s.get("raw_glosses") or []
                    if gs:
                        gtxt = WHITESPACE_RE.sub(" ", "; ".join(gs)).strip()
                        if not is_placeholder_or_empty(gtxt):
                            fr_glosses.append(gtxt)
                    for ex in s.get("examples") or []:
                        if isinstance(ex, dict) and ex.get("text") and len(ex["text"]) <= 240:
                            examples.append({
                                "sourceText": nfc(ex["text"].strip()),
                                "targetText": (ex.get("translation") or "").strip(),
                                "attribution": "Kaikki FR-Wiktionary Peul (CC BY-SA 4.0)",
                            })
                if not fr_glosses:
                    continue
                kaikki_fr_used += 1
                b = ensure_bucket(hw, pos, order_priority=1)
                if ipas and not b["primary_ipa"]:
                    b["primary_ipa"] = ipas[0]["ipa"]
                b["all_ipas"].extend(ipas)
                b["forms"].extend(forms)
                for idx_g, g in enumerate(list(dict.fromkeys(fr_glosses))[:4]):
                    b["senses"].append({
                        "source_id": 3,
                        "def_ff": None,
                        "def_en": None,
                        "def_fr": g,
                        "dtype": "french_gloss",
                        "verif": "community_reviewed",
                        "register": None,
                        "domain": None,
                        "region": "Pan-Fulfulde (fr.wiktionary)",
                        "examples": examples[:3] if idx_g == 0 else [],
                        "synonyms": [],
                        "antonyms": [],
                    })

    # 4. Wikidata Lexemes Fula Q33454 & Fulfulde Q35022 (CC0 1.0)
    wd_jsonl_path = sources_dir / "wikidata" / "wikidata_ff_lexemes.jsonl"
    wd_qids_path = sources_dir / "wikidata" / "wd_qids_resolved.json"
    qids_map = json.loads(wd_qids_path.read_text(encoding="utf-8")) if wd_qids_path.exists() else {}
    allowed_wd_langs = {"Q33454", "Q35022", "Q35723", "Q36186", "Q36459", "Q3515316"}
    wd_lang_dialect_map = {
        "Q33454": "Pan-Fulfulde",
        "Q35022": "Nigerian Fulfulde",
        "Q35723": "Pulaar (Futa Tooro)",
        "Q36186": "Pular (Futa Jallon)",
        "Q36459": "Borgu Fulfulde",
        "Q3515316": "Maasina Fulfulde",
    }

    wd_used = 0
    wd_rejected_no_gloss = 0
    wd_rejected_reversed = 0
    wd_artifacts_fixed = 0

    with open(wd_jsonl_path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            item = json.loads(line)
            wlang = item.get("language")
            if wlang not in allowed_wd_langs:
                continue

            lemmas = item.get("lemmas") or {}
            raw_lemma = ""
            adlam_lemma = None
            for lk in ("ff", "fuc", "fuv", "ff-latn"):
                if lk in lemmas and lemmas[lk].get("value"):
                    raw_lemma = nfc(lemmas[lk]["value"].strip())
                    break
            if not raw_lemma and lemmas:
                first_l = next(iter(lemmas.values()))
                raw_lemma = nfc((first_l.get("value") or "").strip())
            if "ff-adlm" in lemmas and lemmas["ff-adlm"].get("value"):
                adlam_lemma = nfc(lemmas["ff-adlm"]["value"].strip())

            if not raw_lemma or is_placeholder_or_empty(raw_lemma):
                wd_rejected_reversed += 1
                continue

            lc_qid = item.get("lexicalCategory") or ""
            pos_raw = qids_map.get(lc_qid, {}).get("labels", {}).get("en") or "noun"
            pos = pos_normalize_map.get(pos_raw.lower(), pos_raw.lower())

            p5185_qids = extract_claim_qids(item.get("claims"), ("P5185",))
            noun_classes = [
                qids_map.get(q, {}).get("labels", {}).get("en", "")
                for q in p5185_qids
            ]
            noun_class_str = ", ".join([x for x in noun_classes if x]) or None

            forms_list: list[tuple[str, str]] = []
            for frm in item.get("forms") or []:
                reps = frm.get("representations") or {}
                rep_val = ""
                for lk in ("ff", "fuc", "fuv"):
                    if lk in reps and reps[lk].get("value"):
                        rep_val = nfc(reps[lk]["value"].strip())
                        break
                if not rep_val and reps:
                    rep_val = nfc((next(iter(reps.values())).get("value") or "").strip())
                if "ff-adlm" in reps and reps["ff-adlm"].get("value") and not adlam_lemma:
                    adlam_lemma = nfc(reps["ff-adlm"]["value"].strip())
                if not rep_val or rep_val == raw_lemma:
                    continue
                gfeats = [
                    qids_map.get(gq, {}).get("labels", {}).get("en", "")
                    for gq in (frm.get("grammaticalFeatures") or [])
                ]
                lbl = ", ".join([x for x in gfeats if x]) or "inflected form"
                forms_list.append((rep_val, lbl))

            ff_glosses: list[str] = []
            en_glosses: list[str] = []
            fr_glosses: list[str] = []
            for s in item.get("senses") or []:
                gl = s.get("glosses") or {}
                if "ff" in gl and gl["ff"].get("value"):
                    gv = nfc(gl["ff"]["value"].strip())
                    if not is_placeholder_or_empty(gv):
                        ff_glosses.append(gv)
                if "en" in gl and gl["en"].get("value"):
                    gv = nfc(gl["en"]["value"].strip())
                    if not is_placeholder_or_empty(gv):
                        en_glosses.append(gv)
                if "fr" in gl and gl["fr"].get("value"):
                    gv = nfc(gl["fr"]["value"].strip())
                    if not is_placeholder_or_empty(gv):
                        fr_glosses.append(gv)
                # P5137 concept links as fallback or enrichment
                for cq in extract_claim_qids(s.get("claims"), ("P5137",)):
                    ent = qids_map.get(cq, {})
                    lbl_en = ent.get("labels", {}).get("en")
                    desc_en = ent.get("descriptions", {}).get("en")
                    if lbl_en and not en_glosses:
                        en_glosses.append(f"{lbl_en} ({desc_en})" if desc_en else lbl_en)
                    lbl_fr = ent.get("labels", {}).get("fr")
                    if lbl_fr and not fr_glosses:
                        fr_glosses.append(lbl_fr)

            if not ff_glosses and not en_glosses and not fr_glosses:
                wd_rejected_no_gloss += 1
                continue

            # Guard against reversed English-lemma imports on Wikidata
            if ff_glosses and not en_glosses and not fr_glosses and (
                looks_like_english_only(raw_lemma) or raw_lemma.lower() in {"be", "visitor", "do", "go"}
            ):
                wd_rejected_reversed += 1
                continue

            has_artifact = bool(NON_STD_D_RE.search(raw_lemma))
            hw = canonicalize_bamako_nerdc(raw_lemma) if has_artifact else raw_lemma
            if has_artifact:
                wd_artifacts_fixed += 1
                if raw_lemma != hw:
                    forms_list.append((raw_lemma, "original Wikidata ď/đ variant"))

            verified_ff = [g for g in ff_glosses if not looks_like_english_only(g)]
            fallback_en = [g for g in ff_glosses if looks_like_english_only(g)]
            all_en = list(dict.fromkeys(en_glosses + fallback_en))
            all_fr = list(dict.fromkeys(fr_glosses))
            if not verified_ff and not all_en and not all_fr:
                wd_rejected_no_gloss += 1
                continue

            wd_used += 1
            b = ensure_bucket(hw, pos, order_priority=1)
            if b["dialect"] == "Pan-Fulfulde" and wd_lang_dialect_map.get(wlang, "Pan-Fulfulde") != "Pan-Fulfulde":
                b["dialect"] = wd_lang_dialect_map[wlang]
            if adlam_lemma and not b["script_variant"]:
                b["script_variant"] = adlam_lemma
                forms_list.append((adlam_lemma, "Adlam script"))
            if noun_class_str and not b["gender_or_class"]:
                b["gender_or_class"] = noun_class_str
            b["forms"].extend(forms_list)
            if has_artifact:
                b["had_orthography_artifact"] = True

            if verified_ff:
                for idx_f, fg in enumerate(list(dict.fromkeys(verified_ff))[:3]):
                    en_join = "; ".join(all_en[:4]) if (idx_f == 0 and all_en) else None
                    fr_join = "; ".join(all_fr[:3]) if (idx_f == 0 and all_fr) else None
                    b["senses"].append({
                        "source_id": 4,
                        "def_ff": fg,
                        "def_en": en_join,
                        "def_fr": fr_join,
                        "dtype": "bilingual_explanation" if en_join else "fulfulde_monolingual",
                        "verif": "community_reviewed",
                        "register": None,
                        "domain": None,
                        "region": wd_lang_dialect_map.get(wlang),
                        "examples": [],
                        "synonyms": [],
                        "antonyms": [],
                    })
            elif all_en:
                b["senses"].append({
                    "source_id": 4,
                    "def_ff": None,
                    "def_en": "; ".join(all_en[:4]),
                    "def_fr": "; ".join(all_fr[:3]) if all_fr else None,
                    "dtype": "english_gloss",
                    "verif": "community_reviewed",
                    "register": None,
                    "domain": None,
                    "region": wd_lang_dialect_map.get(wlang),
                    "examples": [],
                    "synonyms": [],
                    "antonyms": [],
                })
            elif all_fr:
                b["senses"].append({
                    "source_id": 4,
                    "def_ff": None,
                    "def_en": None,
                    "def_fr": "; ".join(all_fr[:4]),
                    "dtype": "french_gloss",
                    "verif": "community_reviewed",
                    "register": None,
                    "domain": None,
                    "region": wd_lang_dialect_map.get(wlang),
                    "examples": [],
                    "synonyms": [],
                    "antonyms": [],
                })

    # 5. Unicode CLDR Fulfulde Latin & Adlam (Unicode-3.0)
    cldr_records = load_cldr_entries(sources_dir / "cldr")
    for cr in cldr_records:
        b = ensure_bucket(cr["headword"], cr["pos"], order_priority=1)
        if cr["adlam"] and not b["script_variant"]:
            b["script_variant"] = cr["adlam"]
            b["forms"].append((cr["adlam"], "Adlam script (CLDR)"))
        b["senses"].append({
            "source_id": 5,
            "def_ff": None,
            "def_en": cr["en_gloss"],
            "def_fr": None,
            "dtype": "english_gloss",
            "verif": "community_reviewed",
            "register": "Standard terminology (CLDR)",
            "domain": cr["domain"],
            "region": "Pan-Fulfulde (Latin & Adlam)",
            "examples": [],
            "synonyms": [],
            "antonyms": [],
        })

    # 6. Polyglotta Africana (Koelle 1854 Historical Comparative Records, CC BY 4.0)
    poly_records = load_polyglotta_entries(sources_dir / "polyglotta")
    for pr in poly_records:
        b = ensure_bucket(pr["headword"], pr["pos"], order_priority=2)
        if b["dialect"] == "Pan-Fulfulde":
            b["dialect"] = pr["dialect"]
        b["senses"].append({
            "source_id": 6,
            "def_ff": None,
            "def_en": f"{pr['en_gloss']} (Koelle 1854 comparative vocabulary)",
            "def_fr": None,
            "dtype": "english_gloss",
            "verif": "unverified_import",
            "register": "Historical (1854)",
            "domain": "Comparative lexicon",
            "region": pr["dialect"],
            "examples": [],
            "synonyms": [],
            "antonyms": [],
        })

    # 7. Tatoeba bilingual sentence index (fuv + fuc)
    tatoeba_by_token, tatoeba_total = load_tatoeba_examples(sources_dir / "tatoeba" / "tatoeba_ff_all.json")

    final_records = [b for b in all_buckets.values() if b["senses"]]
    final_records.sort(key=lambda r: (r["order_priority"], normalize_fulfulde_flexible(r["headword"]), r["headword"].lower(), r["pos"]))
    print(
        f"Merged Schema v4 Fulfulde entries: {len(final_records)} "
        f"(Kaikki EN={kaikki_en_used}, Kaikki FR={kaikki_fr_used}, Wikidata={wd_used}, "
        f"CLDR={len(cldr_records)}, Polyglotta={len(poly_records)}, Tatoeba={tatoeba_total})"
    )

    # Create Core + Extended SQLite databases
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
            primary_ipa TEXT,
            audio_file TEXT,
            dialect TEXT,
            register_label TEXT,
            definition_ff TEXT,
            definition_en TEXT,
            definition_fr TEXT,
            primary_definition TEXT NOT NULL,
            definition_type TEXT NOT NULL CHECK(definition_type IN ('fulfulde_monolingual','bilingual_explanation','english_gloss','french_gloss','machine_generated','unavailable')),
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
            definition_ff,
            definition_en,
            definition_fr,
            primary_definition,
            content='',
            detail=none,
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
            definition_ff TEXT,
            definition_en TEXT,
            definition_fr TEXT,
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
            related_words TEXT,
            derived_words TEXT,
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

    def_type_counts = Counter()
    source_counts = Counter()
    verif_counts = Counter()
    distinct_hw = set()
    distinct_norm = set()
    with_examples_count = 0
    with_ipa_count = 0
    with_adlam_count = 0
    wf_id = 1
    sense_id = 1
    conflict_review_id = 1

    for idx, b in enumerate(final_records, start=1):
        hw = b["headword"]
        hw_l = normalize_fulfulde_exact(hw)
        hw_norm = normalize_fulfulde_flexible(hw_l)
        distinct_hw.add(hw_l)
        distinct_norm.add(hw_norm)
        hw_norm_opt = None if hw_norm == hw_l else hw_norm

        sv = b["script_variant"]
        sv_norm = normalize_fulfulde_exact(sv) if sv else None
        pos_id = get_pos_id(b["pos"])

        # Order senses: internal human_verified/flagged curated first -> bilingual/ff -> EN -> FR -> historical
        def sense_priority(s: dict[str, Any]) -> tuple[int, int]:
            v_rank = 0 if s["verif"] in ("human_verified", "conflict_flagged") else (1 if s["def_ff"] else (2 if s["def_en"] else (3 if s["def_fr"] else 4)))
            return (v_rank, s["source_id"])

        ordered_senses = sorted(b["senses"], key=sense_priority)
        top = ordered_senses[0]
        best_src = top["source_id"]
        best_ff = top["def_ff"]
        best_en = top["def_en"]
        best_fr = top["def_fr"]
        best_verif = top["verif"]

        if not best_ff:
            ff_cands = [s["def_ff"] for s in ordered_senses if s["def_ff"]]
            if ff_cands:
                best_ff = ff_cands[0]
        if not best_en:
            en_cands = [s["def_en"] for s in ordered_senses if s["def_en"]]
            if en_cands:
                best_en = en_cands[0]
        if not best_fr:
            fr_cands = [s["def_fr"] for s in ordered_senses if s["def_fr"]]
            if fr_cands:
                best_fr = fr_cands[0]

        if best_ff and best_en:
            best_dtype = "bilingual_explanation"
        elif best_ff:
            best_dtype = "fulfulde_monolingual"
        elif best_en:
            best_dtype = "english_gloss"
        else:
            best_dtype = "french_gloss"

        src_ids = {s["source_id"] for s in ordered_senses}
        ff_unique = {normalize_fulfulde_flexible(s["def_ff"]) for s in ordered_senses if s["def_ff"]}
        en_unique = {normalize_fulfulde_flexible(s["def_en"]) for s in ordered_senses if s["def_en"]}
        has_conflict = 1 if (
            b["forced_conflict_note"]
            or b["had_orthography_artifact"]
            or (len(src_ids) > 1 and (len(ff_unique) > 1 or len(en_unique) > 1))
        ) else 0

        if has_conflict and best_verif == "community_reviewed":
            best_verif = "conflict_flagged"

        primary_def_display = best_ff or best_en or best_fr or ""
        if b["primary_ipa"]:
            with_ipa_count += 1
        if sv:
            with_adlam_count += 1

        def_type_counts[best_dtype] += 1
        source_counts[best_src] += 1
        verif_counts[best_verif] += 1

        c_conn.execute(
            "INSERT INTO entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
            (
                idx,
                hw,
                hw_l,
                hw_norm_opt,
                sv,
                sv_norm,
                pos_id,
                b["gender_or_class"],
                b["primary_ipa"],
                None,
                b["dialect"],
                b["register"] or top.get("register"),
                best_ff,
                best_en,
                best_fr,
                primary_def_display,
                best_dtype,
                best_verif,
                has_conflict,
                best_src,
            ),
        )
        c_conn.execute(
            "INSERT INTO entries_fts(rowid, headword, definition_ff, definition_en, definition_fr, primary_definition) VALUES (?, ?, ?, ?, ?, ?);",
            (idx, hw, best_ff or "", best_en or "", best_fr or "", primary_def_display),
        )

        # Deduplicate word forms cleanly
        seen_forms: set[str] = set()
        for frm_item in b["forms"]:
            frm_str, frm_lbl = frm_item if isinstance(frm_item, tuple) else (str(frm_item), "variant")
            fl = normalize_fulfulde_exact(frm_str)
            if not fl or fl in seen_forms:
                continue
            seen_forms.add(fl)
            fn = normalize_fulfulde_flexible(fl)
            c_conn.execute(
                "INSERT INTO word_forms VALUES (?, ?, ?, ?, ?);",
                (wf_id, idx, frm_str, None if fn == fl else fn, frm_lbl),
            )
            wf_id += 1

        hw_compact = normalize_fulfulde_compact(hw)
        tat_exs = tatoeba_by_token.get(hw_compact, []) if b["order_priority"] <= 1 else []
        entry_had_ex = False
        for s_num, s_obj in enumerate(ordered_senses, start=1):
            merged_ex = list(s_obj["examples"])
            if s_num == 1 and tat_exs:
                existing_txts = {ex.get("sourceText") for ex in merged_ex}
                for tex in tat_exs:
                    if tex["sourceText"] not in existing_txts:
                        merged_ex.append(tex)
            if merged_ex:
                entry_had_ex = True
            syn_list = list(dict.fromkeys(s_obj["synonyms"] if s_num > 1 else (s_obj["synonyms"] + b["synonyms"])))[:8]
            ant_list = list(dict.fromkeys(s_obj["antonyms"] if s_num > 1 else (s_obj["antonyms"] + b["antonyms"])))[:6]
            e_conn.execute(
                "INSERT INTO senses_ext VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
                (
                    sense_id,
                    idx,
                    s_num,
                    b["pos"],
                    s_obj["def_ff"],
                    s_obj["def_en"],
                    s_obj["def_fr"],
                    s_obj["dtype"],
                    s_obj["source_id"],
                    s_obj["verif"],
                    s_obj.get("register"),
                    s_obj.get("domain"),
                    s_obj.get("region"),
                    json.dumps(merged_ex, ensure_ascii=False),
                    json.dumps(syn_list, ensure_ascii=False),
                    json.dumps(ant_list, ensure_ascii=False),
                ),
            )
            sense_id += 1

        if entry_had_ex:
            with_examples_count += 1

        seen_ipa = set()
        dedup_ipas = []
        for item in b["all_ipas"]:
            ki = (item["ipa"], tuple(item.get("tags") or []))
            if ki not in seen_ipa:
                seen_ipa.add(ki)
                dedup_ipas.append(item)

        if dedup_ipas or b["etymology"] or has_conflict or b["gender_or_class"]:
            note = b["forced_conflict_note"] or (
                "Non-standard Czech ď/đ artifact normalized to Bamako/NERDC ɗ; original form preserved in word_forms."
                if b["had_orthography_artifact"]
                else ("Cross-source explanations preserved separately for native Fulfulde review." if has_conflict else None)
            )
            e_conn.execute(
                "INSERT INTO entry_extensions VALUES (?, ?, ?, ?, ?, ?, ?, ?);",
                (
                    idx,
                    json.dumps(dedup_ipas, ensure_ascii=False),
                    b["etymology"],
                    None,
                    note,
                    json.dumps(list(dict.fromkeys(b["related_words"]))[:8], ensure_ascii=False),
                    json.dumps(list(dict.fromkeys(b["derived_words"]))[:8], ensure_ascii=False),
                    b["gender_or_class"],
                ),
            )

        if has_conflict:
            conflict_versions = []
            for s_obj in ordered_senses:
                sm = source_lookup.get(s_obj["source_id"], {"code": "unknown", "name": "Unknown", "license": ""})
                conflict_versions.append({
                    "sourceCode": sm["code"],
                    "sourceName": sm["name"],
                    "license": sm["license"],
                    "definitionFf": s_obj["def_ff"],
                    "definitionEn": s_obj["def_en"],
                    "definitionFr": s_obj["def_fr"],
                    "definitionType": s_obj["dtype"],
                    "verificationStatus": s_obj["verif"],
                })
            nature = b["forced_conflict_note"] or (
                "Orthographic ď/đ artifact normalized to Bamako/NERDC ɗ; cross-source review recommended."
                if b["had_orthography_artifact"]
                else "Cross-source definitions supplied across independent open sources."
            )
            e_conn.execute(
                "INSERT INTO conflict_reviews VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);",
                (
                    conflict_review_id,
                    idx,
                    hw,
                    b["pos"],
                    json.dumps(conflict_versions, ensure_ascii=False),
                    nature,
                    "pending",
                    "conflict_flagged",
                    b["forced_conflict_note"],
                ),
            )
            conflict_review_id += 1

    c_conn.execute("CREATE INDEX idx_entries_headword_lower ON entries(headword_lower);")
    c_conn.execute("CREATE INDEX idx_entries_headword_norm ON entries(headword_norm) WHERE headword_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_entries_script_variant ON entries(script_variant_norm) WHERE script_variant_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_entries_def_type ON entries(definition_type);")
    c_conn.execute("CREATE INDEX idx_word_forms_form ON word_forms(form);")
    c_conn.execute("CREATE INDEX idx_word_forms_form_norm ON word_forms(form_norm) WHERE form_norm IS NOT NULL;")
    c_conn.execute("CREATE INDEX idx_word_forms_entry_id ON word_forms(entry_id);")
    e_conn.execute("CREATE INDEX idx_senses_ext_entry_id ON senses_ext(entry_id);")
    e_conn.execute("CREATE INDEX idx_conflict_reviews_entry_id ON conflict_reviews(entry_id);")

    sql_entries = int(c_conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0])
    sql_distinct_hw = int(c_conn.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries;").fetchone()[0])
    sql_word_forms = int(c_conn.execute("SELECT COUNT(*) FROM word_forms;").fetchone()[0])
    sql_total_senses = int(e_conn.execute("SELECT COUNT(*) FROM senses_ext;").fetchone()[0])
    sql_conflicts = int(e_conn.execute("SELECT COUNT(*) FROM conflict_reviews;").fetchone()[0])

    meta_common = [
        ("schema_version", "4"),
        ("dataset_version", DATASET_VERSION),
        ("primary_orthography", "UNESCO Bamako (1966) / NERDC Nigerian Fulfulde Latin + Adlam"),
        ("accepted_entries", str(sql_entries)),
        ("distinct_headwords", str(sql_distinct_hw)),
        ("distinct_normalized_lemmas", str(len(distinct_norm))),
        ("core_primary_senses", str(sql_entries)),
        ("total_senses", str(sql_total_senses)),
        ("total_word_forms", str(sql_word_forms)),
        ("fulfulde_monolingual_count", str(def_type_counts["fulfulde_monolingual"])),
        ("bilingual_count", str(def_type_counts["bilingual_explanation"])),
        ("english_gloss_count", str(def_type_counts["english_gloss"])),
        ("french_gloss_count", str(def_type_counts["french_gloss"])),
        ("machine_translated_count", "0"),
        ("conflict_count", str(sql_conflicts)),
        ("external_human_review_status", "AWAITING_EXTERNAL_REVIEW"),
    ]
    for k, v in [("pack_id", PACK_ID_CORE), ("pack_layer", "core"), ("pack_version", PACK_VERSION_CORE)] + meta_common:
        c_conn.execute("INSERT INTO metadata VALUES (?, ?);", (k, v))
    for k, v in [("pack_id", PACK_ID_EXT), ("pack_layer", "extended"), ("pack_version", PACK_VERSION_EXT)] + meta_common:
        e_conn.execute("INSERT INTO metadata VALUES (?, ?);", (k, v))

    c_conn.commit()
    e_conn.commit()

    qc_core = c_conn.execute("PRAGMA quick_check;").fetchone()[0]
    qc_ext = e_conn.execute("PRAGMA quick_check;").fetchone()[0]
    c_conn.close()
    e_conn.close()

    gzip_file(core_db, core_gz)
    gzip_file(ext_db, ext_gz)

    manifest = {
        "packId": PACK_ID_CORE,
        "targetLanguage": "ff",
        "format": "sqlite-gzip",
        "packLayer": "core",
        "schemaVersion": 4,
        "packVersion": PACK_VERSION_CORE,
        "datasetVersion": DATASET_VERSION,
        "releaseTag": RELEASE_TAG,
        "downloadUrl": f"{RELEASE_BASE_URL}/{core_gz.name}",
        "compressedSizeBytes": core_gz.stat().st_size,
        "compressedSha256": sha256_file(core_gz),
        "uncompressedSizeBytes": core_db.stat().st_size,
        "uncompressedSha256": sha256_file(core_db),
        "acceptedEntries": sql_entries,
        "distinctHeadwords": sql_distinct_hw,
        "distinctNormalizedLemmas": len(distinct_norm),
        "totalSenses": sql_total_senses,
        "corePrimarySenses": sql_entries,
        "totalWordForms": sql_word_forms,
        "fulfuldeMonolingualCount": def_type_counts["fulfulde_monolingual"],
        "bilingualExplanationCount": def_type_counts["bilingual_explanation"],
        "englishGlossOnlyCount": def_type_counts["english_gloss"],
        "frenchGlossOnlyCount": def_type_counts["french_gloss"],
        "machineTranslatedCount": 0,
        "conflictCount": sql_conflicts,
        "entriesWithExamples": with_examples_count,
        "entriesWithIpa": with_ipa_count,
        "entriesWithAdlamVariant": with_adlam_count,
        "wikidataDCaronNormalized": wd_artifacts_fixed,
        "externalHumanReviewStatus": "AWAITING_EXTERNAL_REVIEW",
        "sqliteQuickCheckCore": qc_core,
        "sqliteQuickCheckExtended": qc_ext,
        "extendedCompanion": {
            "packId": PACK_ID_EXT,
            "packLayer": "extended",
            "schemaVersion": 4,
            "packVersion": PACK_VERSION_EXT,
            "optional": True,
            "autoDownload": False,
            "compressedSizeBytes": ext_gz.stat().st_size,
            "compressedSha256": sha256_file(ext_gz),
            "uncompressedSizeBytes": ext_db.stat().st_size,
            "uncompressedSha256": sha256_file(ext_db),
            "downloadUrl": f"{RELEASE_BASE_URL}/{ext_gz.name}",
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
        "verificationCounts": dict(verif_counts),
        "buildElapsedSeconds": round(time.perf_counter() - t_start, 2),
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(manifest, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
