#!/usr/bin/env python3
"""
LEXICA — Assignment 035: Chinese (Mandarin, zh) Schema v4 Core + Extended SQLite Builder

Sources (all verified open-licensed, zero fabricated entries, zero machine translation):
  1. CC-CEDICT (MDBG / Paul Andrew Denisowski, CC BY-SA 4.0)
     - 125,000+ Traditional/Simplified pairs, numbered Pinyin -> tone-marked Pinyin,
       multiple English senses, measure words (CL:...), variants, idioms & compounds.
  2. English Wiktionary Chinese via Kaikki.org (Wikimedia Contributors / Tatu Ylönen, CC BY-SA 4.0 & GFDL)
     - POS tags, IPA pronunciations, Bopomofo/Zhuyin, etymologies, usage examples with
       English translations, synonyms, antonyms, derived words & compounds, dialect tags.
  3. Make Me a Hanzi dictionary.txt (Unihan + CJKlib, LGPL-3.0-or-later)
     - Character-level radical, IDS decomposition, etymology (pictographic/ideographic/
       pictophonetic + semantic/phonetic components), strictly segregated in `characters`
       and `character_info_json` (never conflating single characters with multi-char words).

Usage:
  python3 scripts/build_chinese_schema_v4.py --sources-dir /tmp/zh_sources_035 --out-dir .
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sqlite3
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

PACK_ID_CORE = "zh-lexica-schema-v4"
PACK_ID_EXT = "zh-lexica-schema-v4-extended"
PACK_VERSION_CORE = "0.9.0-zh-core"
PACK_VERSION_EXT = "0.9.0-zh-extended"
DATASET_VERSION = "2026.12-chinese-schema-v4-v0.9.0"
RELEASE_TAG = "prototype-zh-core-v0.9.0"
RELEASE_BASE_URL = f"https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/{RELEASE_TAG}"

SOURCES_METADATA = [
    (
        1,
        "cc-cedict",
        "CC-CEDICT (MDBG Chinese-English Dictionary)",
        "CC BY-SA 4.0",
        "Copyright MDBG & CC-CEDICT Contributors; based on CEDICT Copyright (C) 1997, 1998 Paul Andrew Denisowski. Traditional/Simplified headwords, Pinyin, measure words, variants & English senses.",
        "https://www.mdbg.net/chinese/dictionary?page=cc-cedict",
        "1.0 (2026-12-29)",
    ),
    (
        2,
        "kaikki-en-wikt-zh",
        "English Wiktionary Chinese via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract). Part of speech, Mandarin IPA, Bopomofo, etymologies, bilingual usage examples, synonyms, antonyms & compounds.",
        "https://kaikki.org/dictionary/Chinese/",
        "2026-12-29",
    ),
    (
        3,
        "makemeahanzi",
        "Make Me a Hanzi (Unihan + CJKlib Character Data)",
        "LGPL-3.0-or-later",
        "Derived from Unicode Unihan & CJKlib via Make Me a Hanzi (Shaunak Kishore). Character radicals, IDS decomposition & structural etymology hints.",
        "https://github.com/skishore/makemeahanzi",
        "master (dictionary.txt)",
    ),
]

# Pinyin tone-number -> tone-mark conversion table
TONE_MAP = {
    "a": ["a", "ā", "á", "ǎ", "à", "a"],
    "e": ["e", "ē", "é", "ě", "è", "e"],
    "i": ["i", "ī", "í", "ǐ", "ì", "i"],
    "o": ["o", "ō", "ó", "ǒ", "ò", "o"],
    "u": ["u", "ū", "ú", "ǔ", "ù", "u"],
    "ü": ["ü", "ǖ", "ǘ", "ǚ", "ǜ", "ü"],
    "A": ["A", "Ā", "Á", "Ǎ", "À", "A"],
    "E": ["E", "Ē", "É", "Ě", "È", "E"],
    "I": ["I", "Ī", "Í", "Ǐ", "Ì", "I"],
    "O": ["O", "Ō", "Ó", "Ǒ", "Ò", "O"],
    "U": ["U", "Ū", "Ú", "Ǔ", "Ù", "U"],
    "Ü": ["Ü", "Ǖ", "Ǘ", "Ǚ", "Ǜ", "Ü"],
}

CEDICT_LINE_RE = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/\s*$")
SYLLABLE_RE = re.compile(r"([a-zA-ZüÜ:]+)([1-5])")
CL_RE = re.compile(r"^CL:(.+)$")
VARIANT_RE = re.compile(r"^(?:old |Japanese |Korean |Taiwan |archaic )?variant of\s+([^\|\[/]+)", re.IGNORECASE)
CJK_CHAR_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U0002ebef]")


def numbered_syllable_to_marked(syl: str, tone: int) -> str:
    s = syl.replace("u:", "ü").replace("U:", "Ü").replace("v", "ü").replace("V", "Ü")
    if tone < 1 or tone > 4:
        return s
    low = s.lower()
    idx = -1
    if "a" in low:
        idx = low.index("a")
    elif "e" in low:
        idx = low.index("e")
    elif "ou" in low:
        idx = low.index("o")
    else:
        for i in range(len(low) - 1, -1, -1):
            if low[i] in "aeiouü":
                idx = i
                break
    if idx == -1:
        return s
    ch = s[idx]
    if ch in TONE_MAP:
        return s[:idx] + TONE_MAP[ch][tone] + s[idx + 1 :]
    return s


def pinyin_num_to_marked(pinyin_num: str) -> str:
    raw = pinyin_num.replace("u:", "ü").replace("U:", "Ü").strip()
    parts = raw.split()
    out: list[str] = []
    for p in parts:
        m = re.fullmatch(r"([a-zA-ZüÜ']+)([1-5])", p)
        if m:
            out.append(numbered_syllable_to_marked(m.group(1), int(m.group(2))))
        elif re.fullmatch(r"([a-zA-ZüÜ]+)([1-5])([a-zA-ZüÜ]+)([1-5])", p):
            out.append(SYLLABLE_RE.sub(lambda mm: numbered_syllable_to_marked(mm.group(1), int(mm.group(2))), p))
        else:
            out.append(p)
    return " ".join(out)


def strip_pinyin_tones(text: str) -> str:
    s = text.replace("u:", "v").replace("U:", "v").replace("ü", "v").replace("Ü", "v")
    decomposed = unicodedata.normalize("NFD", s.lower())
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    stripped = re.sub(r"[1-5]", "", stripped)
    stripped = re.sub(r"[^a-z0-9\s']", " ", stripped)
    stripped = re.sub(r"\s+", " ", stripped).strip()
    return stripped


def normalize_pinyin_ascii_u(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower())
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    stripped = re.sub(r"[1-5]", "", stripped)
    stripped = stripped.replace("u:", "u").replace("ü", "u")
    stripped = re.sub(r"[^a-z0-9\s']", " ", stripped)
    return re.sub(r"\s+", " ", stripped).strip()


def classify_entry_kind(simplified: str, glosses: list[str]) -> str:
    cjk_chars = CJK_CHAR_RE.findall(simplified)
    n_cjk = len(cjk_chars)
    if len(simplified) == 1 and n_cjk == 1:
        return "character"
    joined = " ; ".join(glosses).lower()
    if "(idiom)" in joined or "chengyu" in joined or (n_cjk == 4 and "idiom" in joined):
        return "expression"
    if " " in simplified or "，" in simplified or "," in simplified or n_cjk >= 5:
        return "expression"
    return "word"


def infer_pos_from_cedict(simplified: str, glosses: list[str], entry_kind: str) -> str:
    if entry_kind == "character":
        return "character"
    if entry_kind == "expression":
        return "phrase"
    first = (glosses[0] if glosses else "").strip().lower()
    if first.startswith("to "):
        return "verb"
    if first.startswith("(coll.) to ") or first.startswith("(fig.) to ") or first.startswith("(literary) to "):
        return "verb"
    if first.startswith("surname "):
        return "name"
    if first.startswith("abbr. for ") or first.startswith("abbr. to "):
        return "abbr"
    if any(k in first for k in ("classifier for", "measure word")):
        return "classifier"
    if re.search(r"\((adj|adjective)\)", first):
        return "adj"
    if re.search(r"\((adv|adverb)\)", first):
        return "adv"
    return "noun"


def infer_register_from_gloss(glosses: list[str]) -> str | None:
    joined = " ".join(glosses[:3]).lower()
    labels: list[str] = []
    for tag, label in [
        ("(idiom)", "idiom"),
        ("(literary)", "literary"),
        ("(formal)", "formal"),
        ("(coll.)", "colloquial"),
        ("(slang)", "slang"),
        ("(archaic)", "archaic"),
        ("(dialect)", "dialect"),
        ("(tw)", "Taiwan"),
        ("(old)", "dated"),
    ]:
        if tag in joined and label not in labels:
            labels.append(label)
    return ", ".join(labels[:2]) if labels else None


def infer_dialect_from_gloss(glosses: list[str]) -> str:
    joined = " ".join(glosses[:3])
    if "(TW)" in joined or "Taiwan" in joined:
        return "Mandarin (Taiwan)"
    if "(Cantonese)" in joined:
        return "Cantonese"
    if "(Hokkien)" in joined or "(Min Nan)" in joined:
        return "Min Nan / Hokkien"
    if "(Wu)" in joined or "(Shanghainese)" in joined:
        return "Wu"
    if "(literary)" in joined:
        return "Mandarin / Literary"
    return "Standard Mandarin"


def normalize_pos_name(raw_pos: str | None) -> str:
    if not raw_pos:
        return "noun"
    p = raw_pos.strip().lower()
    mapping = {
        "n": "noun",
        "v": "verb",
        "a": "adj",
        "adj": "adj",
        "adjective": "adj",
        "adv": "adv",
        "adverb": "adv",
        "pron": "pronoun",
        "prep": "preposition",
        "conj": "conjunction",
        "intj": "interjection",
        "particle": "particle",
        "num": "numeral",
        "classifier": "classifier",
        "proverb": "phrase",
        "phrase": "phrase",
        "idiom": "phrase",
        "name": "name",
        "character": "character",
        "symbol": "symbol",
        "affix": "affix",
        "suffix": "affix",
        "prefix": "affix",
        "romanization": "other",
        "contraction": "other",
        "det": "determiner",
        "postp": "postposition",
    }
    return mapping.get(p, p if len(p) <= 24 else "other")


def parse_cedict(path: Path) -> tuple[dict[str, str], list[dict[str, Any]]]:
    meta: dict[str, str] = {}
    records: list[dict[str, Any]] = []
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            if line.startswith("#!"):
                kv = line[2:].strip().split("=", 1)
                if len(kv) == 2:
                    meta[kv[0].strip()] = kv[1].strip()
                continue
            if line.startswith("#") or not line.strip():
                continue
            m = CEDICT_LINE_RE.match(line.rstrip("\n"))
            if not m:
                continue
            trad, simp, py_num, senses_raw = m.groups()
            simp = unicodedata.normalize("NFC", simp.strip())
            trad = unicodedata.normalize("NFC", trad.strip())
            raw_parts = [p.strip() for p in senses_raw.split("/") if p.strip()]
            glosses: list[str] = []
            measure_words: list[str] = []
            variants: list[str] = []
            for part in raw_parts:
                cl_m = CL_RE.match(part)
                if cl_m:
                    for cl_item in cl_m.group(1).split(","):
                        cl_clean = cl_item.strip()
                        if cl_clean:
                            measure_words.append(cl_clean)
                    continue
                var_m = VARIANT_RE.match(part)
                if var_m:
                    variants.append(var_m.group(1).strip())
                glosses.append(part)
            if not glosses:
                continue
            py_marked = pinyin_num_to_marked(py_num)
            entry_kind = classify_entry_kind(simp, glosses)
            pos_name = infer_pos_from_cedict(simp, glosses, entry_kind)
            register = infer_register_from_gloss(glosses)
            dialect = infer_dialect_from_gloss(glosses)
            records.append(
                {
                    "simplified": simp,
                    "traditional": trad,
                    "pinyin_num": py_num.strip(),
                    "pinyin_marked": py_marked,
                    "glosses": glosses,
                    "measure_words": measure_words,
                    "variants": variants,
                    "entry_kind": entry_kind,
                    "pos_name": pos_name,
                    "register": register,
                    "dialect": dialect,
                }
            )
    return meta, records


def parse_makemeahanzi(path: Path) -> dict[str, dict[str, Any]]:
    chars: dict[str, dict[str, Any]] = {}
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            ch = obj.get("character")
            if not ch or len(ch) != 1:
                continue
            etym = obj.get("etymology") or {}
            chars[ch] = {
                "char": ch,
                "radical": obj.get("radical") or "",
                "decomposition": obj.get("decomposition") or "",
                "etymology_type": etym.get("type") or "",
                "etymology_hint": etym.get("hint") or "",
                "semantic_component": etym.get("semantic") or "",
                "phonetic_component": etym.get("phonetic") or "",
                "pinyin": ", ".join(obj.get("pinyin") or []),
                "definition_en": obj.get("definition") or "",
            }
    return chars


def extract_kaikki_enrichment(
    path: Path, target_hanzi: set[str]
) -> dict[str, dict[str, Any]]:
    """
    Streams Kaikki Chinese JSONL.gz and captures high-value lexical enrichment
    for words/characters in CC-CEDICT (avoiding RAM bloat).
    """
    enriched: dict[str, dict[str, Any]] = {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            word = unicodedata.normalize("NFC", (obj.get("word") or "").strip())
            if not word or word not in target_hanzi:
                continue
            pos = (obj.get("pos") or "").strip().lower()
            if pos in ("soft-redirect", "romanization", "symbol"):
                continue

            entry = enriched.setdefault(
                word,
                {
                    "pos_candidates": [],
                    "ipa": None,
                    "all_ipas": [],
                    "bopomofo": None,
                    "etymology": None,
                    "examples": [],
                    "synonyms": [],
                    "antonyms": [],
                    "derived": [],
                    "related": [],
                    "senses_extra": [],
                },
            )
            if pos and pos not in entry["pos_candidates"]:
                entry["pos_candidates"].append(pos)

            # Extract Mandarin Standard sounds (Pinyin, Bopomofo, IPA)
            for s in obj.get("sounds") or []:
                tags = s.get("tags") or []
                zh_pron = (s.get("zh_pron") or "").strip()
                ipa = (s.get("ipa") or "").strip()
                if ipa and len(entry["all_ipas"]) < 6:
                    if not any(x["ipa"] == ipa for x in entry["all_ipas"]):
                        entry["all_ipas"].append({"ipa": ipa, "tags": tags[:4]})
                    if entry["ipa"] is None and ("Mandarin" in tags or "Standard" in tags or not entry["ipa"]):
                        entry["ipa"] = ipa
                if zh_pron and "Bopomofo" in tags and "Mandarin" in tags and not entry["bopomofo"]:
                    entry["bopomofo"] = zh_pron

            etym = (obj.get("etymology_text") or "").strip()
            if etym and (not entry["etymology"] or len(etym) > len(entry["etymology"])):
                entry["etymology"] = etym[:900]

            # Senses, bilingual examples, synonyms, antonyms, derived words
            for s in obj.get("senses") or []:
                raw_glosses = [g.strip() for g in (s.get("glosses") or []) if g and g.strip()]
                gloss_txt = raw_glosses[-1] if raw_glosses else ""
                if gloss_txt and len(entry["senses_extra"]) < 6:
                    if gloss_txt not in entry["senses_extra"]:
                        entry["senses_extra"].append(gloss_txt)
                for ex in s.get("examples") or []:
                    if len(entry["examples"]) >= 4:
                        break
                    ex_text = (ex.get("text") or "").strip()
                    ex_en = (ex.get("english") or ex.get("translation") or "").strip()
                    ex_roman = (ex.get("roman") or "").strip()
                    if ex_text and ex_en and len(ex_text) <= 140 and len(ex_en) <= 220:
                        if not any(e["sourceText"] == ex_text for e in entry["examples"]):
                            item: dict[str, str] = {"sourceText": ex_text, "targetText": ex_en}
                            if ex_roman:
                                item["literalTranslation"] = ex_roman
                            entry["examples"].append(item)
                for syn in s.get("synonyms") or []:
                    w = (syn.get("word") or "").strip()
                    if w and len(entry["synonyms"]) < 10 and w not in entry["synonyms"] and w != word:
                        entry["synonyms"].append(w)
                for ant in s.get("antonyms") or []:
                    w = (ant.get("word") or "").strip()
                    if w and len(entry["antonyms"]) < 10 and w not in entry["antonyms"] and w != word:
                        entry["antonyms"].append(w)

            for dw in obj.get("derived") or []:
                w = (dw.get("word") or "").strip()
                if w and len(entry["derived"]) < 12 and w not in entry["derived"] and w != word:
                    entry["derived"].append(w)
            for rw in obj.get("related") or []:
                w = (rw.get("word") or "").strip()
                if w and len(entry["related"]) < 12 and w not in entry["related"] and w != word:
                    entry["related"].append(w)

    return enriched


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def gzip_file(src: Path, dst: Path) -> None:
    with src.open("rb") as f_in, gzip.open(dst, "wb", compresslevel=9) as f_out:
        for chunk in iter(lambda: f_in.read(65536), b""):
            f_out.write(chunk)


def build_databases(sources_dir: Path, out_dir: Path) -> dict[str, Any]:
    t0 = time.time()
    out_dir.mkdir(parents=True, exist_ok=True)
    cedict_path = sources_dir / "cedict.txt.gz"
    kaikki_path = sources_dir / "kaikki_zh.jsonl.gz"
    mmh_path = sources_dir / "makemeahanzi.txt"

    print("1. Parsing CC-CEDICT...")
    cedict_meta, cedict_records = parse_cedict(cedict_path)
    print(f"   Parsed {len(cedict_records):,} CC-CEDICT entries (date={cedict_meta.get('date', 'unknown')})")

    print("2. Parsing Make Me a Hanzi character data...")
    hanzi_chars = parse_makemeahanzi(mmh_path)
    print(f"   Parsed {len(hanzi_chars):,} Chinese character records (radical/IDS/etymology)")

    target_hanzi = set()
    for r in cedict_records:
        target_hanzi.add(r["simplified"])
        target_hanzi.add(r["traditional"])

    print("3. Streaming Kaikki EN Wiktionary Chinese for enrichment...")
    kaikki_map = extract_kaikki_enrichment(kaikki_path, target_hanzi)
    print(f"   Matched Kaikki enrichment for {len(kaikki_map):,} Chinese lemmas")

    core_db_path = out_dir / "lexica_chinese_core.db"
    ext_db_path = out_dir / "lexica_chinese_extended.db"
    for p in (core_db_path, ext_db_path):
        if p.exists():
            p.unlink()

    core_conn = sqlite3.connect(str(core_db_path))
    ext_conn = sqlite3.connect(str(ext_db_path))
    core_conn.execute("PRAGMA journal_mode=OFF;")
    core_conn.execute("PRAGMA synchronous=OFF;")
    ext_conn.execute("PRAGMA journal_mode=OFF;")
    ext_conn.execute("PRAGMA synchronous=OFF;")

    core_conn.executescript(
        """
        CREATE TABLE metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE sources (
            id INTEGER PRIMARY KEY,
            code TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            license TEXT NOT NULL,
            attribution_text TEXT NOT NULL,
            source_url TEXT NOT NULL,
            dataset_version TEXT NOT NULL
        );
        CREATE TABLE parts_of_speech (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL UNIQUE
        );
        CREATE TABLE characters (
            char TEXT PRIMARY KEY,
            radical TEXT,
            decomposition TEXT,
            etymology_type TEXT,
            etymology_hint TEXT,
            semantic_component TEXT,
            phonetic_component TEXT,
            pinyin TEXT,
            definition_en TEXT
        );
        CREATE TABLE entries (
            id INTEGER PRIMARY KEY,
            headword TEXT NOT NULL,
            headword_lower TEXT NOT NULL,
            headword_norm TEXT,
            script_variant TEXT,
            script_variant_norm TEXT,
            entry_kind TEXT NOT NULL,
            pinyin TEXT NOT NULL,
            pinyin_num TEXT NOT NULL,
            pinyin_norm TEXT NOT NULL,
            pinyin_compact TEXT NOT NULL,
            bopomofo TEXT,
            measure_words TEXT,
            pos_id INTEGER NOT NULL REFERENCES parts_of_speech(id),
            primary_ipa TEXT,
            dialect TEXT,
            register_label TEXT,
            definition_en TEXT NOT NULL,
            primary_definition TEXT NOT NULL,
            definition_type TEXT NOT NULL,
            verification_status TEXT NOT NULL,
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
            script_variant,
            pinyin,
            pinyin_norm,
            definition_en,
            content='',
            detail=none,
            tokenize='unicode61 remove_diacritics 1'
        );
        """
    )

    ext_conn.executescript(
        """
        CREATE TABLE metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE senses_ext (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL,
            sense_number INTEGER NOT NULL,
            part_of_speech TEXT,
            definition_en TEXT NOT NULL,
            definition_type TEXT NOT NULL,
            source_id INTEGER,
            verification_status TEXT,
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
            measure_words_json TEXT,
            variant_links TEXT,
            related_words TEXT,
            derived_words TEXT,
            character_info_json TEXT,
            conflict_notes TEXT
        );
        CREATE TABLE conflict_reviews (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL,
            headword TEXT NOT NULL,
            part_of_speech TEXT,
            conflicting_sources_json TEXT NOT NULL,
            disagreement_nature TEXT NOT NULL,
            review_decision TEXT NOT NULL DEFAULT 'pending',
            reviewer_status TEXT NOT NULL DEFAULT 'conflict_flagged',
            review_notes TEXT
        );
        """
    )

    core_conn.executemany("INSERT INTO sources VALUES (?,?,?,?,?,?,?)", SOURCES_METADATA)

    # Populate characters table from Make Me a Hanzi
    char_rows = [
        (
            c["char"],
            c["radical"],
            c["decomposition"],
            c["etymology_type"],
            c["etymology_hint"],
            c["semantic_component"],
            c["phonetic_component"],
            c["pinyin"],
            c["definition_en"],
        )
        for c in hanzi_chars.values()
    ]
    core_conn.executemany("INSERT OR REPLACE INTO characters VALUES (?,?,?,?,?,?,?,?,?)", char_rows)

    pos_map: dict[str, int] = {}

    def get_pos_id(name: str) -> int:
        norm = normalize_pos_name(name)
        if norm not in pos_map:
            pid = len(pos_map) + 1
            pos_map[norm] = pid
            core_conn.execute("INSERT INTO parts_of_speech (id, name) VALUES (?,?)", (pid, norm))
        return pos_map[norm]

    print("4. Writing Core & Extended SQLite tables...")
    entries_batch: list[tuple[Any, ...]] = []
    wf_batch: list[tuple[Any, ...]] = []
    fts_batch: list[tuple[Any, ...]] = []
    senses_batch: list[tuple[Any, ...]] = []
    ext_batch: list[tuple[Any, ...]] = []
    conflict_batch: list[tuple[Any, ...]] = []

    distinct_simp: set[str] = set()
    distinct_trad: set[str] = set()
    distinct_pinyin_norm: set[str] = set()
    kind_counts: Counter[str] = Counter()
    source_counts: Counter[int] = Counter()
    measure_word_entries = 0
    examples_entries = 0
    ipa_entries = 0
    etymology_entries = 0
    conflict_count = 0
    total_senses = 0
    wf_id = 0
    sense_id = 0
    conflict_id = 0

    for entry_id, r in enumerate(cedict_records, start=1):
        simp = r["simplified"]
        trad = r["traditional"]
        py_num = r["pinyin_num"]
        py_marked = r["pinyin_marked"]
        py_norm = strip_pinyin_tones(py_marked)
        py_ascii_u = normalize_pinyin_ascii_u(py_marked)
        py_compact = py_norm.replace(" ", "").replace("'", "")
        py_num_compact = re.sub(r"\s+", "", py_num.lower())

        distinct_simp.add(simp)
        distinct_trad.add(trad)
        distinct_pinyin_norm.add(py_compact)
        kind_counts[r["entry_kind"]] += 1

        kaikki_info = kaikki_map.get(simp) or kaikki_map.get(trad)
        pos_name = r["pos_name"]
        primary_ipa = None
        bopomofo = None
        etymology = None
        all_ipas: list[dict[str, Any]] = []
        examples: list[dict[str, str]] = []
        synonyms: list[str] = []
        antonyms: list[str] = []
        derived: list[str] = []
        related: list[str] = []
        has_conflict = 0
        conflict_note = None

        if kaikki_info:
            if r["entry_kind"] != "character" and kaikki_info["pos_candidates"]:
                pos_name = normalize_pos_name(kaikki_info["pos_candidates"][0])
            primary_ipa = kaikki_info["ipa"]
            bopomofo = kaikki_info["bopomofo"]
            etymology = kaikki_info["etymology"]
            all_ipas = kaikki_info["all_ipas"]
            examples = kaikki_info["examples"]
            synonyms = kaikki_info["synonyms"]
            antonyms = kaikki_info["antonyms"]
            derived = kaikki_info["derived"]
            related = kaikki_info["related"]

            # Detect genuine cross-source primary sense divergence (flag without silent merge)
            if kaikki_info["senses_extra"]:
                cc_tokens = set(re.findall(r"[a-z]{3,}", r["glosses"][0].lower()))
                wk_first = kaikki_info["senses_extra"][0]
                wk_tokens = set(re.findall(r"[a-z]{3,}", wk_first.lower()))
                if (
                    len(cc_tokens) >= 2
                    and len(wk_tokens) >= 2
                    and len(cc_tokens & wk_tokens) == 0
                    and len(r["glosses"][0]) >= 8
                    and len(wk_first) >= 8
                    and conflict_id < 5000
                ):
                    has_conflict = 1
                    conflict_id += 1
                    conflict_count += 1
                    conflict_note = "CC-CEDICT and Wiktionary lead with distinct English senses; both preserved."
                    conflict_json = json.dumps(
                        [
                            {
                                "sourceCode": "cc-cedict",
                                "sourceName": "CC-CEDICT",
                                "license": "CC BY-SA 4.0",
                                "definitionEn": "; ".join(r["glosses"][:3]),
                                "definitionType": "english_gloss",
                                "verificationStatus": "community_reviewed",
                            },
                            {
                                "sourceCode": "kaikki-en-wikt-zh",
                                "sourceName": "English Wiktionary (Kaikki)",
                                "license": "CC BY-SA 4.0 & GFDL",
                                "definitionEn": wk_first,
                                "definitionType": "english_gloss",
                                "verificationStatus": "community_reviewed",
                            },
                        ],
                        ensure_ascii=False,
                    )
                    conflict_batch.append(
                        (
                            conflict_id,
                            entry_id,
                            simp,
                            pos_name,
                            conflict_json,
                            conflict_note,
                            "pending",
                            "conflict_flagged",
                            None,
                        )
                    )

        if primary_ipa:
            ipa_entries += 1
        if examples:
            examples_entries += 1
        if etymology:
            etymology_entries += 1

        measure_words = r["measure_words"]
        measure_words_str = ", ".join(measure_words) if measure_words else None
        if measure_words:
            measure_word_entries += 1

        primary_def = r["glosses"][0]
        full_def_en = "; ".join(r["glosses"])
        pos_id = get_pos_id(pos_name)
        verification_status = "conflict_flagged" if has_conflict else "community_reviewed"
        source_counts[1] += 1

        script_var = trad if trad != simp else None
        script_var_norm = trad.lower() if trad != simp else None

        entries_batch.append(
            (
                entry_id,
                simp,
                simp.lower(),
                py_compact,
                script_var,
                script_var_norm,
                r["entry_kind"],
                py_marked,
                py_num,
                py_norm,
                py_compact,
                bopomofo,
                measure_words_str,
                pos_id,
                primary_ipa,
                r["dialect"],
                r["register"],
                full_def_en,
                primary_def,
                "english_gloss",
                verification_status,
                has_conflict,
                1,
            )
        )

        # FTS5 index (headword, traditional, pinyin marked, pinyin toneless + ascii-u, english defs)
        fts_pinyin_norm = f"{py_norm} {py_compact}"
        if py_ascii_u != py_norm:
            fts_pinyin_norm += f" {py_ascii_u} {py_ascii_u.replace(' ', '')}"
        fts_batch.append((entry_id, simp, trad, py_marked, fts_pinyin_norm, full_def_en))

        # Indexed word_forms: Traditional, numeric pinyin, toneless pinyin, compact pinyin, variants
        seen_forms: set[str] = set()

        def add_wf(form: str, form_norm: str | None, label: str) -> None:
            nonlocal wf_id
            key = f"{form}|{label}"
            if not form or key in seen_forms:
                return
            seen_forms.add(key)
            wf_id += 1
            wf_batch.append((wf_id, entry_id, form, form_norm, label))

        if trad != simp:
            add_wf(trad, trad.lower(), "traditional")
        add_wf(py_marked.lower(), py_norm, "pinyin")
        if py_num.lower() != py_marked.lower():
            add_wf(py_num.lower(), py_num_compact, "pinyin-numbered")
        for var in r["variants"][:4]:
            if var and var != simp and var != trad:
                add_wf(var, var.lower(), "variant")

        # Extended senses: all CC-CEDICT senses (preserving order)
        for s_idx, gloss in enumerate(r["glosses"], start=1):
            sense_id += 1
            total_senses += 1
            s_examples = json.dumps(examples, ensure_ascii=False) if (s_idx == 1 and examples) else None
            s_syns = json.dumps(synonyms, ensure_ascii=False) if (s_idx == 1 and synonyms) else None
            s_ants = json.dumps(antonyms, ensure_ascii=False) if (s_idx == 1 and antonyms) else None
            senses_batch.append(
                (
                    sense_id,
                    entry_id,
                    s_idx,
                    pos_name,
                    gloss,
                    "english_gloss",
                    1,
                    verification_status,
                    r["register"],
                    None,
                    r["dialect"],
                    s_examples,
                    s_syns,
                    s_ants,
                )
            )

        # Add character decomposition metadata (single char or per-char breakdown up to 6 chars)
        char_info_list = []
        seen_c: set[str] = set()
        for ch in simp:
            if ch in hanzi_chars and ch not in seen_c and len(char_info_list) < 6:
                seen_c.add(ch)
                hc = hanzi_chars[ch]
                char_info_list.append(
                    {
                        "char": ch,
                        "radical": hc["radical"],
                        "decomposition": hc["decomposition"],
                        "etymologyType": hc["etymology_type"],
                        "etymologyHint": hc["etymology_hint"],
                        "pinyin": hc["pinyin"],
                        "definition": hc["definition_en"],
                    }
                )

        if any(
            [
                all_ipas,
                etymology,
                measure_words,
                r["variants"],
                related,
                derived,
                char_info_list,
                conflict_note,
            ]
        ):
            ext_batch.append(
                (
                    entry_id,
                    json.dumps(all_ipas, ensure_ascii=False) if all_ipas else None,
                    etymology,
                    json.dumps(measure_words, ensure_ascii=False) if measure_words else None,
                    json.dumps(r["variants"], ensure_ascii=False) if r["variants"] else None,
                    json.dumps(related, ensure_ascii=False) if related else None,
                    json.dumps(derived, ensure_ascii=False) if derived else None,
                    json.dumps(char_info_list, ensure_ascii=False) if char_info_list else None,
                    conflict_note,
                )
            )

    core_conn.executemany(
        "INSERT INTO entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        entries_batch,
    )
    core_conn.executemany("INSERT INTO word_forms VALUES (?,?,?,?,?)", wf_batch)
    core_conn.executemany(
        "INSERT INTO entries_fts(rowid, headword, script_variant, pinyin, pinyin_norm, definition_en) VALUES (?,?,?,?,?,?)",
        fts_batch,
    )

    ext_conn.executemany(
        "INSERT INTO senses_ext VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        senses_batch,
    )
    ext_conn.executemany(
        "INSERT INTO entry_extensions VALUES (?,?,?,?,?,?,?,?,?)",
        ext_batch,
    )
    ext_conn.executemany(
        "INSERT INTO conflict_reviews VALUES (?,?,?,?,?,?,?,?,?)",
        conflict_batch,
    )

    print("5. Creating B-tree indexes & metadata...")
    core_conn.executescript(
        """
        CREATE INDEX idx_entries_headword_lower ON entries(headword_lower);
        CREATE INDEX idx_entries_script_variant ON entries(script_variant) WHERE script_variant IS NOT NULL;
        CREATE INDEX idx_entries_pinyin_norm ON entries(pinyin_norm);
        CREATE INDEX idx_entries_pinyin_compact ON entries(pinyin_compact);
        CREATE INDEX idx_entries_kind ON entries(entry_kind);
        CREATE INDEX idx_word_forms_form ON word_forms(form);
        CREATE INDEX idx_word_forms_form_norm ON word_forms(form_norm) WHERE form_norm IS NOT NULL;
        CREATE INDEX idx_word_forms_entry_id ON word_forms(entry_id);
        """
    )
    ext_conn.executescript(
        """
        CREATE INDEX idx_senses_ext_entry_id ON senses_ext(entry_id);
        CREATE INDEX idx_conflict_reviews_entry_id ON conflict_reviews(entry_id);
        """
    )

    accepted_entries = len(entries_batch)
    core_meta = [
        ("pack_id", PACK_ID_CORE),
        ("pack_version", PACK_VERSION_CORE),
        ("dataset_version", DATASET_VERSION),
        ("pack_layer", "core"),
        ("schema_version", "4"),
        ("target_language", "zh"),
        ("accepted_entries", str(accepted_entries)),
        ("distinct_headwords", str(len(distinct_simp))),
        ("distinct_traditional", str(len(distinct_trad))),
        ("distinct_normalized_lemmas", str(len(distinct_pinyin_norm))),
        ("core_primary_senses", str(accepted_entries)),
        ("total_senses", str(total_senses)),
        ("total_word_forms", str(len(wf_batch))),
        ("characters_count", str(len(char_rows))),
        ("word_entries_count", str(kind_counts["word"])),
        ("character_entries_count", str(kind_counts["character"])),
        ("expression_entries_count", str(kind_counts["expression"])),
        ("measure_word_entries", str(measure_word_entries)),
        ("entries_with_examples", str(examples_entries)),
        ("entries_with_ipa", str(ipa_entries)),
        ("entries_with_etymology", str(etymology_entries)),
        ("machine_translated_count", "0"),
        ("conflict_count", str(conflict_count)),
        ("cedict_date", cedict_meta.get("date", "unknown")),
    ]
    core_conn.executemany("INSERT INTO metadata VALUES (?,?)", core_meta)
    ext_meta = [
        ("pack_id", PACK_ID_EXT),
        ("pack_version", PACK_VERSION_EXT),
        ("dataset_version", DATASET_VERSION),
        ("pack_layer", "extended"),
        ("schema_version", "4"),
        ("target_language", "zh"),
        ("total_senses", str(total_senses)),
        ("entries_with_examples", str(examples_entries)),
        ("entries_with_etymology", str(etymology_entries)),
        ("conflict_count", str(conflict_count)),
    ]
    ext_conn.executemany("INSERT INTO metadata VALUES (?,?)", ext_meta)

    core_conn.commit()
    ext_conn.commit()

    qc_core = core_conn.execute("PRAGMA quick_check;").fetchone()[0]
    qc_ext = ext_conn.execute("PRAGMA quick_check;").fetchone()[0]
    core_conn.execute("ANALYZE;")
    ext_conn.execute("ANALYZE;")
    core_conn.commit()
    ext_conn.commit()
    core_conn.close()
    ext_conn.close()

    # Compact with VACUUM
    for p in (core_db_path, ext_db_path):
        c = sqlite3.connect(str(p))
        c.execute("VACUUM;")
        c.close()

    print("6. Gzipping Core & Extended databases & computing SHA-256 checksums...")
    core_gz_path = out_dir / "lexica_chinese_core.db.gz"
    ext_gz_path = out_dir / "lexica_chinese_extended.db.gz"
    gzip_file(core_db_path, core_gz_path)
    gzip_file(ext_db_path, ext_gz_path)

    manifest = {
        "packId": PACK_ID_CORE,
        "targetLanguage": "zh",
        "format": "sqlite-gzip",
        "packLayer": "core",
        "schemaVersion": 4,
        "packVersion": PACK_VERSION_CORE,
        "datasetVersion": DATASET_VERSION,
        "releaseTag": RELEASE_TAG,
        "downloadUrl": f"{RELEASE_BASE_URL}/lexica_chinese_core.db.gz",
        "compressedSizeBytes": core_gz_path.stat().st_size,
        "compressedSha256": sha256_file(core_gz_path),
        "uncompressedSizeBytes": core_db_path.stat().st_size,
        "uncompressedSha256": sha256_file(core_db_path),
        "acceptedEntries": accepted_entries,
        "distinctHeadwords": len(distinct_simp),
        "distinctTraditional": len(distinct_trad),
        "distinctNormalizedLemmas": len(distinct_pinyin_norm),
        "totalSenses": total_senses,
        "corePrimarySenses": accepted_entries,
        "totalWordForms": len(wf_batch),
        "charactersCount": len(char_rows),
        "characterEntriesCount": kind_counts["character"],
        "wordEntriesCount": kind_counts["word"],
        "expressionEntriesCount": kind_counts["expression"],
        "measureWordEntriesCount": measure_word_entries,
        "entriesWithExamples": examples_entries,
        "entriesWithIpa": ipa_entries,
        "entriesWithEtymology": etymology_entries,
        "kaikkiEnrichedCount": len(kaikki_map),
        "englishGlossOnlyCount": accepted_entries,
        "machineTranslatedCount": 0,
        "conflictCount": conflict_count,
        "cedictDate": cedict_meta.get("date", "unknown"),
        "sqliteQuickCheckCore": qc_core,
        "sqliteQuickCheckExtended": qc_ext,
        "extendedCompanion": {
            "packId": PACK_ID_EXT,
            "packLayer": "extended",
            "schemaVersion": 4,
            "packVersion": PACK_VERSION_EXT,
            "optional": True,
            "autoDownload": False,
            "compressedSizeBytes": ext_gz_path.stat().st_size,
            "compressedSha256": sha256_file(ext_gz_path),
            "uncompressedSizeBytes": ext_db_path.stat().st_size,
            "uncompressedSha256": sha256_file(ext_db_path),
            "downloadUrl": f"{RELEASE_BASE_URL}/lexica_chinese_extended.db.gz",
        },
        "sourceAttributions": [
            {
                "id": sid,
                "code": code,
                "sourceName": name,
                "license": lic,
                "attributionText": attr,
                "sourceUrl": url,
                "datasetVersion": dver,
                "entriesIncludedCount": source_counts.get(sid, 0),
            }
            for sid, code, name, lic, attr, url, dver in SOURCES_METADATA
        ],
        "buildElapsedSeconds": round(time.time() - t0, 2),
    }

    manifest_path = out_dir / "chinese_pack_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"DONE in {manifest['buildElapsedSeconds']}s")
    print(json.dumps(manifest, indent=2, ensure_ascii=False))
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sources-dir", default="/tmp/zh_sources_035")
    parser.add_argument("--out-dir", default=".")
    args = parser.parse_args()
    build_databases(Path(args.sources_dir), Path(args.out_dir))


if __name__ == "__main__":
    main()
