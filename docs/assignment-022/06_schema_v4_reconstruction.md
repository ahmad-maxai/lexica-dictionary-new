# LEXICA — Assignment 022: Schema v4 Reconstruction Report

**Target Architecture:** Dual-Pack SQLite Schema v4 (`lexica_arabic_core.db` + `lexica_arabic_extended.db`)  
**Reference Parity:** `scripts/build_hausa_schema_v4.py`, `scripts/build_yoruba_schema_v4.py`, `scripts/build_fulfulde_recovery_schema_v4.py`

---

## 1. Pre-Recovery Defects Remediated

The quarantined local Assignment 020 database violated LEXICA Schema v4 in multiple respects:
- Non-standard tables (`examples` table inside Core instead of Extended `senses_ext` JSON arrays) and non-standard/incomplete columns.
- Empty `entries_fts` (`0` indexed rows) making offline FTS5 search completely non-functional.
- Synthetic numbered headwords (`مدرسة1`, `كلمة2`) and identical boilerplate definitions/IPA strings.

Assignment 022 reconstructs the **exact Schema v4 Core + Extended split**.

---

## 2. Core Database Schema (`lexica_arabic_core.db`)

1. **`metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`**
   Stores `pack_id`, `schema_version = 4`, `pack_layer = 'core'`, `pack_version`, `dataset_version`, and SQL-reconciled counts (`accepted_entries`, `distinct_headwords`, `total_senses`, `total_word_forms`, `arabic_monolingual_count`, `bilingual_count`, `english_gloss_count`, `machine_translated_count = 0`, `conflict_count`).
2. **`sources(id, code, name, license, attribution_text, source_url, dataset_version)`**
   Five open-licensed primary sources (`arwiktionary`, `kaikki-en-wikt-ar`, `wikidata-q13955`, `omw-arb`, `tatoeba-ara`).
3. **`parts_of_speech(id, name UNIQUE)`**
   Normalized grammatical categories (`noun`, `verb`, `adj`, `name`, `adv`, `phrase`, `prep`, `intj`, `conj`, `particle`, etc.).
4. **`entries(...)`**
   Exact Schema v4 column set (`id`, `headword`, `headword_lower`, `headword_norm`, `script_variant`, `script_variant_norm`, `pos_id` FK, `primary_ipa`, `audio_file`, `dialect`, `definition_ar`, `definition_en`, `primary_definition`, `definition_type` CHECK enum, `verification_status` CHECK enum, `has_conflict`, `source_id` FK).
5. **`word_forms(id, entry_id FK, form, form_norm)`**
   Stores attached Kaikki conjugated/inflected forms, Arabic Wiktionary plural/inflection forms, unvocalized surface variants, and `root:<letters>` tokens.
6. **`entries_fts` (Virtual FTS5 Table)**
   `USING fts5(headword, definition_ar, definition_en, primary_definition, content='', detail=full, tokenize='unicode61 remove_diacritics 1')`. Populated with both exact vocalized tokens and harakat-stripped/hamza-normalized tokens for full Arabic & English search.

### Core Indexes
- `idx_entries_headword_lower`
- `idx_entries_headword_norm` (`WHERE headword_norm IS NOT NULL`)
- `idx_entries_script_variant` (`WHERE script_variant IS NOT NULL`)
- `idx_entries_def_type`
- `idx_entries_dialect`
- `idx_word_forms_form`, `idx_word_forms_form_norm`, `idx_word_forms_entry_id`

---

## 3. Extended Companion Database Schema (`lexica_arabic_extended.db`)

1. **`metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`**
2. **`senses_ext(id, entry_id, sense_number, part_of_speech, definition_ar, definition_en, definition_type, source_id, verification_status, examples, synonyms, antonyms)`**
   Preserves all multi-sense Arabic definitions, English glosses, authentic Kaikki/arwiktionary/Tatoeba JSON example arrays, synonyms, and antonyms.
3. **`entry_extensions(entry_id PRIMARY KEY, all_ipas, etymology, audio_refs, conflict_notes, root, morphological_pattern, root_provenance)`**
   Stores multi-variant IPAs, etymologies, Commons audio references, triliteral/quadriliteral Arabic roots, and explicit root provenance.
4. **`conflict_reviews(id, entry_id, headword, part_of_speech, conflicting_sources_json, disagreement_nature, review_decision, reviewer_status, review_notes)`**
   Preserves cross-source discrepancies without silent overwrites (`review_decision = 'pending'`).
