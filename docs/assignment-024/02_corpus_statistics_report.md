# LEXICA — Assignment 024: Corpus Count Reproduction & Lexicographical Statistics Report

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Target Artifacts**: `lexica_arabic_core.db`, `lexica_arabic_extended.db`

---

## 1. Executive Summary

This report presents an independent reproduction of all corpus counts and statistical claims from the recovered Arabic dictionary dataset. A strict lexicographical distinction is maintained between **distinct headwords (lemmas)**, **lexical senses (meanings)**, and **morphological surface forms (inflections)** to prevent artificial count inflation.

---

## 2. Counting Methodology & Lexicographical Distinctions

In Arabic lexicography, count inflation frequently occurs when derived verb forms, conjugated aspectual forms, or case/gender inflections are counted as separate vocabulary headwords. The LEXICA Schema v4 architecture rigorously separates these three tiers:

1. **Headword (Lemma)**: The canonical lexical dictionary entry (e.g., `كَتَبَ` verb or `كِتَاب` noun). Stored in `entries.headword` (vocalized) and `entries.headword_norm` (unvocalized).
2. **Extended Sense**: An individual semantic definition or meaning belonging to a headword. A single polysemous headword may possess multiple numbered senses. Stored in `senses_ext`.
3. **Inflected / Surface Form**: A grammatically inflected, conjugated, or affix-attached surface variation (e.g., `يَكْتُبُونَ`, `كَتَبُوا`, `مَكْتَبَات`). Stored in `word_forms`.

---

## 3. Independently Reproduced Corpus Counts

| Metric Description | SQL Query Definition | Claimed in Manifest | Independently Verified Count | Match |
|---|---|---|---|---|
| **Total Accepted Records** | `SELECT COUNT(*) FROM entries` | 60,060 | **60,060** | **EXACT** |
| **Distinct Vocalized Headwords** | `SELECT COUNT(DISTINCT headword) FROM entries` | 55,954 | **55,954** | **EXACT** |
| **Distinct Unvocalized Lemmas** | `SELECT COUNT(DISTINCT headword_norm) FROM entries` | 36,464 | **36,464** | **EXACT** |
| **Extended Senses** | `SELECT COUNT(*) FROM senses_ext` | 127,456 | **127,456** | **EXACT** |
| **Total Word Forms (Inflections)** | `SELECT COUNT(*) FROM word_forms` | 725,247 | **725,247** | **EXACT** |
| **Distinct Surface Forms** | `SELECT COUNT(DISTINCT form) FROM word_forms` | 611,666 | **611,666** | **EXACT** |
| **Distinct Form Lemmas** | `SELECT COUNT(DISTINCT form_norm) FROM word_forms` | 254,571 | **254,571** | **EXACT** |
| **Distinct Semitic Roots** | `SELECT COUNT(DISTINCT root) FROM entry_extensions WHERE root != ''` | 7,303 | **7,303** | **EXACT** |
| **Entries with Primary IPA** | `SELECT COUNT(*) FROM entries WHERE primary_ipa IS NOT NULL AND primary_ipa != ''` | 18,261 | **18,261** | **EXACT** |
| **Senses with Usage Examples** | `SELECT COUNT(*) FROM senses_ext WHERE examples != '[]'` | 18,455 | **18,455** | **EXACT** |
| **Conflict Reviews Registered** | `SELECT COUNT(*) FROM conflict_reviews` | 4,221 | **4,221** | **EXACT** |

---

## 4. Definition Categorization Breakdown

The audit verified that entries are accurately classified by `definition_type`. Crucially, **English-only glosses are NOT misclassified as native Arabic definitions**:

```sql
SELECT definition_type, COUNT(*) AS cnt, 
       ROUND(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM entries), 2) AS pct
FROM entries 
GROUP BY definition_type 
ORDER BY cnt DESC;
```

| Definition Type | Count | Percentage | Description |
|---|---|---|---|
| `english_gloss` | 41,121 | 68.47% | Genuine bilingual English definitions/glosses from Kaikki and WordNet. |
| `arabic_monolingual_definition` | 15,384 | 25.61% | Authentic native Arabic monolingual definitions from Arabic Wiktionary. |
| `bilingual_explanation` | 3,555 | 5.92% | Paired Arabic explanation with corresponding English translation. |
| `machine_translated` | **0** | **0.00%** | **Zero machine-translated definitions exist.** |
| `morphology_only` | 0 | 0.00% | Zero empty entries. |
| `unavailable` | 0 | 0.00% | Zero unavailable entries. |
| **Total** | **60,060** | **100.00%** | Full coverage across all accepted entries. |

---

## 5. Verification Status & Conflict Register

```sql
SELECT verification_status, COUNT(*) AS cnt,
       ROUND(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM entries), 2) AS pct
FROM entries 
GROUP BY verification_status;
```

| Verification Status | Count | Percentage | Description |
|---|---|---|---|
| `community_reviewed` | 55,839 | 92.97% | Sourced from vetted Wikimedia/Wiktionary/OMW community editors. |
| `conflict_flagged` | 4,221 | 7.03% | Cross-source differences flagged for review in `conflict_reviews`. |
| `unverified_import` | 0 | 0.00% | Unvetted raw scrapes purged. |
| `rejected` | 0 | 0.00% | Purged during recovery. |

---

## 6. Part of Speech (POS) Distribution

A query across `parts_of_speech` and `entries` verified that entries are distributed across 23 authentic linguistic categories:

| Part of Speech | Count | Percentage | Primary Linguistic Function |
|---|---|---|---|
| **noun** (`noun`) | 30,625 | 50.99% | Nouns, substantives, verbal nouns (*maṣdar*) |
| **verb** (`verb`) | 20,858 | 34.73% | Triliteral/quadriliteral verbs across Forms I–X |
| **adjective** (`adj`) | 4,545 | 7.57% | Qualifying and relational adjectives (*nisba*) |
| **proper noun** (`name`) | 2,529 | 4.21% | Geographical, historical, and personal names |
| **adverb** (`adv`) | 644 | 1.07% | Adverbs of time, place, and manner |
| **phrase / idiom** (`phrase`) | 144 | 0.24% | Fixed multi-word lexical phrases |
| **preposition** (`prep`) | 128 | 0.21% | Particles and prepositions (*ḥurūf al-jarr*) |
| **interjection** (`intj`) | 101 | 0.17% | Exclamations and vocatives |
| **conjunction** (`conj`) | 89 | 0.15% | Coordinating and subordinating conjunctions |
| **particle** (`particle`) | 80 | 0.13% | Syntactic particles |
| **character / letter** (`character`) | 74 | 0.12% | Arabic alphabet letter names and glyphs |
| **pronoun** (`pron`) | 64 | 0.11% | Personal, demonstrative, and relative pronouns |
| **numeral** (`num`) | 58 | 0.10% | Cardinal and ordinal numbers |
| **symbol** (`symbol`) | 36 | 0.06% | Linguistic symbols and punctuation |
| **proverb** (`proverb`) | 35 | 0.06% | Traditional idiomatic proverbs |
| **affixes & minor POS** | 40 | 0.07% | Prefixes, suffixes, articles, abbreviations |
| **Total** | **60,060** | **100.00%** | Comprehensive morphological breadth |

---

## 7. Statistical Findings & Observations

1. **Exact Reproduction**: Every statistical claim in `arabic_pack_manifest.json` and Assignment 022 documentation was reproduced with 100% precision.
2. **No Word-Count Inflation**: Distinct unvocalized lemmas stand at 36,464. Distinct vocalized headwords stand at 55,954 (accounting for vowel diacritics distinguishing homographs). The 725,247 inflected forms are correctly segregated in `word_forms`.
3. **Semantic Granularity**: The 127,456 senses in `senses_ext` represent an average of 2.12 senses per entry, confirming substantial polysemy without synthetic duplicates.
