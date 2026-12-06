#!/usr/bin/env python3
"""
LEXICA — Assignment 034: Arabic Dictionary Expansion & Linguistic Enrichment (v0.8.0)

Expands LEXICA's Arabic Schema v4 offline dictionary from the verified v0.6.0
60,060-record baseline to >= 100,000+ distinct Arabic headwords (target ~140k-170k+)
while strictly preserving:
  - All 60,060 baseline entries (exact IDs 1..60060, headwords, POS, primary_definition, source_id, senses)
  - 100% genuine, non-machine-translated, open-licensed corpora only
  - Strict Schema v4 Core + Extended backward compatibility with EnglishPackInstallerPlugin.java

Sources (all verified open licenses, zero LLM/AI translations):
  1. Arabic Wiktionary (ar.wiktionary.org dump, CC BY-SA 4.0 & GFDL) [expanded + inflections]
  2. English Wiktionary Arabic via Kaikki.org (CC BY-SA 4.0 & GFDL) [lemmas + lexical form_of + metadata]
  3. Wikidata Lexemes Arabic Q13955 & Arabic Dialects (CC0 1.0) [with P5137 & P5920]
  4. Open Multilingual WordNet Arabic v2 + Princeton WN 3.0 (CC BY-SA 3.0; WordNet 3.0)
  5. Tatoeba Arabic-English Sentence Corpus (CC BY 2.0 FR)
  6. Lane's Arabic-English Lexicon via Alpheios/Perseus (CC BY-SA 3.0 US)
  7. Arabic Wikisource Classical Lexicons: Mukhtar al-Sihah, al-Misbah al-Munir, Lisan al-Arab (CC BY-SA 4.0 & GFDL)
  8. CAMeL Lab Morphological Lexicon — MSA Nouns & Verbs (MIT)
  9. CAMeL Lab Gahwa Gulf Arabic Lexicon v1.1 (MIT)
 10. CAMeL Lab Egyptian Arabic Verb Lexicon (MIT)
 11. English Wiktionary Arabic Dialect Lexicons via Kaikki.org (CC BY-SA 4.0 & GFDL)

Usage:
  python3 scripts/build_arabic_v034.py --sources-dir /tmp/arabic_sources_034 --baseline-dir . --out-dir .
"""

from __future__ import annotations

import argparse
import bz2
import csv
import gzip
import hashlib
import json
import math
import re
import resource
import sqlite3
import tempfile
import time
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

PACK_VERSION_CORE = "0.8.0-ar-core"
PACK_VERSION_EXT = "0.8.0-ar-extended"
DATASET_VERSION = "2026.12-arabic-schema-v4-v0.8.0"
RELEASE_TAG = "prototype-ar-core-v0.8.0"
REPO_SLUG = "ahmad-maxai/lexica-dictionary-new"

# Core distinct headword target: ensure Core standalone comfortably exceeds 100k distinct headwords
CORE_TARGET_DISTINCT_HEADWORDS = 108_000

SOURCES_METADATA = [
    (
        1,
        "arwiktionary",
        "Arabic Wiktionary (ar.wiktionary.org)",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors (ar.wiktionary.org). Genuine native Arabic monolingual definitions, roots, patterns, examples, and verb inflections.",
        "https://dumps.wikimedia.org/arwiktionary/latest/",
        "2026-12-01",
    ),
    (
        2,
        "kaikki-en-wikt-ar",
        "English Wiktionary Arabic via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract). Licensed under CC BY-SA 4.0 & GFDL.",
        "https://kaikki.org/dictionary/Arabic/index.html",
        "2026-11-30",
    ),
    (
        3,
        "wikidata-q13955",
        "Wikidata Lexemes (Arabic Q13955 & Arabic Varieties)",
        "CC0 1.0",
        "Public domain structured Arabic lexeme, sense, P5137 concept, and P5920 root data from Wikidata contributors (CC0 1.0).",
        "https://www.wikidata.org/",
        "2026-12-01",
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
        "2026-12-01",
    ),
    (
        6,
        "lane-lexicon",
        "Lane's Arabic-English Lexicon (Alpheios / Perseus Digital Library)",
        "CC BY-SA 3.0 US",
        "Edward William Lane's An Arabic-English Lexicon, TEI XML edition by Perseus Digital Library & The Alpheios Project (CC BY-SA 3.0 US).",
        "https://github.com/alpheios-project/lan",
        "Alpheios-TEI",
    ),
    (
        7,
        "arwikisource-classical",
        "Arabic Wikisource Classical Lexicons (Mukhtar al-Sihah, al-Misbah al-Munir, Lisan al-Arab)",
        "CC BY-SA 4.0 & GFDL",
        "Classical Arabic lexicographical works transcribed on ar.wikisource.org by Wikimedia contributors (CC BY-SA 4.0 & GFDL).",
        "https://ar.wikisource.org/",
        "2026-12-06",
    ),
    (
        8,
        "camel-morph-msa",
        "CAMeL Lab Morphological Lexicon (MSA Nouns & Verbs)",
        "MIT",
        "NYU Abu Dhabi CAMeL Lab CamelMorph MSA lexicon (LREC-COLING 2024), MIT License.",
        "https://github.com/CAMeL-Lab/camel_morph",
        "LREC-COLING-2024",
    ),
    (
        9,
        "camel-gahwa-gulf",
        "CAMeL Lab Gahwa Gulf Arabic Lexicon",
        "MIT",
        "NYU Abu Dhabi CAMeL Lab Gahwa Gulf Arabic lexicon v1.1, MIT License.",
        "https://github.com/CAMeL-Lab/Gahwa",
        "v1.1",
    ),
    (
        10,
        "camel-morph-egy",
        "CAMeL Lab Egyptian Arabic Verb Lexicon",
        "MIT",
        "NYU Abu Dhabi CAMeL Lab Egyptian Arabic morphological lexicon (SIGMORPHON 2022), MIT License.",
        "https://github.com/CAMeL-Lab/camel_morph",
        "SIGMORPHON-2022",
    ),
    (
        11,
        "kaikki-dialects-ar",
        "Wiktionary Arabic Dialect Lexicons via Kaikki.org",
        "CC BY-SA 4.0 & GFDL",
        "Egyptian, Moroccan, Levantine, Gulf, Hijazi, and Tunisian Arabic entries from Wiktionary via Kaikki.org (CC BY-SA 4.0 & GFDL).",
        "https://kaikki.org/dictionary/",
        "2026-11-30",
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
    re.compile(r"^no_gloss$", re.I),
    re.compile(r"^none$", re.I),
    re.compile(r"^empty$|^placeholder$", re.I),
]

PURE_GRAMMAR_STUB_RE = re.compile(
    r"^(?:"
    r"(?:masculine|feminine|common|neuter|singular|dual|plural|paucal|collective|elative|comparative|superlative|diminutive|definite|indefinite|construct|nominative|accusative|genitive|oblique|inflection|variant|alternative|misspelling|obsolete|archaic|dated|superseded)"
    r"(?:\s+(?:masculine|feminine|singular|dual|plural|form|spelling|of))*"
    r"\s+of\s+.+"
    r")$",
    re.I,
)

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
    "idiom": "phrase",
    "verbal noun": "noun",
    "participle": "adj",
    "affix": "suffix",
    "prefix": "prefix",
    "suffix": "suffix",
    "root": "root",
    "letter": "character",
}

BUCKWALTER_TO_AR = {
    "'": "ء",
    "|": "آ",
    ">": "أ",
    "&": "ؤ",
    "<": "إ",
    "}": "ئ",
    "A": "ا",
    "b": "ب",
    "p": "ة",
    "t": "ت",
    "v": "ث",
    "j": "ج",
    "H": "ح",
    "x": "خ",
    "d": "د",
    "*": "ذ",
    "r": "ر",
    "z": "ز",
    "s": "س",
    "$": "ش",
    "S": "ص",
    "D": "ض",
    "T": "ط",
    "Z": "ظ",
    "E": "ع",
    "g": "غ",
    "f": "ف",
    "q": "ق",
    "k": "ك",
    "l": "ل",
    "m": "م",
    "n": "ن",
    "h": "ه",
    "w": "و",
    "Y": "ى",
    "y": "ي",
    "F": "ً",
    "N": "ٌ",
    "K": "ٍ",
    "a": "َ",
    "u": "ُ",
    "i": "ِ",
    "~": "ّ",
    "o": "ْ",
    "`": "ٰ",
    "{": "ا",  # Standard Arabic Alif for readable headwords (wasla variant kept in forms if distinct)
    "P": "پ",
    "J": "چ",
    "V": "ڤ",
    "G": "گ",
}

PATTERN_BUCKWALTER_MAP = {
    **BUCKWALTER_TO_AR,
    "1": "ف",
    "2": "ع",
    "3": "ل",
    "4": "ل",
}

ARWIKT_WEIGHT_TEMPLATES = {
    "نصر": "فَعَلَ يَفْعُلُ (الباب الأول)",
    "ضرب": "فَعَلَ يَفْعِلُ (الباب الثاني)",
    "فتح": "فَعَلَ يَفْتَحُ (الباب الثالث)",
    "علم": "فَعِلَ يَفْعَلُ (الباب الرابع)",
    "كرم": "فَعُلَ يَفْعُلُ (الباب الخامس)",
    "حسب": "فَعِلَ يَفْعِلُ (الباب السادس)",
    "أفعل": "أَفْعَلَ يُفْعِلُ (Form IV)",
    "فعّل": "فَعَّلَ يُفَعِّلُ (Form II)",
    "فاعل": "فَاعَلَ يُفَاعِلُ (Form III)",
    "انفعل": "اِنْفَعَلَ يَنْفَعِلُ (Form VII)",
    "افتعل": "اِفْتَعَلَ يَفْتَعِلُ (Form VIII)",
    "تفعّل": "تَفَعَّلَ يَتَفَعَّلُ (Form V)",
    "تفاعل": "تَفَاعَلَ يَتَفَاعَلُ (Form VI)",
    "استفعل": "اِسْتَفْعَلَ يَسْتَفْعِلُ (Form X)",
    "فعلل": "فَعْلَلَ يُفَعْلِلُ (Quadriliteral I)",
    "تفعلل": "تَفَعْلَلَ يَتَفَعْلَلُ (Quadriliteral II)",
}

AR_FORM_NAMES = {
    "I": "فَعَلَ / فَعِلَ / فَعُلَ (Form I)",
    "II": "فَعَّلَ (Form II)",
    "III": "فَاعَلَ (Form III)",
    "IV": "أَفْعَلَ (Form IV)",
    "V": "تَفَعَّلَ (Form V)",
    "VI": "تَفَاعَلَ (Form VI)",
    "VII": "اِنْفَعَلَ (Form VII)",
    "VIII": "اِفْتَعَلَ (Form VIII)",
    "IX": "اِفْعَلَّ (Form IX)",
    "X": "اِسْتَفْعَلَ (Form X)",
    "XI": "اِفْعَالَّ (Form XI)",
    "XII": "اِفْعَوْعَلَ (Form XII)",
    "Iq": "فَعْلَلَ (Form Iq)",
    "IIq": "تَفَعْلَلَ (Form IIq)",
    "1": "Form I (فَعَلَ)",
    "2": "Form II (فَعَّلَ)",
    "3": "Form III (فَاعَلَ)",
    "4": "Form IV (أَفْعَلَ)",
    "5": "Form V (تَفَعَّلَ)",
    "6": "Form VI (تَفَاعَلَ)",
    "7": "Form VII (اِنْفَعَلَ)",
    "8": "Form VIII (اِفْتَعَلَ)",
    "9": "Form IX (اِفْعَلَّ)",
    "10": "Form X (اِسْتَفْعَلَ)",
}


def nfc(text: str | None) -> str:
    return unicodedata.normalize("NFC", text or "")


def strip_tashkeel(text: str) -> str:
    if not text:
        return ""
    s = nfc(text)
    s = ARABIC_HARAKAT_RE.sub("", s)
    s = ARABIC_TATWEEL_RE.sub("", s)
    return WHITESPACE_RE.sub(" ", s).strip()


def normalize_arabic_search(text: str) -> str:
    if not text:
        return ""
    if any(0xFB50 <= ord(ch) <= 0xFDFF or 0xFE70 <= ord(ch) <= 0xFEFF for ch in text):
        text = unicodedata.normalize("NFKC", text)
    s = strip_tashkeel(text)
    s = re.sub(r"[أإآٱ]", "ا", s)
    s = s.replace("ة", "ه").replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي")
    return WHITESPACE_RE.sub(" ", s).strip()


def normalize_root_str(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = strip_tashkeel(raw)
    letters = [ch for ch in cleaned if "\u0621" <= ch <= "\u064A" or ch in ("آ", "أ", "إ", "ؤ", "ئ", "ى")]
    if 2 <= len(letters) <= 5:
        return " ".join(letters)
    return None


def decode_buckwalter(bw: str, keep_wasla: bool = False) -> str:
    if not bw:
        return ""
    out = []
    for ch in bw:
        if ch == "{" and keep_wasla:
            out.append("ٱ")
        elif ch in BUCKWALTER_TO_AR:
            out.append(BUCKWALTER_TO_AR[ch])
        else:
            out.append(ch)
    return nfc("".join(out))


def decode_buckwalter_pattern(bw: str) -> str | None:
    if not bw or "1" not in bw:
        return None
    out = []
    for ch in bw:
        if ch in PATTERN_BUCKWALTER_MAP:
            out.append(PATTERN_BUCKWALTER_MAP[ch])
        elif ch in ("_", "-", ".", "/"):
            continue
        elif "A" <= ch <= "Z" or "a" <= ch <= "z":
            return None
    res = nfc("".join(out)).strip()
    if ARABIC_SCRIPT_RE.search(res) and 2 <= len(res) <= 24:
        return res
    return None


def is_valid_arabic_headword(hw: str) -> bool:
    if not hw:
        return False
    t = hw.strip()
    if len(t) < 1 or len(t) > 120:
        return False
    if "\ufffd" in t or any(ord(ch) < 32 for ch in t):
        return False
    if t.startswith(("#", ":", "*", "-", "(", ")", "/", "\\")):
        return False
    if re.search(r"[A-Za-z0-9^$@~_=|<>{}\[\]]", t):
        return False
    if not ARABIC_SCRIPT_RE.search(t):
        return False
    if NUMBERED_SYNTHETIC_RE.search(t):
        return False
    if "http://" in t or "https://" in t:
        return False
    return True


def is_placeholder_or_bad_def(text: str | None) -> bool:
    if not text:
        return True
    t = WHITESPACE_RE.sub(" ", text).strip()
    if len(t) < 2:
        return True
    if "{{" in t or "}}" in t or "[[" in t or "]]" in t:
        return True
    return any(p.match(t) for p in PLACEHOLDER_PATTERNS)


def is_genuine_arabic_def(text: str | None) -> bool:
    if is_placeholder_or_bad_def(text):
        return False
    t = WHITESPACE_RE.sub(" ", text or "").strip()
    ar_chars = sum(1 for ch in t if ARABIC_SCRIPT_RE.match(ch))
    latin_chars = sum(1 for ch in t if "a" <= ch.lower() <= "z")
    return ar_chars >= 4 and ar_chars > latin_chars


def clean_wikitext_strict(s: str) -> str:
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"\[\[(?:ملف|صورة|File|Image):[^\n]*?(?:\[\[[^\]]+\]\][^\n]*?)*\]\]", " ", s, flags=re.I)
    s = re.sub(r"\{\{اسم فاعل\|([^}|]+)(?:\|[^}]*)?\}\}", r"اسم فاعل من \1", s)
    s = re.sub(r"\{\{اسم مفعول\|([^}|]+)(?:\|[^}]*)?\}\}", r"اسم مفعول من \1", s)
    s = re.sub(r"\{\{مصدر\|([^}|]+)(?:\|[^}]*)?\}\}", r"مصدر \1", s)
    s = re.sub(r"\{\{مض\|([^}]+)\}\}", "", s)
    s = re.sub(r"\{\{مثال\|([^}]+)\}\}", "", s)
    for _ in range(5):
        s_new = re.sub(r"\{\{[^{}]*\}\}", " ", s)
        if s_new == s:
            break
        s = s_new
    s = re.sub(r"\{\{[^\}]*$", " ", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", s)
    s = s.replace("{{", " ").replace("}}", " ").replace("[[", " ").replace("]]", " ")
    s = re.sub(r"'{2,5}", "", s)
    s = WHITESPACE_RE.sub(" ", s).strip(" :؛،.-#*")
    return nfc(s)


def clean_english_def_strict(s: str | None) -> str | None:
    if not s:
        return None
    t = re.sub(r"\{\{[^{}]*\}\}", " ", s)
    t = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", t)
    t = re.sub(r"<[^>]+>", " ", t)
    t = t.replace("{{", " ").replace("}}", " ").replace("[[", " ").replace("]]", " ")
    t = WHITESPACE_RE.sub(" ", t).strip()
    if is_placeholder_or_bad_def(t):
        return None
    return t


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def gzip_file(src_path: Path, dst_gz_path: Path, compresslevel: int = 9) -> None:
    if dst_gz_path.exists():
        dst_gz_path.unlink()
    with open(src_path, "rb") as f_in, open(dst_gz_path, "wb") as raw_out:
        with gzip.GzipFile(filename="", mode="wb", compresslevel=compresslevel, mtime=0, fileobj=raw_out) as gz_out:
            while chunk := f_in.read(1024 * 1024):
                gz_out.write(chunk)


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


def detect_kaikki_dialect(entry: dict[str, Any], default_dialect: str = "Modern Standard Arabic (MSA)") -> str:
    if default_dialect != "Modern Standard Arabic (MSA)":
        return default_dialect
    tags = set()
    for s in entry.get("senses") or []:
        for t in s.get("tags") or []:
            tags.add(str(t).lower())
    for c in entry.get("categories") or []:
        cn = c.get("name", "") if isinstance(c, dict) else str(c)
        tags.add(cn.lower())

    if "quranic" in tags or "quran" in tags:
        return "Qur'anic Arabic"
    if "classical" in tags or "pre-classical" in tags or "obsolete" in tags or "archaic" in tags:
        return "Classical Arabic"
    if "egypt" in tags or "egyptian" in tags:
        return "Egyptian Arabic"
    if "south-levantine" in tags:
        return "South Levantine Arabic"
    if "north-levantine" in tags:
        return "North Levantine Arabic"
    if "levantine" in tags:
        return "Levantine Arabic"
    if "gulf" in tags:
        return "Gulf Arabic"
    if "morocco" in tags or "moroccan" in tags or "maghrebi" in tags:
        return "Maghrebi Arabic"
    if "iraq" in tags or "iraqi" in tags or "mesopotamian" in tags:
        return "Iraqi Arabic"
    if "hijazi" in tags:
        return "Hijazi Arabic"
    if "tunisian" in tags:
        return "Tunisian Arabic"
    return "Modern Standard Arabic (MSA)"


def detect_kaikki_register(entry: dict[str, Any]) -> str | None:
    tags = set()
    for s in entry.get("senses") or []:
        for t in s.get("tags") or []:
            tags.add(str(t).lower())
    for reg in ("literary", "formal", "classical", "archaic", "obsolete", "colloquial", "informal", "slang", "poetic", "technical"):
        if reg in tags:
            return reg.capitalize()
    return None


def detect_kaikki_gender(entry: dict[str, Any]) -> str | None:
    tags = set()
    for ht in entry.get("head_templates") or []:
        args = ht.get("args") or {}
        g = str(args.get("2") or args.get("g") or "").lower()
        if g in ("m", "m-s", "m-p"):
            return "masculine"
        if g in ("f", "f-s", "f-p"):
            return "feminine"
    for frm in entry.get("forms") or []:
        ftags = frm.get("tags") or []
        if "canonical" in ftags:
            if "masculine" in ftags:
                return "masculine"
            if "feminine" in ftags:
                return "feminine"
    for t in entry.get("tags") or []:
        if t in ("masculine", "feminine"):
            return t
    return None


def safe_strip_definite_al(hw: str, root_letters: list[str] | None = None) -> str | None:
    """Safely strips leading الـ ONLY when it is clearly a definite article and not root-initial ل."""
    t = strip_tashkeel(hw)
    if len(t) < 4 or not t.startswith("ال"):
        return None
    if root_letters and root_letters[0] == "ل":
        return None
    # Strip leading ا + ل + optional fatha/sukun from vocalized headword
    m = re.match(r"^ا[\u064E\u0650]?لْ?([\u0621-\u064A].*)$", hw.strip())
    if not m:
        return None
    stripped = m.group(1)
    # Remove initial shadda if sun letter
    stripped = re.sub(r"^([\u0621-\u064A])\u0651", r"\1", stripped)
    return nfc(stripped)


def load_pwn3_glosses(dict_dir: Path) -> dict[str, str]:
    synset_glosses: dict[str, str] = {}
    files = [("data.noun", "n"), ("data.verb", "v"), ("data.adj", "a"), ("data.adv", "r")]
    for fname, pos_ch in files:
        fpath = dict_dir / fname
        if not fpath.exists():
            continue
        with open(fpath, "r", encoding="latin-1") as f:
            for line in f:
                if line.startswith("  ") or not line.strip() or "|" not in line:
                    continue
                head, gloss = line.split("|", 1)
                offset = head[:8].strip()
                g_clean = WHITESPACE_RE.sub(" ", gloss).strip()
                if offset and g_clean:
                    synset_glosses[f"{offset}-{pos_ch}"] = g_clean
                    if pos_ch == "a":
                        synset_glosses[f"{offset}-s"] = g_clean
    return synset_glosses


def load_freq_map(zip_path: Path, max_rows: int = 250_000) -> dict[str, int]:
    freq: dict[str, int] = {}
    if not zip_path.exists():
        return freq
    with zipfile.ZipFile(zip_path) as z:
        names = [n for n in z.namelist() if n.endswith(".tsv") and not n.startswith("__MACOSX")]
        if not names:
            return freq
        with z.open(names[0]) as f:
            for i, raw_line in enumerate(f):
                if i >= max_rows:
                    break
                parts = raw_line.decode("utf-8", errors="ignore").rstrip("\n").split("\t")
                if len(parts) >= 2:
                    w = normalize_arabic_search(parts[0])
                    try:
                        c = int(parts[1])
                    except ValueError:
                        continue
                    if w and c > freq.get(w, 0):
                        freq[w] = c
    return freq


def load_baseline_v060(
    baseline_dir: Path,
    stats: dict[str, int],
) -> tuple[list[dict[str, Any]], dict[tuple[str, str], dict[str, Any]], dict[str, list[dict[str, Any]]]]:
    """
    Loads all 60,060 entries + word_forms + senses_ext + entry_extensions from v0.6.0 baseline
    without deleting, replacing, or rewriting existing records.
    """
    core_gz = baseline_dir / "lexica_arabic_core.db.gz"
    ext_gz = baseline_dir / "lexica_arabic_extended.db.gz"
    if not core_gz.exists() or not ext_gz.exists():
        raise FileNotFoundError(f"Baseline v0.6.0 packs not found in {baseline_dir}")

    baseline_buckets: list[dict[str, Any]] = []
    all_keys: dict[tuple[str, str], dict[str, Any]] = {}
    unvoc_to_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)

    with tempfile.NamedTemporaryFile(suffix=".core.db") as tf_core, tempfile.NamedTemporaryFile(suffix=".ext.db") as tf_ext:
        with gzip.open(core_gz, "rb") as gz_in:
            while chunk := gz_in.read(1024 * 1024):
                tf_core.write(chunk)
        tf_core.flush()

        with gzip.open(ext_gz, "rb") as gz_in:
            while chunk := gz_in.read(1024 * 1024):
                tf_ext.write(chunk)
        tf_ext.flush()

        c_conn = sqlite3.connect(tf_core.name)
        e_conn = sqlite3.connect(tf_ext.name)

        # Load word_forms grouped by entry_id
        wf_by_id: dict[int, list[str]] = defaultdict(list)
        for eid, frm in c_conn.execute("SELECT entry_id, form FROM word_forms ORDER BY id ASC"):
            wf_by_id[eid].append(nfc(frm))

        # Load senses_ext grouped by entry_id
        senses_by_id: dict[int, list[tuple[Any, ...]]] = defaultdict(list)
        for row in e_conn.execute(
            "SELECT entry_id, source_id, definition_ar, definition_en, definition_type, verification_status, examples, synonyms, antonyms "
            "FROM senses_ext ORDER BY entry_id ASC, sense_number ASC, id ASC"
        ):
            eid, s_src, d_ar, d_en, d_type, verif, ex_j, syn_j, ant_j = row
            try:
                exs = json.loads(ex_j) if ex_j else []
            except Exception:
                exs = []
            try:
                syns = json.loads(syn_j) if syn_j else []
            except Exception:
                syns = []
            try:
                ants = json.loads(ant_j) if ant_j else []
            except Exception:
                ants = []
            senses_by_id[eid].append((s_src, d_ar, d_en, d_type, verif, exs, syns, ants, True))

        # Load entry_extensions keyed by entry_id
        ext_by_id: dict[int, tuple[Any, ...]] = {}
        for row in e_conn.execute(
            "SELECT entry_id, all_ipas, etymology, audio_refs, conflict_notes, root, morphological_pattern, root_provenance FROM entry_extensions"
        ):
            ext_by_id[row[0]] = row[1:]

        rows = c_conn.execute(
            """
            SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
                   e.script_variant, e.script_variant_norm, p.name AS pos_name,
                   e.primary_ipa, e.audio_file, e.dialect,
                   e.definition_ar, e.definition_en, e.primary_definition,
                   e.definition_type, e.verification_status, e.has_conflict, e.source_id
            FROM entries e
            JOIN parts_of_speech p ON p.id = e.pos_id
            ORDER BY e.id ASC
            """
        ).fetchall()

        for row in rows:
            (
                eid, hw, hw_l, hw_norm, sv, sv_norm, pos_name,
                primary_ipa, audio_file, dialect, def_ar, def_en, primary_def,
                def_type, verif_status, has_conflict, source_id
            ) = row

            ext_row = ext_by_id.get(eid)
            all_ipas = []
            etym = None
            audio_refs = []
            root = None
            morph_pattern = None
            root_prov = None
            if ext_row:
                try:
                    all_ipas = json.loads(ext_row[0]) if ext_row[0] else []
                except Exception:
                    all_ipas = []
                etym = ext_row[1]
                try:
                    audio_refs = json.loads(ext_row[2]) if ext_row[2] else []
                except Exception:
                    audio_refs = []
                root = ext_row[4]
                morph_pattern = ext_row[5]
                root_prov = ext_row[6]

            hw_clean = nfc(hw)
            pos_clean = pos_name.strip().lower()[:40] or "noun"
            bucket = {
                "locked_id": eid,
                "is_baseline": True,
                "headword": hw_clean,
                "pos": pos_clean,
                "locked_source_id": source_id,
                "locked_primary_def": primary_def,
                "locked_def_en": def_en,
                "locked_def_ar": def_ar,
                "locked_def_type": def_type,
                "locked_verif_status": verif_status,
                "locked_has_conflict": has_conflict,
                "locked_script_variant": sv,
                "primary_ipa": primary_ipa,
                "all_ipas": all_ipas,
                "audio_refs": audio_refs,
                "dialect": dialect or "Modern Standard Arabic (MSA)",
                "register_label": "Classical" if dialect == "Classical Arabic" else None,
                "gender_or_class": None,
                "script_variant": sv,
                "transliteration": None,
                "forms": wf_by_id.get(eid, []),
                "synonyms": [],
                "antonyms": [],
                "related_words": [],
                "derived_words": [],
                "conjugations": [],
                "etymology": etym,
                "root": root,
                "root_provenance": root_prov,
                "morph_pattern": morph_pattern,
                "senses": senses_by_id.get(eid, []),
                "source_ids": {source_id},
            }
            baseline_buckets.append(bucket)
            k = (hw_clean, pos_clean)
            if k not in all_keys:
                all_keys[k] = bucket
            unvoc = strip_tashkeel(hw_clean)
            unvoc_to_buckets[unvoc].append(bucket)

        c_conn.close()
        e_conn.close()

    stats["baseline_preserved_entries"] = len(baseline_buckets)
    return baseline_buckets, all_keys, unvoc_to_buckets


def main() -> None:
    parser = argparse.ArgumentParser(description="Build LEXICA Assignment 034 Expanded Arabic Schema v4 Packs")
    parser.add_argument("--sources-dir", default="/tmp/arabic_sources_034")
    parser.add_argument("--baseline-dir", default=".")
    parser.add_argument("--out-dir", default=".")
    args = parser.parse_args()

    t_start = time.perf_counter()
    sdir = Path(args.sources_dir)
    baseline_dir = Path(args.baseline_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    core_db = out_dir / "lexica_arabic_core.db"
    ext_db = out_dir / "lexica_arabic_extended.db"
    core_gz = out_dir / "lexica_arabic_core.db.gz"
    ext_gz = out_dir / "lexica_arabic_extended.db.gz"
    manifest_path = out_dir / "arabic_pack_manifest.json"
    audit_path = out_dir / "docs/assignment-034/arabic_core_audit_report.json"
    audit_path.parent.mkdir(parents=True, exist_ok=True)

    stats: dict[str, int] = defaultdict(int)

    # ------------------------------------------------------------------
    # Phase A: Preserve all 60,060 v0.6.0 baseline records intact
    # ------------------------------------------------------------------
    print("[0/9] Loading & locking v0.6.0 baseline (60,060 entries, IDs 1..60060)...")
    baseline_buckets, all_keys, unvoc_to_buckets = load_baseline_v060(baseline_dir, stats)
    print(f"   -> Baseline locked: {len(baseline_buckets):,} entries (exact IDs 1..{baseline_buckets[-1]['locked_id']})")

    def ensure_bucket(hw: str, pos: str, dialect: str = "Modern Standard Arabic (MSA)") -> dict[str, Any]:
        hw_clean = nfc(hw.strip())
        pos_clean = pos.strip().lower()[:40] or "noun"
        k = (hw_clean, pos_clean)
        if k not in all_keys:
            b = {
                "locked_id": None,
                "is_baseline": False,
                "headword": hw_clean,
                "pos": pos_clean,
                "primary_ipa": None,
                "all_ipas": [],
                "audio_refs": [],
                "dialect": dialect,
                "register_label": None,
                "gender_or_class": None,
                "script_variant": None,
                "transliteration": None,
                "forms": [],
                "synonyms": [],
                "antonyms": [],
                "related_words": [],
                "derived_words": [],
                "conjugations": [],
                "etymology": None,
                "root": None,
                "root_provenance": None,
                "morph_pattern": None,
                "senses": [],  # (src_id, def_ar, def_en, def_type, verif_status, examples, syns, ants, is_baseline_sense)
                "source_ids": set(),
            }
            all_keys[k] = b
            unvoc = strip_tashkeel(hw_clean)
            unvoc_to_buckets[unvoc].append(b)
        return all_keys[k]

    # ------------------------------------------------------------------
    # Load Wikidata slimmed dump + P5137 QID labels first (also used by arwikt L-ID bridge!)
    # ------------------------------------------------------------------
    print("[1/9] Indexing Wikidata Arabic Lexemes (CC0 1.0) & P5137 concept labels...")
    p5137_labels: dict[str, dict[str, str]] = {}
    p5137_path = sdir / "wikidata/p5137_labels.json"
    if p5137_path.exists():
        p5137_labels = json.loads(p5137_path.read_text(encoding="utf-8"))

    wd_by_lid: dict[str, dict[str, Any]] = {}
    wd_roots_by_lemma: dict[str, str] = {}
    wd_slim_path = sdir / "wikidata/ar_lexemes_slim.jsonl"
    if wd_slim_path.exists():
        with open(wd_slim_path, "r", encoding="utf-8") as f:
            for line in f:
                stats["wikidata_raw_records"] += 1
                obj = json.loads(line)
                lid = obj.get("id")
                if lid:
                    wd_by_lid[lid] = obj
                pos_raw = (obj.get("pos") or "noun").lower()
                pos = WIKIDATA_POS_MAP.get(pos_raw, "noun")
                if pos == "root":
                    continue
                lang_name = obj.get("lang") or "Arabic"
                dialect = "Modern Standard Arabic (MSA)" if lang_name in ("Arabic", "Modern Standard Arabic") else lang_name

                lemmas = [nfc(l.strip()) for l in (obj.get("lemmas") or []) if is_valid_arabic_headword(l)]
                if not lemmas:
                    continue
                primary_hw = lemmas[0]
                root = None
                for rt_raw in obj.get("roots") or []:
                    rt_norm = normalize_root_str(rt_raw)
                    if rt_norm:
                        root = rt_norm
                        wd_roots_by_lemma[primary_hw] = rt_norm
                        break

                senses_parsed = []
                for s in obj.get("senses") or []:
                    ar_g = clean_wikitext_strict(s.get("ar") or "") if s.get("ar") else ""
                    en_g = clean_english_def_strict(s.get("en") or "")
                    if not ar_g or not is_genuine_arabic_def(ar_g):
                        ar_g = ""
                    # Resolve P5137 concept glosses if direct gloss missing
                    for qid in s.get("p5137") or []:
                        qinfo = p5137_labels.get(qid)
                        if not qinfo:
                            continue
                        if not ar_g:
                            cand_ar = qinfo.get("ar_desc") or qinfo.get("ar_label") or ""
                            if cand_ar and is_genuine_arabic_def(cand_ar) and normalize_arabic_search(cand_ar) != normalize_arabic_search(primary_hw):
                                ar_g = nfc(cand_ar.strip())
                        if not en_g:
                            cand_en = qinfo.get("en_desc") or qinfo.get("en_label") or ""
                            if cand_en and not is_placeholder_or_bad_def(cand_en):
                                en_g = cand_en.strip()
                    if ar_g or en_g:
                        senses_parsed.append((ar_g or None, en_g or None))

                if not senses_parsed:
                    continue

                b = ensure_bucket(primary_hw, pos, dialect)
                b["source_ids"].add(3)
                if root and not b["root"]:
                    b["root"] = root
                    b["root_provenance"] = "wikidata-q13955 (P5920)"
                for alt_hw in lemmas[1:]:
                    b["forms"].append(alt_hw)
                for frm in (obj.get("forms") or [])[:24]:
                    fv = nfc((frm.get("v") or "").strip())
                    if is_valid_arabic_headword(fv) and fv != primary_hw:
                        b["forms"].append(fv)
                for d_ar, d_en in senses_parsed[:4]:
                    dtype = "bilingual_explanation" if (d_ar and d_en) else ("arabic_monolingual_definition" if d_ar else "english_gloss")
                    b["senses"].append((3, d_ar, d_en, dtype, "community_reviewed", [], [], [], False))
                    stats["wikidata_accepted_senses"] += 1
    print(f"   -> Wikidata accepted senses: {stats['wikidata_accepted_senses']:,} (indexed {len(wd_by_lid):,} L-IDs)")

    # ------------------------------------------------------------------
    # Phase B2: Arabic Wiktionary (ar.wiktionary.org) — expanded headers + inflections
    # ------------------------------------------------------------------
    print("[2/9] Loading expanded Arabic Wiktionary (ar.wiktionary.org)...")
    arwikt_xml = sdir / "arwikt/arwiktionary-latest-pages-articles.xml.bz2"
    arwikt_deferred_verb_forms: list[tuple[str, str | None, str | None]] = []  # (surface_form, root, weight)
    if arwikt_xml.exists():
        with bz2.open(arwikt_xml, "rb") as f:
            for _ev, elem in ET.iterparse(f, events=("end",)):
                if elem.tag.endswith("page"):
                    if elem.findtext("./{*}ns") == "0":
                        title = nfc((elem.findtext("./{*}title") or "").strip())
                        text = elem.findtext("./{*}revision/{*}text") or ""
                        # Collect {{صيغة فعل}} inflections fast
                        if "{{صيغة فعل" in text and is_valid_arabic_headword(title):
                            m_rt = re.search(r"جذر\s*=\s*([^\|\}\n]+)", text)
                            m_wt = re.search(r"وزن\s*=\s*([^\|\}\n]+)", text)
                            rt_norm = normalize_root_str(m_rt.group(1)) if m_rt else None
                            wt_val = m_wt.group(1).strip() if m_wt else None
                            arwikt_deferred_verb_forms.append((title, rt_norm, wt_val))
                        elif (
                            is_valid_arabic_headword(title)
                            and not title.startswith(("الكلمات التي", "فهرس", "ملحق:"))
                            and (
                                "{{اللغة|عربية}}" in text
                                or "== العربية ==" in text
                                or "==عربية==" in text
                                or "{{عربية}}" in text
                                or "[[عربية]]" in text
                                or "[[عَرَبِيَّة]]" in text
                                or "{{صندوق معلومات" in text
                            )
                        ):
                            stats["arwikt_raw_pages"] += 1
                            defs: list[str] = []
                            examples: list[dict[str, str]] = []
                            forms: list[str] = []
                            en_trans: list[str] = []

                            for l_raw in text.splitlines():
                                l = l_raw.strip()
                                if l.startswith("#:"):
                                    ex_c = clean_wikitext_strict(l[2:])
                                    if is_genuine_arabic_def(ex_c) and len(ex_c) <= 220:
                                        examples.append({"sourceText": ex_c, "targetText": "", "attribution": "ar.wiktionary.org (CC BY-SA 4.0)"})
                                elif l.startswith("#") and not l.startswith("#*"):
                                    raw_d = l[1:].strip()
                                    for m_ex in re.findall(r"\{\{مض\|([^}]+)\}\}", raw_d):
                                        ex_c = clean_wikitext_strict(m_ex)
                                        if is_genuine_arabic_def(ex_c):
                                            examples.append({"sourceText": ex_c, "targetText": "", "attribution": "ar.wiktionary.org (CC BY-SA 4.0)"})
                                    cleaned = clean_wikitext_strict(raw_d)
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
                                    prose = clean_wikitext_strict(m.group(1))
                                    title_norm = normalize_arabic_search(title)
                                    prose_norm = normalize_arabic_search(prose)
                                    stripped_echo = prose_norm[len(title_norm):].strip(" :؛،.-()") if prose_norm.startswith(title_norm) else prose_norm
                                    if is_genuine_arabic_def(prose) and len(stripped_echo) >= 8 and prose_norm != title_norm:
                                        defs.append(prose[:500])

                            # Extract English translations ({{ت+|en|word}} / {{ت|en|word}})
                            for m_en in re.findall(r"\{\{ت\+?\|en\|([^}|]+)", text):
                                c_en = clean_english_def_strict(m_en)
                                if c_en and c_en not in en_trans:
                                    en_trans.append(c_en)

                            # Extract Wikidata Lexeme ID if present ({{معجمية|L123}} or {{صندوق معلومات فعل|L123}})
                            wd_ar_defs: list[str] = []
                            wd_en_defs: list[str] = []
                            m_lid = re.search(r"\{\{(?:معجمية|صندوق معلومات[^}|]*)\|(L\d+)", text)
                            if m_lid and m_lid.group(1) in wd_by_lid:
                                w_obj = wd_by_lid[m_lid.group(1)]
                                for ws in w_obj.get("senses") or []:
                                    if ws.get("ar") and is_genuine_arabic_def(ws["ar"]):
                                        wd_ar_defs.append(nfc(ws["ar"]))
                                    if ws.get("en"):
                                        ce = clean_english_def_strict(ws["en"])
                                        if ce:
                                            wd_en_defs.append(ce)

                            # Extract root & morphological pattern
                            root = None
                            morph_pat = None
                            m_tasrif = re.search(r"\{\{تصريف\|([^}]+)\}\}", text)
                            if m_tasrif:
                                t_body = m_tasrif.group(1)
                                mr = re.search(r"جذر\s*=\s*([^|\n]+)", t_body)
                                mw = re.search(r"وزن\s*=\s*([^|\n]+)", t_body)
                                if mr:
                                    root = normalize_root_str(mr.group(1))
                                if mw:
                                    morph_pat = nfc(mw.group(1).strip())[:60]

                            if not root:
                                m_root = re.search(r"\{\{(?:تص-قطع|جذر)\|([^}]+)\}\}", text)
                                if m_root:
                                    parts = [p.strip() for p in m_root.group(1).split("|")]
                                    if len(parts) >= 3:
                                        root = normalize_root_str("".join(parts[:3]))
                                    for p_form in parts[3:]:
                                        pf = clean_wikitext_strict(p_form)
                                        if pf and pf != "-" and is_valid_arabic_headword(pf):
                                            forms.append(pf)

                            if not root:
                                m_cat_root = re.search(
                                    r"(?:\{\{|\[\[[:]*تصنيف:|جذر=)([\u0621-\u064A]\s+[\u0621-\u064A]\s+[\u0621-\u064A](?:\s+[\u0621-\u064A])?)",
                                    text,
                                )
                                if m_cat_root:
                                    root = normalize_root_str(m_cat_root.group(1))

                            if not morph_pat:
                                for tmpl_k, pat_label in ARWIKT_WEIGHT_TEMPLATES.items():
                                    if f"{{{{{tmpl_k}" in text:
                                        morph_pat = pat_label
                                        break

                            all_defs_ar = list(dict.fromkeys(defs + wd_ar_defs))
                            all_defs_en = list(dict.fromkeys(en_trans + wd_en_defs))
                            if not all_defs_ar and not all_defs_en:
                                continue

                            pos = "noun"
                            for ar_p, en_p in ARWIKT_POS_MAP.items():
                                if f"{{{{{ar_p}" in text or f"== {ar_p} ==" in text:
                                    pos = en_p
                                    break
                            if "{{صندوق معلومات فعل" in text:
                                pos = "verb"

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

                            b = ensure_bucket(title, pos, detect_arwikt_dialect(text))
                            b["source_ids"].add(1)
                            b["forms"].extend(forms[:12])
                            b["synonyms"].extend(syns[:8])
                            b["antonyms"].extend(ants[:6])
                            if root and not b["root"]:
                                b["root"] = root
                                b["root_provenance"] = "arwiktionary (template-verified)"
                            if morph_pat and not b["morph_pattern"]:
                                b["morph_pattern"] = morph_pat

                            if all_defs_ar:
                                joined_en = "; ".join(all_defs_en[:3]) if all_defs_en else None
                                for idx_d, d_ar in enumerate(all_defs_ar[:6]):
                                    dtype = "bilingual_explanation" if (idx_d == 0 and joined_en) else "arabic_monolingual_definition"
                                    b["senses"].append((
                                        1, d_ar, joined_en if idx_d == 0 else None, dtype, "community_reviewed",
                                        examples[:4] if idx_d == 0 else [], syns[:6] if idx_d == 0 else [], ants[:4] if idx_d == 0 else [], False
                                    ))
                            else:
                                for idx_e, d_en in enumerate(all_defs_en[:3]):
                                    b["senses"].append((
                                        1, None, d_en, "english_gloss", "community_reviewed",
                                        examples[:4] if idx_e == 0 else [], syns[:6] if idx_e == 0 else [], ants[:4] if idx_e == 0 else [], False
                                    ))
                            stats["arwikt_accepted_entries"] += 1
                    elem.clear()
    print(f"   -> arwiktionary entries: {stats['arwikt_accepted_entries']:,}, verb inflection pages: {len(arwikt_deferred_verb_forms):,}")

    # ------------------------------------------------------------------
    # Phase B3: Kaikki Main + Non-verb lexical form_of + 7 Dialect JSONLs
    # ------------------------------------------------------------------
    print("[3/9] Loading Kaikki Arabic Main + Lexical Participles/Plurals + 7 Dialects...")
    kaikki_deferred_inflections: list[tuple[str, str, str]] = []
    kaikki_files: list[tuple[Path, int, str]] = [
        (sdir / "kaikki/kaikki.org-dictionary-Arabic.jsonl", 2, "Modern Standard Arabic (MSA)"),
        (sdir / "kaikki/egyptian.jsonl", 11, "Egyptian Arabic"),
        (sdir / "kaikki/moroccan.jsonl", 11, "Moroccan Arabic"),
        (sdir / "kaikki/south_levantine.jsonl", 11, "South Levantine Arabic"),
        (sdir / "kaikki/north_levantine.jsonl", 11, "North Levantine Arabic"),
        (sdir / "kaikki/gulf.jsonl", 11, "Gulf Arabic"),
        (sdir / "kaikki/hijazi.jsonl", 11, "Hijazi Arabic"),
        (sdir / "kaikki/tunisian.jsonl", 11, "Tunisian Arabic"),
    ]
    LEXICAL_FORM_OF_POS = {"noun", "adj", "name", "adv", "pron", "num", "prep", "phrase", "intj", "particle", "conj", "abbrev"}

    for kpath, src_id, default_dialect in kaikki_files:
        if not kpath.exists():
            continue
        with open(kpath, "r", encoding="utf-8") as f:
            for line in f:
                stats["kaikki_raw_records"] += 1
                d = json.loads(line)
                word = nfc((d.get("word") or "").strip())
                pos = (d.get("pos") or "noun").strip().lower()
                senses = d.get("senses") or []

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

                gloss_items: list[tuple[str, list[dict[str, str]], list[str], list[str]]] = []
                parent_refs: list[str] = []
                has_lexical_sense = False
                has_lexical_form_of_gloss = False

                for s in senses:
                    stags = s.get("tags") or []
                    if s.get("form_of"):
                        for fo in s.get("form_of") or []:
                            fw = nfc((fo.get("word") or "").strip())
                            if is_valid_arabic_headword(fw):
                                parent_refs.append(fw)
                    elif "form-of" not in stags and "alt-of" not in stags and "no-gloss" not in stags:
                        has_lexical_sense = True
                    elif "form-of" not in stags and "alt-of" not in stags and s.get("glosses"):
                        has_lexical_sense = True

                    if "no-gloss" in stags:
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
                        cg = clean_english_def_strict(g)
                        if cg:
                            gloss_items.append((cg, exs, syns, ants))
                            # Keep non-verb form_of entries if they carry real lexical meaning beyond "plural of X"
                            if pos in LEXICAL_FORM_OF_POS and not PURE_GRAMMAR_STUB_RE.match(cg):
                                has_lexical_form_of_gloss = True

                # Accept if true lexical sense OR non-verb form_of carrying real lexical gloss
                accept_entry = bool(gloss_items) and (has_lexical_sense or has_lexical_form_of_gloss)
                if not accept_entry:
                    if parent_refs and is_valid_arabic_headword(canonical_hw):
                        for pr in parent_refs[:2]:
                            kaikki_deferred_inflections.append((canonical_hw, pr, pos))
                            if word != canonical_hw and is_valid_arabic_headword(word):
                                kaikki_deferred_inflections.append((word, pr, pos))
                    else:
                        stats["kaikki_skipped_nogloss"] += 1
                    continue

                if not is_valid_arabic_headword(canonical_hw):
                    stats["kaikki_rejected_invalid_hw"] += 1
                    continue

                dialect = detect_kaikki_dialect(d, default_dialect)
                b = ensure_bucket(canonical_hw, pos, dialect)
                b["source_ids"].add(src_id)
                if word != canonical_hw and is_valid_arabic_headword(word):
                    b["forms"].append(word)
                    if not b["script_variant"]:
                        b["script_variant"] = word
                if romanization and not b["transliteration"]:
                    b["transliteration"] = romanization
                b["forms"].extend(entry_forms[:16])

                if not b["register_label"]:
                    b["register_label"] = detect_kaikki_register(d)
                if not b["gender_or_class"]:
                    b["gender_or_class"] = detect_kaikki_gender(d)

                for snd in d.get("sounds") or []:
                    if snd.get("ipa"):
                        ipa_val = snd["ipa"].strip()
                        if not b["primary_ipa"]:
                            b["primary_ipa"] = ipa_val
                        b["all_ipas"].append({"ipa": ipa_val, "tags": snd.get("tags") or []})
                    if snd.get("audio"):
                        b["audio_refs"].append({"file": snd["audio"], "source": "Wikimedia Commons"})

                if not b["etymology"] and d.get("etymology_text"):
                    b["etymology"] = WHITESPACE_RE.sub(" ", d["etymology_text"]).strip()[:400]

                # Root & morphological pattern from templates
                for tmpl in d.get("etymology_templates") or []:
                    tname = tmpl.get("name") or ""
                    args_d = tmpl.get("args") or {}
                    if not b["root"] and tname in ("ar-root", "ar-root-box"):
                        r_str = args_d.get("1") or " ".join(str(args_d.get(str(i), "")) for i in range(1, 6))
                        rn = normalize_root_str(r_str)
                        if rn:
                            b["root"] = rn
                            b["root_provenance"] = "kaikki-en-wikt-ar (ar-root template)"
                    if not b["morph_pattern"]:
                        if tname == "ar-pattern":
                            pat = args_d.get("1") or args_d.get("2")
                            if pat and ARABIC_SCRIPT_RE.search(str(pat)):
                                b["morph_pattern"] = nfc(str(pat).strip())[:60]
                        elif tname in ("ar-verb", "ar-conj"):
                            fnum = str(args_d.get("1") or args_d.get("form") or "").strip()
                            if fnum in AR_FORM_NAMES:
                                b["morph_pattern"] = AR_FORM_NAMES[fnum]
                if not b["morph_pattern"] and pos == "verb":
                    for ht in d.get("head_templates") or []:
                        if ht.get("name") == "ar-verb":
                            fnum = str((ht.get("args") or {}).get("1") or "").strip()
                            if fnum in AR_FORM_NAMES:
                                b["morph_pattern"] = AR_FORM_NAMES[fnum]
                                break

                for rel in d.get("related") or []:
                    rw = nfc((rel.get("word") or "").strip())
                    if is_valid_arabic_headword(rw) and len(b["related_words"]) < 10:
                        b["related_words"].append(rw)
                for der in d.get("derived") or []:
                    dw = nfc((der.get("word") or "").strip())
                    if is_valid_arabic_headword(dw) and len(b["derived_words"]) < 12:
                        b["derived_words"].append(dw)

                for idx_g, (g_en, exs, syns, ants) in enumerate(gloss_items[:4]):
                    b["senses"].append((
                        src_id, None, g_en, "english_gloss", "community_reviewed",
                        exs if idx_g == 0 else [], syns if idx_g == 0 else [], ants if idx_g == 0 else [], False
                    ))
                stats["kaikki_accepted_lemmas"] += 1
    print(f"   -> Kaikki accepted: {stats['kaikki_accepted_lemmas']:,}, deferred inflections: {len(kaikki_deferred_inflections):,}")

    # ------------------------------------------------------------------
    # Phase B4: Open Multilingual WordNet Arabic v2 + Princeton WN 3.0
    # ------------------------------------------------------------------
    print("[4/9] Loading OMW Arabic v2 + Princeton WordNet 3.0...")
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
            b["source_ids"].add(4)
            if not b["root"] and syn_id in omw_syn_roots:
                b["root"] = omw_syn_roots[syn_id]
                b["root_provenance"] = "omw-arb (arb:lemma:root)"
            b["senses"].append((4, None, gloss_txt[:360], "english_gloss", "community_reviewed", [], [], [], False))
            stats["omw_accepted_senses"] += 1
    print(f"   -> OMW senses: {stats['omw_accepted_senses']:,}")

    # ------------------------------------------------------------------
    # Phase B5: CAMeL Lab camel_morph (MSA Nouns, MSA Verbs PV/IV/CV, EGY Verbs) & Gahwa v1.1
    # ------------------------------------------------------------------
    print("[5/9] Loading CAMeL Lab Lexicons (MSA Nouns, MSA Verbs, EGY Verbs, Gahwa Gulf Arabic)...")
    # Index MSA Verb IV & CV forms by Buckwalter LEMMA to build real verb conjugation tables
    msa_verb_iv: dict[str, str] = {}
    msa_verb_cv: dict[str, str] = {}
    for kind, dest in [
        ("MSA-Verb-LEX-IV.csv", msa_verb_iv),
        ("MSA-Verb-LEX-CV.csv", msa_verb_cv),
    ]:
        p_csv = sdir / "camel/camel_morph/official_releases/lrec-coling2024_release/data/camel-morph-msa/camel_morph_msa" / kind
        if p_csv.exists():
            with open(p_csv, encoding="utf-8") as f:
                for row in csv.DictReader(f):
                    lm = row.get("LEMMA", "").strip()
                    frm = row.get("FORM", "").strip()
                    if lm and frm and lm not in dest:
                        ar_f = decode_buckwalter(frm)
                        if is_valid_arabic_headword(ar_f):
                            dest[lm] = ar_f

    def clean_camel_gloss(raw_g: str) -> str | None:
        if not raw_g:
            return None
        g = re.sub(r"_?\[(?:CALIMA|SAMA|QALB|CAMEL)\]", "", raw_g, flags=re.I)
        g = g.replace("_", " ").replace(";", "; ")
        g = WHITESPACE_RE.sub(" ", g).strip(" ;,.-")
        if not g or len(g) < 2 or is_placeholder_or_bad_def(g):
            return None
        # Skip raw internal tags
        if re.match(r"^(?:NOM|VERB|ADJ|PROP)_", g):
            return None
        return g[:360]

    camel_csv_configs = [
        (sdir / "camel/camel_morph/official_releases/lrec-coling2024_release/data/camel-morph-msa/camel_morph_msa/MSA-Noun-LEX.csv", 8, "Modern Standard Arabic (MSA)", "noun"),
        (sdir / "camel/camel_morph/official_releases/lrec-coling2024_release/data/camel-morph-msa/msa_safiyr/MSA-Noun-LEX.csv", 8, "Modern Standard Arabic (MSA)", "noun"),
        (sdir / "camel/camel_morph/official_releases/lrec-coling2024_release/data/camel-morph-msa/camel_morph_msa/MSA-Verb-LEX-PV.csv", 8, "Modern Standard Arabic (MSA)", "verb"),
        (sdir / "camel/camel_morph/official_releases/sigmorphon2022_release/data/camel-morph-egy/egy_cam_ready_sigmorphon2022/EGY-Verb-LEX-PV.csv", 10, "Egyptian Arabic", "verb"),
    ]
    for csv_path, src_id, dialect_name, default_pos in camel_csv_configs:
        if not csv_path.exists():
            continue
        with open(csv_path, encoding="utf-8") as f:
            for row in csv.DictReader(f):
                raw_lemma = (row.get("LEMMA") or "").strip()
                if not raw_lemma or raw_lemma == "NO_LEMMA" or "Backoff" in raw_lemma:
                    continue
                hw = decode_buckwalter(raw_lemma)
                if not is_valid_arabic_headword(hw):
                    continue
                gloss = clean_camel_gloss(row.get("GLOSS") or "")
                if not gloss:
                    continue

                feat = row.get("FEAT") or ""
                pos = default_pos
                if row.get("NOUN_VS_ADJ") == "ADJ" or "pos:adj" in feat:
                    pos = "adj"
                elif "pos:noun_prop" in feat or "prop" in (row.get("POS") or "").lower():
                    pos = "name"

                b = ensure_bucket(hw, pos, dialect_name)
                b["source_ids"].add(src_id)

                # Decode Buckwalter root (>.k.l -> أ ك ل)
                raw_root = (row.get("ROOT") or "").strip()
                if raw_root and raw_root not in ("NTWS", "NONE"):
                    rt_ar = decode_buckwalter(raw_root.replace(".", ""))
                    rt_norm = normalize_root_str(rt_ar)
                    if rt_norm and not b["root"]:
                        b["root"] = rt_norm
                        b["root_provenance"] = "CAMeL-Morph (MIT)"

                # Decode morphological pattern
                if not b["morph_pattern"]:
                    pat_raw = (row.get("PATTERN_ABSTRACT") or row.get("PATTERN") or "").strip()
                    pat_ar = decode_buckwalter_pattern(pat_raw)
                    if pat_ar:
                        b["morph_pattern"] = pat_ar

                # Gender from FEAT
                if not b["gender_or_class"]:
                    if "gen:m" in feat:
                        b["gender_or_class"] = "masculine"
                    elif "gen:f" in feat:
                        b["gender_or_class"] = "feminine"

                # Stem / plural forms & Alif Wasla form
                if "{" in raw_lemma:
                    wasla_hw = decode_buckwalter(raw_lemma, keep_wasla=True)
                    if is_valid_arabic_headword(wasla_hw) and wasla_hw != hw:
                        b["forms"].append(wasla_hw)
                raw_form = (row.get("FORM") or "").strip()
                if raw_form:
                    ar_form = decode_buckwalter(raw_form)
                    if is_valid_arabic_headword(ar_form) and ar_form != hw:
                        b["forms"].append(ar_form)

                # Attach PV / IV / CV verb paradigm if MSA verb
                if pos == "verb" and src_id == 8 and not b["conjugations"]:
                    conjs = [{"form": hw, "label": "Past (الماضي)"}]
                    if raw_lemma in msa_verb_iv:
                        iv = msa_verb_iv[raw_lemma]
                        conjs.append({"form": f"يَ{iv}" if not iv.startswith(("أ", "ا", "ي", "ت", "ن")) else iv, "label": "Present stem (المضارع)"})
                    if raw_lemma in msa_verb_cv:
                        conjs.append({"form": msa_verb_cv[raw_lemma], "label": "Imperative (الأمر)"})
                    b["conjugations"] = conjs

                b["senses"].append((src_id, None, gloss, "english_gloss", "community_reviewed", [], [], [], False))
                stats["camel_accepted_senses"] += 1

    # Gahwa v1.1 Gulf Arabic
    gahwa_path = sdir / "camel/Gahwa-v1.1.tsv"
    if gahwa_path.exists():
        with open(gahwa_path, encoding="utf-8") as f:
            reader = csv.DictReader(f, delimiter="\t")
            for row in reader:
                rtype = (row.get("Type") or "").strip().upper()
                hw = nfc((row.get("Lemma") or row.get("Entry") or "").strip())
                surf = nfc((row.get("Entry") or "").strip())
                if not is_valid_arabic_headword(hw):
                    continue
                if rtype == "WORD" and is_valid_arabic_headword(surf) and surf != hw:
                    for b in unvoc_to_buckets.get(strip_tashkeel(hw), [])[:2]:
                        b["forms"].append(surf)
                    continue
                gloss = clean_camel_gloss(row.get("English_Gloss") or "")
                if not gloss:
                    continue
                pos_raw = (row.get("POS") or row.get("CAMeL_POS") or "NOUN").strip().lower()
                pos = {"noun": "noun", "verb": "verb", "adj": "adj", "adv": "adv", "prep": "prep", "pron": "pron", "interj": "intj", "noun_prop": "name", "conj": "conj", "part": "particle", "num": "num"}.get(pos_raw, "noun")
                b = ensure_bucket(hw, pos, "Gulf Arabic")
                b["source_ids"].add(9)
                rt_raw = (row.get("Root") or "").strip()
                if rt_raw and rt_raw != "NTWS":
                    rt_norm = normalize_root_str(rt_raw) or normalize_root_str(decode_buckwalter(rt_raw.replace(".", "")))
                    if rt_norm and not b["root"]:
                        b["root"] = rt_norm
                        b["root_provenance"] = "CAMeL Gahwa v1.1 (MIT)"
                b["senses"].append((9, None, gloss, "english_gloss", "community_reviewed", [], [], [], False))
                stats["gahwa_accepted_senses"] += 1
    print(f"   -> CAMeL Morph senses: {stats['camel_accepted_senses']:,}, Gahwa senses: {stats['gahwa_accepted_senses']:,}")

    # ------------------------------------------------------------------
    # Phase B6: Lane's Arabic-English Lexicon (CC BY-SA 3.0 US)
    # ------------------------------------------------------------------
    print("[6/9] Loading Lane's Arabic-English Lexicon (Perseus/Alpheios CC BY-SA 3.0 US)...")
    lane_dir = sdir / "lane/lan/db/lexica/ara/lan"
    if lane_dir.exists():
        for xml_path in sorted(lane_dir.glob("*.xml")):
            if xml_path.name.startswith("__"):
                continue
            try:
                tree = ET.parse(xml_path)
            except Exception:
                continue
            for div2 in tree.getroot().findall(".//{*}div2"):
                head_el = div2.find("./{*}head")
                raw_root = "".join(head_el.itertext()).strip() if head_el is not None else ""
                root_norm = normalize_root_str(raw_root)
                for ef in div2.findall(".//{*}entryFree"):
                    orths = ["".join(o.itertext()).strip() for o in ef.findall(".//{*}orth")]
                    raw_txt = WHITESPACE_RE.sub(" ", "".join(ef.itertext())).strip()
                    if not orths or not raw_txt:
                        continue
                    # Pick cleanest single/short orth
                    chosen_orth = None
                    for o in orths:
                        o_clean = nfc(o).strip(" :؛،.-")
                        if is_valid_arabic_headword(o_clean) and len(o_clean.split()) <= 2:
                            chosen_orth = o_clean
                            break
                    if not chosen_orth:
                        continue
                    # Clean Alpheios editorial symbols from gloss
                    gloss = raw_txt
                    if gloss.startswith(chosen_orth):
                        gloss = gloss[len(chosen_orth):].strip()
                    gloss = re.sub(r"\s*-[A-Za-z0-9]+-\s*", " ", gloss)
                    gloss = gloss.replace("―", " ").replace("＝", " ").replace("↓", " ")
                    gloss = WHITESPACE_RE.sub(" ", gloss).strip(" :;,.-")
                    if len(gloss) < 8:
                        continue

                    # Detect Arabic Verb Form marker (1 .. 15 at start)
                    pos = "noun"
                    pat = None
                    m_form = re.match(r"^(1[0-5]|[1-9])\s+(.+)$", gloss)
                    if m_form:
                        fnum = m_form.group(1)
                        pos = "verb"
                        pat = AR_FORM_NAMES.get(fnum, f"Form {fnum}")
                        gloss = m_form.group(2).strip()
                    elif chosen_orth.endswith(("ٌ", "ةٌ")) and not gloss.startswith(("To ", "to ")):
                        pos = "noun"

                    # Truncate cleanly at ~380 chars
                    if len(gloss) > 380:
                        cut = gloss[:380].rsplit(" ", 1)[0]
                        gloss = cut + "…"

                    gloss_clean = clean_english_def_strict(gloss)
                    if not gloss_clean or len(gloss_clean) < 8:
                        continue

                    b = ensure_bucket(chosen_orth, pos, "Classical Arabic")
                    b["source_ids"].add(6)
                    if not b["register_label"]:
                        b["register_label"] = "Classical"
                    if root_norm and not b["root"]:
                        b["root"] = root_norm
                        b["root_provenance"] = "Lane's Lexicon (Perseus/Alpheios)"
                    if pat and not b["morph_pattern"]:
                        b["morph_pattern"] = pat
                    b["senses"].append((6, None, gloss_clean, "english_gloss", "community_reviewed", [], [], [], False))
                    stats["lane_accepted_senses"] += 1
    print(f"   -> Lane senses accepted: {stats['lane_accepted_senses']:,}")

    # ------------------------------------------------------------------
    # Phase B7: Arabic Wikisource Classical Lexicons (CC BY-SA 4.0 & GFDL)
    # ------------------------------------------------------------------
    print("[7/9] Loading Arabic Wikisource Classical Lexicons (Mukhtar al-Sihah, al-Misbah al-Munir, Lisan al-Arab)...")
    ws_path = sdir / "wikisource/classical_lexicons.jsonl"
    ws_root_snippets: dict[str, str] = {}
    if ws_path.exists():
        with open(ws_path, "r", encoding="utf-8") as f:
            for line in f:
                obj = json.loads(line)
                title = obj.get("title", "")
                raw_text = obj.get("text", "")
                if not raw_text or "* [[لسان العرب" in raw_text[:200]:
                    continue

                if title.startswith(("المصباح المنير", "مختار الصحاح")):
                    # Split by ==section== or ====section====
                    parts = re.split(r"(={2,5}\s*[^=\n]+?\s*={2,5})", raw_text)
                    for i in range(1, len(parts) - 1, 2):
                        sec_hdr = re.sub(r"[=\s]+", "", parts[i]).strip()
                        sec_body = parts[i + 1].strip()
                        rt_norm = normalize_root_str(sec_hdr)
                        clean_body = clean_wikitext_strict(sec_body)
                        if rt_norm and is_genuine_arabic_def(clean_body) and rt_norm not in ws_root_snippets:
                            ws_root_snippets[rt_norm] = clean_body[:420]

                        # Extract clean parenthesized entries `(كَتَبَ) شرح...` in مختار الصحاح / المصباح
                        chunks = re.split(r"(?:^|(?<=[\.\n]))\s*(?:وَ\s*)?\(([\u0621-\u065F\u0670\u0640]{2,30})\)\s+", clean_body)
                        for j in range(1, len(chunks) - 1, 2):
                            cand_hw = nfc(chunks[j].strip())
                            cand_def = WHITESPACE_RE.sub(" ", chunks[j + 1]).strip(" :؛،.-")
                            if not is_valid_arabic_headword(cand_hw) or not is_genuine_arabic_def(cand_def):
                                continue
                            # Trim definition before next parenthesized entry marker or limit to 340 chars
                            if len(cand_def) > 340:
                                cand_def = cand_def[:340].rsplit(" ", 1)[0] + "…"
                            pos = "noun"
                            if re.search(r"مِنْ بَابِ|يَفْعُلُ|يَفْعِلُ|يَفْعَلُ", cand_def[:80]):
                                pos = "verb"
                            b = ensure_bucket(cand_hw, pos, "Classical Arabic")
                            b["source_ids"].add(7)
                            if not b["register_label"]:
                                b["register_label"] = "Classical"
                            if rt_norm and not b["root"]:
                                b["root"] = rt_norm
                                b["root_provenance"] = f"Wikisource ({title.split('/')[0]})"
                            b["senses"].append((7, cand_def, None, "arabic_monolingual_definition", "community_reviewed", [], [], [], False))
                            stats["wikisource_accepted_senses"] += 1

                            # Safely register article-stripped variant if safe
                            rt_letters = rt_norm.split() if rt_norm else None
                            alt = safe_strip_definite_al(cand_hw, rt_letters)
                            if alt and is_valid_arabic_headword(alt) and alt not in b["forms"]:
                                b["forms"].append(alt)

                elif title.startswith("لسان العرب") and len(raw_text) > 3000:
                    # Extract @root: sections if present
                    secs = re.split(r"(?:^|\n)@([\u0621-\u064A]{2,6})\s*:?", raw_text)
                    for i in range(1, len(secs) - 1, 2):
                        rt_norm = normalize_root_str(secs[i])
                        clean_sec = clean_wikitext_strict(secs[i + 1][:500])
                        if rt_norm and is_genuine_arabic_def(clean_sec) and rt_norm not in ws_root_snippets:
                            ws_root_snippets[rt_norm] = clean_sec[:420]

    print(f"   -> Wikisource Classical senses: {stats['wikisource_accepted_senses']:,}, classical root glosses: {len(ws_root_snippets):,}")

    # ------------------------------------------------------------------
    # Phase B8: Attach Kaikki inflections, arwikt verb forms, Wikidata roots & Tatoeba examples
    # ------------------------------------------------------------------
    print("[8/9] Linking morphological forms, Wikidata P5920 roots, Classical glosses & Tatoeba examples...")
    for (hw_l, _p), b in all_keys.items():
        if not b["root"] and hw_l in wd_roots_by_lemma:
            b["root"] = wd_roots_by_lemma[hw_l]
            b["root_provenance"] = "wikidata-q13955 (P5920)"

    attached_inflections = 0
    for surf, parent, pos in kaikki_deferred_inflections:
        k = (parent, pos)
        if k in all_keys:
            all_keys[k]["forms"].append(surf)
            attached_inflections += 1
        else:
            unvoc_p = strip_tashkeel(parent)
            cands = unvoc_to_buckets.get(unvoc_p, [])
            matched = [bk for bk in cands if bk["pos"] == pos] or cands[:1]
            for bk in matched:
                bk["forms"].append(surf)
                attached_inflections += 1

    # Index verbs by root to attach arwikt 375k {{صيغة فعل}} forms cleanly
    verbs_by_root: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for b in all_keys.values():
        if b["pos"] == "verb" and b["root"]:
            verbs_by_root[b["root"]].append(b)

    attached_verb_forms = 0
    for surf, rt_norm, _wt in arwikt_deferred_verb_forms:
        if rt_norm and rt_norm in verbs_by_root:
            for vb in verbs_by_root[rt_norm][:2]:
                if len(vb["forms"]) < 60:
                    vb["forms"].append(surf)
                    attached_verb_forms += 1
    stats["attached_inflections"] = attached_inflections + attached_verb_forms

    # Tatoeba Arabic-English examples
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
        valid_unvoc_tokens = set(unvoc_to_buckets.keys())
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
    print(f"   -> Attached inflections: {stats['attached_inflections']:,}, Tatoeba token buckets: {len(tatoeba_by_token):,}")

    # ------------------------------------------------------------------
    # Phase C: Rank new entries & partition into Core (>=108k distinct headwords) + Extended (entries_ext)
    # ------------------------------------------------------------------
    print("[9/9] Ranking, partitioning Core (>=100k distinct headwords) + Extended, and writing SQLite v4...")
    msa_freq = load_freq_map(sdir / "camel/MSA_freq_lists.tsv.zip")
    ca_freq = load_freq_map(sdir / "camel/CA_freq_lists.tsv.zip")

    new_records = [b for b in all_keys.values() if not b["is_baseline"] and b["senses"]]

    def rank_new_record(b: dict[str, Any]) -> tuple[float, str, str, str]:
        hw = b["headword"]
        hw_norm = normalize_arabic_search(hw)
        score = 0.0
        has_ar = any(s[1] for s in b["senses"])
        has_en = any(s[2] for s in b["senses"])
        if has_ar and has_en:
            score += 55.0
        elif has_ar:
            score += 35.0
        score += min(len(b["source_ids"]), 5) * 40.0
        f_msa = msa_freq.get(hw_norm, 0)
        f_ca = ca_freq.get(hw_norm, 0)
        if f_msa > 0:
            score += min(120.0, math.log1p(f_msa) * 10.0)
        if f_ca > 0:
            score += min(45.0, math.log1p(f_ca) * 5.0)
        if b["dialect"] == "Modern Standard Arabic (MSA)":
            score += 30.0
        elif b["dialect"] == "Classical Arabic":
            score += 12.0
        if " " not in hw:
            score += 18.0
        if b["root"]:
            score += 10.0
        if b["primary_ipa"]:
            score += 10.0
        if 8 in b["source_ids"] or 2 in b["source_ids"] or 1 in b["source_ids"]:
            score += 15.0
        # Slight penalty for standalone Lane-only obscure classical phrases
        if b["source_ids"] == {6}:
            score -= 10.0
        return (-score, strip_tashkeel(hw), hw, b["pos"])

    new_records.sort(key=rank_new_record)

    core_distinct_hw = {b["headword"] for b in baseline_buckets}
    core_records = list(baseline_buckets)
    ext_only_records: list[dict[str, Any]] = []

    for b in new_records:
        if len(core_distinct_hw) < CORE_TARGET_DISTINCT_HEADWORDS or b["headword"] in core_distinct_hw:
            # Keep matching POS variants of Core headwords in Core too, until Core reaches target
            if len(core_distinct_hw) < CORE_TARGET_DISTINCT_HEADWORDS or b["dialect"] == "Modern Standard Arabic (MSA)":
                if len(core_records) < 118_000:
                    core_records.append(b)
                    core_distinct_hw.add(b["headword"])
                    continue
        ext_only_records.append(b)

    print(f"   -> Core partition: {len(core_records):,} entries ({len(core_distinct_hw):,} distinct headwords)")
    print(f"   -> Extended extra entries_ext: {len(ext_only_records):,} entries")

    for p in [core_db, ext_db, core_gz, ext_gz]:
        if p.exists():
            p.unlink()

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
        CREATE TABLE sources_ext (
            id INTEGER PRIMARY KEY,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            license TEXT NOT NULL,
            attribution_text TEXT NOT NULL,
            source_url TEXT NOT NULL,
            dataset_version TEXT NOT NULL
        );
        CREATE TABLE entries_ext (
            id INTEGER PRIMARY KEY,
            headword TEXT NOT NULL,
            headword_lower TEXT NOT NULL,
            headword_norm TEXT,
            script_variant TEXT,
            script_variant_norm TEXT,
            pos_name TEXT NOT NULL,
            primary_ipa TEXT,
            audio_file TEXT,
            dialect TEXT,
            definition_ar TEXT,
            definition_en TEXT,
            primary_definition TEXT NOT NULL,
            definition_type TEXT NOT NULL,
            verification_status TEXT NOT NULL,
            has_conflict INTEGER NOT NULL DEFAULT 0,
            source_id INTEGER NOT NULL
        );
        CREATE TABLE word_forms_ext (
            id INTEGER PRIMARY KEY,
            entry_id INTEGER NOT NULL,
            form TEXT NOT NULL,
            form_norm TEXT
        );
        CREATE VIRTUAL TABLE entries_ext_fts USING fts5(
            headword,
            definition_ar,
            definition_en,
            primary_definition,
            content='',
            detail=full,
            tokenize = 'unicode61 remove_diacritics 1'
        );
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
            root_provenance TEXT,
            conjugation_json TEXT,
            related_words TEXT,
            derived_words TEXT,
            gender_or_class TEXT,
            register_label TEXT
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
        e_conn.execute("INSERT INTO sources_ext VALUES (?, ?, ?, ?, ?, ?, ?);", s)
    source_lookup = {s[0]: {"code": s[1], "name": s[2], "license": s[3]} for s in SOURCES_METADATA}

    pos_cache: dict[str, int] = {}

    def get_pos_id(pos_name: str) -> int:
        pn = pos_name if len(pos_name) <= 40 else "other"
        if pn not in pos_cache:
            cur = c_conn.execute("INSERT INTO parts_of_speech (name) VALUES (?);", (pn,))
            pos_cache[pn] = int(cur.lastrowid)
        return pos_cache[pn]

    core_def_type_counts = Counter()
    total_def_type_counts = Counter()
    source_counts = Counter()
    dialect_counts = Counter()
    all_distinct_hw = set()
    conflict_review_id = 1
    with_examples_count = 0
    with_ipa_count = 0
    with_root_count = 0
    wf_id = 1
    wf_ext_id = 1
    sense_id = 1

    core_entries_batch = []
    core_fts_batch = []
    core_wf_batch = []
    ext_entries_batch = []
    ext_fts_batch = []
    ext_wf_batch = []
    senses_batch = []
    ext_meta_batch = []
    conflict_batch = []

    def flush_batches() -> None:
        if core_entries_batch:
            c_conn.executemany("INSERT INTO entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?);", core_entries_batch)
            core_entries_batch.clear()
        if core_fts_batch:
            c_conn.executemany("INSERT INTO entries_fts(rowid,headword,definition_ar,definition_en,primary_definition) VALUES (?,?,?,?,?);", core_fts_batch)
            core_fts_batch.clear()
        if core_wf_batch:
            c_conn.executemany("INSERT INTO word_forms VALUES (?,?,?,?);", core_wf_batch)
            core_wf_batch.clear()
        if ext_entries_batch:
            e_conn.executemany("INSERT INTO entries_ext VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?);", ext_entries_batch)
            ext_entries_batch.clear()
        if ext_fts_batch:
            e_conn.executemany("INSERT INTO entries_ext_fts(rowid,headword,definition_ar,definition_en,primary_definition) VALUES (?,?,?,?,?);", ext_fts_batch)
            ext_fts_batch.clear()
        if ext_wf_batch:
            e_conn.executemany("INSERT INTO word_forms_ext VALUES (?,?,?,?);", ext_wf_batch)
            ext_wf_batch.clear()
        if senses_batch:
            e_conn.executemany("INSERT INTO senses_ext VALUES (?,?,?,?,?,?,?,?,?,?,?,?);", senses_batch)
            senses_batch.clear()
        if ext_meta_batch:
            e_conn.executemany("INSERT INTO entry_extensions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?);", ext_meta_batch)
            ext_meta_batch.clear()
        if conflict_batch:
            e_conn.executemany("INSERT INTO conflict_reviews VALUES (?,?,?,?,?,?,?,?,?);", conflict_batch)
            conflict_batch.clear()

    def process_record(idx: int, b: dict[str, Any], is_core: bool) -> None:
        nonlocal wf_id, wf_ext_id, sense_id, conflict_review_id, with_examples_count, with_ipa_count, with_root_count

        hw = b["headword"]
        hw_l = hw
        hw_unvoc = strip_tashkeel(hw)
        hw_norm = normalize_arabic_search(hw)
        all_distinct_hw.add(hw)
        hw_norm_opt = None if hw_norm == hw_l else hw_norm

        # Deduplicate senses (preserving baseline senses first intact!)
        seen_senses = set()
        dedup_senses = []
        for s in b["senses"]:
            sk = (s[0], s[1] or "", s[2] or "")
            if sk not in seen_senses:
                seen_senses.add(sk)
                dedup_senses.append(s)

        if b["is_baseline"]:
            # Baseline v0.6.0 exact locked attributes
            best_src = b["locked_source_id"]
            best_ar = b["locked_def_ar"]
            best_en = b["locked_def_en"]
            best_dtype = b["locked_def_type"]
            best_verif = b["locked_verif_status"]
            has_conflict = b["locked_has_conflict"]
            primary_def_display = b["locked_primary_def"]
            sv = b["locked_script_variant"]
            # Additive: if locked_def_ar was NULL and an expanded source added genuine Arabic def, expose in senses_ext AND FTS (while keeping primary_definition/source_id intact!)
            new_ar_cands = [s[1] for s in dedup_senses if s[1] and is_genuine_arabic_def(s[1])]
            if not best_ar and new_ar_cands:
                best_ar = new_ar_cands[0]
                if best_en:
                    best_dtype = "bilingual_explanation"
        else:
            ordered_senses = sorted(
                dedup_senses,
                key=lambda s: (0 if (s[1] and s[2]) else (1 if s[1] else 2), s[0]),
            )
            dedup_senses = ordered_senses
            best_src, best_ar, best_en, best_dtype, best_verif, _bex, _bsy, _ban, _ib = ordered_senses[0]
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

            src_ids_s = {s[0] for s in ordered_senses}
            ar_u = {normalize_arabic_search(s[1]) for s in ordered_senses if s[1]}
            en_u = {s[2].lower() for s in ordered_senses if s[2]}
            has_conflict = 1 if len(src_ids_s) > 1 and (len(ar_u) > 1 or len(en_u) > 1) else 0
            if has_conflict:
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

        if is_core:
            core_def_type_counts[best_dtype] += 1
        total_def_type_counts[best_dtype] += 1
        source_counts[best_src] += 1
        dialect_counts[b["dialect"]] += 1

        fts_hw_tokens = " ".join(dict.fromkeys(tok for tok in [hw, hw_unvoc, hw_norm, b["root"] or ""] if tok))
        fts_ar_tokens = " ".join(dict.fromkeys(tok for tok in [best_ar or "", strip_tashkeel(best_ar or ""), normalize_arabic_search(best_ar or "")] if tok))
        fts_prim_tokens = fts_ar_tokens if best_ar else (best_en or "")

        if is_core:
            pos_id = get_pos_id(b["pos"])
            core_entries_batch.append((
                idx, hw, hw_l, hw_norm_opt, sv, sv_norm, pos_id,
                b["primary_ipa"], audio_file, b["dialect"], best_ar, best_en, primary_def_display,
                best_dtype, best_verif, has_conflict, best_src,
            ))
            core_fts_batch.append((idx, fts_hw_tokens, fts_ar_tokens, best_en or "", fts_prim_tokens))
        else:
            ext_entries_batch.append((
                idx, hw, hw_l, hw_norm_opt, sv, sv_norm, b["pos"],
                b["primary_ipa"], audio_file, b["dialect"], best_ar, best_en, primary_def_display,
                best_dtype, best_verif, has_conflict, best_src,
            ))
            ext_fts_batch.append((idx, fts_hw_tokens, fts_ar_tokens, best_en or "", fts_prim_tokens))

        # Word forms: keep Core compact (<= 12 core forms) and push extended inflections to word_forms_ext!
        forms_pool = list(dict.fromkeys(
            [f for f in b["forms"] if f and f != hw]
            + ([hw_unvoc] if hw_unvoc != hw else [])
            + ([f"root:{b['root']}"] if b["root"] else [])
        ))[:60]

        if is_core:
            core_forms = forms_pool[:12]
            extra_forms = forms_pool[12:]
            for frm in core_forms:
                fn = normalize_arabic_search(frm) if ARABIC_SCRIPT_RE.search(frm) else frm.lower()
                core_wf_batch.append((wf_id, idx, frm, None if fn == frm else fn))
                wf_id += 1
            for frm in extra_forms:
                fn = normalize_arabic_search(frm) if ARABIC_SCRIPT_RE.search(frm) else frm.lower()
                ext_wf_batch.append((wf_ext_id, idx, frm, None if fn == frm else fn))
                wf_ext_id += 1
        else:
            for frm in forms_pool[:24]:
                fn = normalize_arabic_search(frm) if ARABIC_SCRIPT_RE.search(frm) else frm.lower()
                ext_wf_batch.append((wf_ext_id, idx, frm, None if fn == frm else fn))
                wf_ext_id += 1

        # Senses (Extended)
        tatoeba_exs = tatoeba_by_token.get(hw_unvoc, [])
        entry_had_ex = False
        for s_num, (s_src, s_ar, s_en, s_dtype, s_verif, s_exs, s_syns, s_ants, _ib) in enumerate(dedup_senses, start=1):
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
                sense_id, idx, s_num, b["pos"], s_ar, s_en, s_dtype, s_src, s_verif,
                json.dumps(merged_ex, ensure_ascii=False),
                json.dumps(syn_list, ensure_ascii=False),
                json.dumps(ant_list, ensure_ascii=False),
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

        rel_words = list(dict.fromkeys(b["related_words"]))[:10]
        der_words = list(dict.fromkeys(b["derived_words"]))[:12]

        if (
            dedup_ipas or b["etymology"] or b["audio_refs"] or has_conflict or b["root"]
            or b["morph_pattern"] or b["conjugations"] or rel_words or der_words
            or b["gender_or_class"] or b["register_label"]
        ):
            cnote = "Cross-source Arabic/English glosses preserved separately for linguist review." if has_conflict else None
            ext_meta_batch.append((
                idx,
                json.dumps(dedup_ipas, ensure_ascii=False),
                b["etymology"],
                json.dumps(b["audio_refs"], ensure_ascii=False) if b["audio_refs"] else None,
                cnote,
                b["root"],
                b["morph_pattern"],
                b["root_provenance"],
                json.dumps(b["conjugations"], ensure_ascii=False) if b["conjugations"] else None,
                json.dumps(rel_words, ensure_ascii=False) if rel_words else None,
                json.dumps(der_words, ensure_ascii=False) if der_words else None,
                b["gender_or_class"],
                b["register_label"],
            ))

        if has_conflict:
            conflict_versions = []
            for s_src, s_ar, s_en, s_dtype, s_verif, _sx, _sy, _sa, _ib in dedup_senses:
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
            conflict_batch.append((
                conflict_review_id, idx, hw, b["pos"],
                json.dumps(conflict_versions, ensure_ascii=False),
                "Cross-source Arabic/English definitions supplied across independent open sources.",
                "pending", "conflict_flagged", None,
            ))
            conflict_review_id += 1

    # Write Core entries (1..len(core_records))
    for i, b in enumerate(core_records, start=1):
        eid = b["locked_id"] if b["locked_id"] is not None else i
        process_record(eid, b, is_core=True)
        if i % 5000 == 0:
            flush_batches()

    # Write Extended-only entries (len(core_records)+1 .. len(core_records)+len(ext_only_records))
    next_ext_id = len(core_records) + 1
    for j, b in enumerate(ext_only_records):
        process_record(next_ext_id + j, b, is_core=False)
        if j % 5000 == 0:
            flush_batches()

    flush_batches()

    # Create indexes
    c_conn.executescript(
        """
        CREATE INDEX idx_entries_headword_lower ON entries(headword_lower);
        CREATE INDEX idx_entries_headword_norm ON entries(headword_norm) WHERE headword_norm IS NOT NULL;
        CREATE INDEX idx_entries_script_variant ON entries(script_variant) WHERE script_variant IS NOT NULL;
        CREATE INDEX idx_entries_def_type ON entries(definition_type);
        CREATE INDEX idx_entries_dialect ON entries(dialect);
        CREATE INDEX idx_word_forms_form ON word_forms(form);
        CREATE INDEX idx_word_forms_form_norm ON word_forms(form_norm) WHERE form_norm IS NOT NULL;
        CREATE INDEX idx_word_forms_entry_id ON word_forms(entry_id);
        """
    )
    e_conn.executescript(
        """
        CREATE INDEX idx_entries_ext_headword_lower ON entries_ext(headword_lower);
        CREATE INDEX idx_entries_ext_headword_norm ON entries_ext(headword_norm) WHERE headword_norm IS NOT NULL;
        CREATE INDEX idx_entries_ext_dialect ON entries_ext(dialect);
        CREATE INDEX idx_entries_ext_pos ON entries_ext(pos_name);
        CREATE INDEX idx_word_forms_ext_form ON word_forms_ext(form);
        CREATE INDEX idx_word_forms_ext_form_norm ON word_forms_ext(form_norm) WHERE form_norm IS NOT NULL;
        CREATE INDEX idx_word_forms_ext_entry_id ON word_forms_ext(entry_id);
        CREATE INDEX idx_senses_ext_entry_id ON senses_ext(entry_id);
        CREATE INDEX idx_entry_ext_root ON entry_extensions(root) WHERE root IS NOT NULL;
        """
    )

    sql_core_entries = int(c_conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0])
    sql_core_distinct_hw = int(c_conn.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries;").fetchone()[0])
    sql_core_norm_lemmas = int(c_conn.execute("SELECT COUNT(DISTINCT COALESCE(headword_norm, headword_lower)) FROM entries;").fetchone()[0])
    sql_core_word_forms = int(c_conn.execute("SELECT COUNT(*) FROM word_forms;").fetchone()[0])

    sql_ext_entries = int(e_conn.execute("SELECT COUNT(*) FROM entries_ext;").fetchone()[0])
    sql_ext_word_forms = int(e_conn.execute("SELECT COUNT(*) FROM word_forms_ext;").fetchone()[0])
    sql_total_senses = int(e_conn.execute("SELECT COUNT(*) FROM senses_ext;").fetchone()[0])
    sql_distinct_roots = int(e_conn.execute("SELECT COUNT(DISTINCT root) FROM entry_extensions WHERE root IS NOT NULL AND TRIM(root) <> '';").fetchone()[0])
    sql_conflicts = int(e_conn.execute("SELECT COUNT(*) FROM conflict_reviews;").fetchone()[0])

    total_entries_all = sql_core_entries + sql_ext_entries
    total_distinct_hw_all = len(all_distinct_hw)
    total_word_forms_all = sql_core_word_forms + sql_ext_word_forms

    core_meta = [
        ("pack_id", "ar-lexica-schema-v4"),
        ("schema_version", "4"),
        ("pack_layer", "core"),
        ("pack_version", PACK_VERSION_CORE),
        ("dataset_version", DATASET_VERSION),
        ("accepted_entries", str(sql_core_entries)),
        ("distinct_headwords", str(sql_core_distinct_hw)),
        ("distinct_normalized_lemmas", str(sql_core_norm_lemmas)),
        ("core_primary_senses", str(sql_core_entries)),
        ("total_senses", str(sql_total_senses)),
        ("total_word_forms", str(sql_core_word_forms)),
        ("arabic_monolingual_count", str(core_def_type_counts["arabic_monolingual_definition"])),
        ("bilingual_count", str(core_def_type_counts["bilingual_explanation"])),
        ("english_gloss_count", str(core_def_type_counts["english_gloss"])),
        ("machine_translated_count", "0"),
        ("conflict_count", str(sql_conflicts)),
    ]
    c_conn.executemany("INSERT INTO metadata VALUES (?, ?);", core_meta)

    ext_meta = [
        ("pack_id", "ar-lexica-schema-v4-extended"),
        ("schema_version", "4"),
        ("pack_layer", "extended"),
        ("pack_version", PACK_VERSION_EXT),
        ("dataset_version", DATASET_VERSION),
        ("extended_entries", str(sql_ext_entries)),
        ("total_accepted_entries", str(total_entries_all)),
        ("total_distinct_headwords", str(total_distinct_hw_all)),
        ("total_senses", str(sql_total_senses)),
        ("extended_word_forms", str(sql_ext_word_forms)),
        ("total_word_forms", str(total_word_forms_all)),
        ("distinct_roots", str(sql_distinct_roots)),
        ("arabic_monolingual_count", str(total_def_type_counts["arabic_monolingual_definition"])),
        ("bilingual_count", str(total_def_type_counts["bilingual_explanation"])),
        ("english_gloss_count", str(total_def_type_counts["english_gloss"])),
        ("conflict_count", str(sql_conflicts)),
    ]
    e_conn.executemany("INSERT INTO metadata VALUES (?, ?);", ext_meta)

    c_conn.commit()
    e_conn.commit()

    qc_core = c_conn.execute("PRAGMA integrity_check;").fetchone()[0]
    qc_ext = e_conn.execute("PRAGMA integrity_check;").fetchone()[0]

    fts_book_ar = len(c_conn.execute("SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'كتاب' LIMIT 10;").fetchall())
    fts_book_en = len(c_conn.execute("SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'book' LIMIT 10;").fetchall())

    c_conn.close()
    e_conn.close()

    print("Compressing Core & Extended SQLite databases...")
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

    base_url = f"https://github.com/{REPO_SLUG}/releases/download/{RELEASE_TAG}"

    manifest = {
        "packId": "ar-lexica-schema-v4",
        "targetLanguage": "ar",
        "format": "sqlite-gzip",
        "packLayer": "core",
        "schemaVersion": 4,
        "packVersion": PACK_VERSION_CORE,
        "datasetVersion": DATASET_VERSION,
        "releaseTag": RELEASE_TAG,
        "downloadUrl": f"{base_url}/lexica_arabic_core.db.gz",
        "compressedSizeBytes": core_gz_bytes,
        "compressedSha256": core_gz_sha,
        "uncompressedSizeBytes": core_bytes,
        "uncompressedSha256": core_sha,
        "acceptedEntries": sql_core_entries,
        "distinctHeadwords": sql_core_distinct_hw,
        "distinctNormalizedLemmas": sql_core_norm_lemmas,
        "corePrimarySenses": sql_core_entries,
        "totalSenses": sql_total_senses,
        "totalWordForms": sql_core_word_forms,
        "distinctRoots": sql_distinct_roots,
        "arabicMonolingualCount": core_def_type_counts["arabic_monolingual_definition"],
        "bilingualExplanationCount": core_def_type_counts["bilingual_explanation"],
        "englishGlossOnlyCount": core_def_type_counts["english_gloss"],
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
            "downloadUrl": f"{base_url}/lexica_arabic_extended.db.gz",
        },
        "attribution": {
            "sourceName": "Arabic Wiktionary, Kaikki Wiktionary, Wikidata Lexemes, Lane's Lexicon, Wikisource Classical, CAMeL Lab, OMW Arabic v2 & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC BY-SA 3.0 US; CC BY 2.0 FR; MIT; CC0 1.0; WordNet 3.0",
            "attributionText": "Genuine open-licensed Arabic lexicography compiled from ar.wiktionary.org & ar.wikisource.org (CC BY-SA 4.0 & GFDL), Kaikki.org Arabic & Dialects (CC BY-SA 4.0 & GFDL), Wikidata Lexemes Q13955+ (CC0 1.0), Lane's Arabic-English Lexicon via Perseus/Alpheios (CC BY-SA 3.0 US), CAMeL Lab camel_morph & Gahwa (MIT), Open Multilingual WordNet Arabic v2 + Princeton WordNet 3.0 (CC BY-SA 3.0; WordNet 3.0), and Tatoeba Project (CC BY 2.0 FR).",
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
        "appVsDataLicensingNote": "Arabic dictionary data is compiled from open-licensed open-source corpora (CC BY-SA 4.0, CC BY-SA 3.0 US, MIT, CC0 1.0, CC BY 2.0 FR, WordNet 3.0). The LEXICA application interface and client software are proprietary.",
    }

    report = {
        "packId": "ar-lexica-schema-v4",
        "datasetVersion": DATASET_VERSION,
        "schemaVersion": 4,
        "integrityCheckCore": qc_core,
        "integrityCheckExtended": qc_ext,
        "baselinePreservedEntries": stats["baseline_preserved_entries"],
        "coreAcceptedEntries": sql_core_entries,
        "coreDistinctHeadwords": sql_core_distinct_hw,
        "coreDistinctNormalizedLemmas": sql_core_norm_lemmas,
        "coreWordForms": sql_core_word_forms,
        "extendedExtraEntries": sql_ext_entries,
        "extendedWordForms": sql_ext_word_forms,
        "combinedAcceptedEntries": total_entries_all,
        "combinedDistinctHeadwords": total_distinct_hw_all,
        "totalSenses": sql_total_senses,
        "totalWordForms": total_word_forms_all,
        "distinctRoots": sql_distinct_roots,
        "coreDefinitionTypeBreakdown": dict(core_def_type_counts),
        "combinedDefinitionTypeBreakdown": dict(total_def_type_counts),
        "primarySourceBreakdown": {
            SOURCES_METADATA[sid - 1][1]: cnt for sid, cnt in sorted(source_counts.items())
        },
        "dialectBreakdown": dict(sorted(dialect_counts.items(), key=lambda x: -x[1])),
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
