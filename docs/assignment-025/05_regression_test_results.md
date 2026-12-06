# LEXICA — Assignment 025: Regression Test Results & Verification Log

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Test Suite**: `tests/arabic-regression-025.test.ts`  
**Execution Command**: `npx tsx tests/arabic-regression-025.test.ts`  
**Target Environment**: Node.js 22 + TypeScript + Python 3.10 / SQLite 3.40.1

---

## 1. Executive Summary

This report documents the automated execution and verification results of the Assignment 025 Regression Test Suite. Following the surgical remediation of the wikitext bracket artifact and verification of the contentless FTS5 join architecture, the entire Arabic corpus and search engine were subjected to an 8-gate regression test.

**Overall Result**: **8 / 8 TESTS PASSED (100.0% SUCCESS RATE)**. Zero regressions, zero foreign key violations, and zero corrupted search index entries were detected.

---

## 2. Verbatim Test Suite Execution Log

```text
====================================================================
LEXICA — ASSIGNMENT 025 ARABIC REMEDIATION REGRESSION TEST SUITE
====================================================================

✅ PASS: REG-01: SQLite integrity_check and foreign_key_check return 0 errors
✅ PASS: REG-02: FTS5 virtual table synchronized to 60,060 entries (100% parity)
✅ PASS: REG-03: Vocalized and unvocalized queries resolve identically via FTS5 and B-tree
✅ PASS: REG-04: Orthographic normalization resolves Hamza, Tāʾ Marbūṭa, and Alif Maqṣūra
✅ PASS: REG-05: Inflected verb form and Semitic root lookup resolve to canonical lemmas
✅ PASS: REG-06: Scoped reverse English search prioritizes exact headword glosses
✅ PASS: REG-07: Definition types accurately segregated with 0 machine-translated filler
✅ PASS: REG-08: Entry 877 wikitext artifact clean and database file integrity verified

====================================================================
ARABIC REMEDIATION REGRESSION RESULTS: 8 / 8 TESTS PASSED
STATUS: READY_FOR_ANDROID_INTEGRATION (ALL REGRESSIONS RESOLVED)
====================================================================
```

---

## 3. Detailed Results Across the Eight Regression Gates

### Gate 1: SQLite Structural Integrity & Foreign Key Compliance
* **Method**: Executed `PRAGMA integrity_check;` and `PRAGMA foreign_key_check;` on Core and Extended databases.
* **Findings**:
  * Core Database: B-tree structure completely intact (`ok`), 0 foreign key constraint violations.
  * Extended Database: B-tree structure completely intact (`ok`), 0 foreign key constraint violations.
* **Result**: **PASS**.

### Gate 2: FTS5 Virtual Table Synchronization
* **Method**: Queried rowcount parity between `entries` and `entries_fts`.
* **Findings**:
  * `SELECT COUNT(*) FROM entries`: **60,060**.
  * `SELECT COUNT(*) FROM entries_fts`: **60,060**.
  * Synchronization Ratio: **100.0%** (0 unsynchronized rows).
* **Result**: **PASS**.

### Gate 3: Vocalized & Unvocalized Arabic Retrieval
* **Method**: Evaluated FTS5 and direct B-tree matching for `كتاب` (unvocalized) and `كِتَاب` (vocalized).
* **Findings**:
  * Both inputs successfully matched entry ID 47018 (`كِتَاب`), ID 47017 (`كِتاب`), and ID 47016 (`كُتَّاب`).
  * Diacritic-insensitive tokenizer (`unicode61 remove_diacritics 1`) correctly strips short vowels on input.
* **Result**: **PASS**.

### Gate 4: Orthographic Normalization (Hamza / Tāʾ Marbūṭa / Alif Maqṣūra)
* **Method**: Evaluated standard Egyptian/vernacular keyboard variations.
* **Findings**:
  * Hamza un-accented query `اكل` matched `أَكَلَ` (ID 200).
  * Tāʾ marbūṭa terminal `ه` query `مكتبه` matched `مَكْتَبَة` (ID 54037).
  * Alif maqṣūra dotted `ي` query `حتي` matched `حَتَّى` (ID 23838).
* **Result**: **PASS**.

### Gate 5: Morphological Root & Inflectional Form Lookup
* **Method**: Queried conjugated present tense verb `يكتب` and root `ك ت ب`.
* **Findings**:
  * `word_forms` lookup resolved `يكتب` to parent verb lemmas `كَتَبَ` (Form I), `أَكْتَبَ` (Form IV), and `كَتَّبَ` (Form II).
  * `entry_extensions` root lookup for `ك ت ب` returned 68 derived entries.
* **Result**: **PASS**.

### Gate 6: Scoped Reverse English Search with Relevance Ranking
* **Method**: Executed scoped query `entries_fts MATCH 'definition_en: book'` with semantic ranking ordering.
* **Findings**:
  * Top match returned was canonical headword `كِتَاب` (ID 47018, gloss: "book").
  * Secondary usage examples mentioning books were suppressed below headword definitions.
* **Result**: **PASS**.

### Gate 7: Accurate Definition Classification
* **Method**: Grouped entries by `definition_type` and asserted absence of machine translation.
* **Findings**:
  * `machine_translated`: **0 (0.00%)**.
  * `english_gloss`: 41,121 (68.47%).
  * `arabic_monolingual_definition`: 15,384 (25.61%).
  * `bilingual_explanation`: 3,555 (5.92%).
* **Result**: **PASS**.

### Gate 8: Entry 877 Wikitext Remediation & Cryptographic Hashes
* **Method**: Verified removal of `]]` in entry 877 and checked global count of wikitext brackets.
* **Findings**:
  * Entry 877 definition: clean of `]]`.
  * Total entries with `]]` across entire database: **0**.
  * Remediated Core uncompressed SHA-256: `b2cc2f1d9a715840fc82f73afae6ad4be495cb78912748952ed903fcbba6f9d0`.
  * Remediated Core compressed SHA-256: `7d5aea43cca2585ccdb6138344747416f91aa87d4b4925ef885b09bb64d4ca75`.
* **Result**: **PASS**.

---

## 4. Regression Test Verdict

All eight gates achieved 100% compliance. The remediated Arabic dictionary databases are stable, fully indexed, and mathematically verified.
