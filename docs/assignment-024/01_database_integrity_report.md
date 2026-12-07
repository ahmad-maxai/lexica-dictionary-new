# LEXICA — Assignment 024: Database Integrity & Architecture Audit Report

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Target Artifacts**:
- `lexica_arabic_core.db.gz` / `lexica_arabic_core.db`
- `lexica_arabic_extended.db.gz` / `lexica_arabic_extended.db`
- `arabic_pack_manifest.json`

---

## 1. Executive Summary

This independent quality audit evaluates the recovered Schema v4 Arabic dictionary packs (`lexica_arabic_core.db` and `lexica_arabic_extended.db`) preserved in `/app/arabic_recovery_backup/`. Both SQLite database files were audited for raw byte integrity, PRAGMA consistency, foreign key compliance, index structures, virtual FTS5 tables, and cross-database referential alignment.

Both databases passed all structural and relational integrity checks with **zero corruptions, zero orphan records, and zero foreign key violations**.

---

## 2. Checksum and Size Verification

The database files were audited both in their compressed `.db.gz` distribution format and as uncompressed SQLite files. SHA-256 hashes and byte counts were verified against the committed pack manifest:

| Layer | State | Expected / Manifest Value | Independently Audited Value | Match |
|---|---|---|---|---|
| **Core** | Compressed (`.gz`) | `cf22d7461f606ca2b134099a50b4409f9b0a9305ed651cfb302e74a2a41ac95b` | `cf22d7461f606ca2b134099a50b4409f9b0a9305ed651cfb302e74a2a41ac95b` | **EXACT** |
| **Core** | Uncompressed | `071c5792833193ae8b29c24a3de4f65da70d1c6f3e971d5a9f732063ac5653d4` | `071c5792833193ae8b29c24a3de4f65da70d1c6f3e971d5a9f732063ac5653d4` | **EXACT** |
| **Core** | Compressed Size | 30,700,501 bytes (~29.28 MiB) | 30,700,501 bytes | **EXACT** |
| **Core** | Uncompressed Size | 106,500,096 bytes (~101.57 MiB) | 106,500,096 bytes | **EXACT** |
| **Extended** | Compressed (`.gz`) | `01a26c68d7be3ae6871f484f434ea1450410d8a53caf7795f31e136ebc7026eb` | `01a26c68d7be3ae6871f484f434ea1450410d8a53caf7795f31e136ebc7026eb` | **EXACT** |
| **Extended** | Uncompressed | `1ad036020985cf0de75676857a3a98f0ad0e9cb088df95c77473234a7bf02e35` | `1ad036020985cf0de75676857a3a98f0ad0e9cb088df95c77473234a7bf02e35` | **EXACT** |
| **Extended** | Compressed Size | 10,418,793 bytes (~9.94 MiB) | 10,418,793 bytes | **EXACT** |
| **Extended** | Uncompressed Size | 44,883,968 bytes (~42.80 MiB) | 44,883,968 bytes | **EXACT** |

---

## 3. SQLite Integrity & Pragma Checks

Both databases were inspected using SQLite 3.40.1 pragma commands:

```sql
-- Core Database Checks
PRAGMA integrity_check;    -- Result: ok
PRAGMA foreign_key_check;  -- Result: 0 rows returned (0 violations)

-- Extended Database Checks
PRAGMA integrity_check;    -- Result: ok
PRAGMA foreign_key_check;  -- Result: 0 rows returned (0 violations)
```

No B-tree corruptions, freelist inconsistencies, page errors, or constraint violations were detected.

---

## 4. Schema v4 Table Architecture & Verification

### 4.1 Core Pack Schema (`lexica_arabic_core.db`)
1. **`metadata`**: Key-value table storing dictionary versioning and corpus metrics (`pack_id='ar-lexica-schema-v4'`, `schema_version='4'`).
2. **`sources`**: Authoritative provenance register recording dataset ID, code, name, license, attribution text, and URL.
3. **`parts_of_speech`**: Canonical POS registry (`id`, `name`) mapping 23 linguistic categories.
4. **`entries`**: Primary lexical entry table containing 60,060 accepted records.
   - Primary key: `id` (INTEGER PRIMARY KEY)
   - Foreign keys: `pos_id REFERENCES parts_of_speech(id)`, `source_id REFERENCES sources(id)`
   - Enum checks: `CHECK(definition_type IN (...))`, `CHECK(verification_status IN (...))`
5. **`word_forms`**: Morphological expansion table containing 725,247 inflected forms linked to `entries.id`.
6. **`entries_fts`**: FTS5 virtual full-text search table with columns `(headword, definition_ar, definition_en, primary_definition)` tokenized via `unicode61 remove_diacritics 1`.

### 4.2 Extended Pack Schema (`lexica_arabic_extended.db`)
1. **`metadata`**: Companion metadata table (`pack_id='ar-lexica-schema-v4-extended'`, `schema_version='4'`).
2. **`senses_ext`**: Secondary and multi-sense table containing 127,456 senses with contextual examples, synonyms, and antonyms.
3. **`entry_extensions`**: Linguistic metadata table containing 53,340 entries with Semitic root (`root`), morphological pattern, IPA arrays, and root provenance.
4. **`conflict_reviews`**: Conflict registry recording 4,221 headwords with multi-source disagreements.

---

## 5. Index & FTS5 Synchronization Inspection

1. **B-Tree Indexes**:
   - `idx_entries_headword_lower` ON `entries(headword_lower)`
   - `idx_entries_headword_norm` ON `entries(headword_norm)`
   - `idx_entries_script_variant` ON `entries(script_variant)`
   - `idx_entries_def_type` ON `entries(definition_type)`
   - `idx_entries_dialect` ON `entries(dialect)`
   - `idx_word_forms_form` ON `word_forms(form)`
   - `idx_word_forms_form_norm` ON `word_forms(form_norm)`
   - `idx_word_forms_entry_id` ON `word_forms(entry_id)`
   - `idx_senses_ext_entry_id` ON `senses_ext(entry_id)`
   - `idx_entry_ext_root` ON `entry_extensions(root)`

2. **FTS5 Virtual Table Synchronization**:
   - `SELECT COUNT(*) FROM entries`: **60,060**
   - `SELECT COUNT(*) FROM entries_fts`: **60,060**
   - Synchronization Ratio: **100.0%** (every entry has an FTS5 index document).

3. **Technical Observation on FTS5 Architecture**:
   - `entries_fts` was created with `content=''`. This design pattern drastically reduces index storage by avoiding content duplication, but requires search queries that fetch column values to join against `entries` (`entries_fts f JOIN entries e ON f.rowid = e.id`). This pattern is fully compatible with LEXICA's Android Room and SQLite search queries.

---

## 6. Integrity Audit Verdict

| Metric | Threshold | Observed | Assessment |
|---|---|---|---|
| Core PRAGMA Integrity | `ok` | `ok` | **PASS** |
| Extended PRAGMA Integrity | `ok` | `ok` | **PASS** |
| Foreign Key Violations | 0 | 0 | **PASS** |
| SHA-256 Checksum Match | 100% | 100% | **PASS** |
| FTS5 Index Synchronization | 100% | 100% | **PASS** |
| Orphan Child Records | 0 | 0 | **PASS** |

**Conclusion**: The database files satisfy all technical, architectural, and data-integrity standards of LEXICA Schema v4.
