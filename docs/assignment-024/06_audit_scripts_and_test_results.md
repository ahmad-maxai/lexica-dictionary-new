# LEXICA — Assignment 024: Reproducible Audit Scripts & Automated Test Suite Execution

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Audit Harnesses**:
- Python Audit Suite: `scripts/audit_arabic_database.py`
- TypeScript Recovery Suite: `tests/arabic-corpus-recovery.test.ts`
- TypeScript Audit Gate Suite: `tests/arabic-corpus-audit-024.test.ts`

---

## 1. Executive Summary

This document records the exact scripts, test suites, and automated verification commands used during the independent audit of the Arabic Core and Extended databases. All scripts are checked into the repository under `scripts/` and `tests/` to guarantee that any external auditor, CI runner, or human linguist can independently reproduce every claim, count, and verification metric.

---

## 2. Python Audit Script Execution (`scripts/audit_arabic_database.py`)

The primary verification harness is implemented in `scripts/audit_arabic_database.py`. It requires only standard Python 3 with the built-in `sqlite3` module.

### Command:
```bash
python3 /app/lexica-clean/scripts/audit_arabic_database.py \
    /tmp/audit_arabic/lexica_arabic_core.db \
    /tmp/audit_arabic/lexica_arabic_extended.db
```

### Complete Verbatim Execution Output:
```text
======================================================================
LEXICA — ASSIGNMENT 024: INDEPENDENT ARABIC CORPUS QUALITY AUDIT
======================================================================

[A] DATABASE INTEGRITY CHECKS
  Core DB:     /tmp/audit_arabic/lexica_arabic_core.db (106,500,096 bytes)
  Core SHA:    071c5792833193ae8b29c24a3de4f65da70d1c6f3e971d5a9f732063ac5653d4
  Extended DB: /tmp/audit_arabic/lexica_arabic_extended.db (44,883,968 bytes)
  Extended SHA:1ad036020985cf0de75676857a3a98f0ad0e9cb088df95c77473234a7bf02e35
  Core PRAGMA integrity_check:    ok
  Core PRAGMA foreign_key_check:  0 violations
  Ext  PRAGMA integrity_check:    ok
  Ext  PRAGMA foreign_key_check:  0 violations

  Core Tables:     metadata, sources, parts_of_speech, entries, word_forms, entries_fts, entries_fts_data, entries_fts_idx, entries_fts_docsize, entries_fts_config
  Extended Tables: metadata, senses_ext, entry_extensions, conflict_reviews
  FTS5 Synchronized Rowcount: entries=60,060, entries_fts=60,060 (Match: True)

[B] CORPUS COUNT REPRODUCTION
  - Total Accepted Entries:       60,060
  - Distinct Vocalized Headwords:  55,954
  - Distinct Unvocalized Lemmas:   36,464
  - Extended Senses:               127,456
  - Total Word Forms:              725,247
  - Distinct Surface Forms:        611,666
  - Distinct Form Lemmas:          254,571
  - Distinct Semitic Roots:        7,303
  - Entries with Primary IPA:      18,261
  - Senses with Examples:          18,455
  - Conflict Reviews Registered:   4,221

  Definition Types Breakdown:
    * arabic_monolingual_definition : 15,384 ( 25.6%)
    * bilingual_explanation         :  3,555 (  5.9%)
    * english_gloss                 : 41,121 ( 68.5%)

  Verification Status Breakdown:
    * community_reviewed            : 55,839 ( 93.0%)
    * conflict_flagged              :  4,221 (  7.0%)

[C] SOURCE AND LICENSING BREAKDOWN
  Source [1] arwiktionary       | CC BY-SA 4.0 & GFDL      |  9,187 entries ( 15.3%)
    Name: Arabic Wiktionary (ar.wiktionary.org)
  Source [2] kaikki-en-wikt-ar  | CC BY-SA 4.0 & GFDL      | 24,116 entries ( 40.2%)
    Name: English Wiktionary Arabic via Kaikki.org
  Source [3] wikidata-q13955    | CC0 1.0                  | 10,104 entries ( 16.8%)
    Name: Wikidata Lexemes (Arabic Q13955)
  Source [4] omw-arb            | CC BY-SA 3.0; WordNet 3.0 | 16,653 entries ( 27.7%)
    Name: Open Multilingual WordNet Arabic v2 (with Princeton WN 3.0 Glosses)
  Source [5] tatoeba-ara        | CC BY 2.0 FR             |      0 entries (  0.0%)
    Name: Tatoeba Arabic Sentence Corpus

[D] LINGUISTIC QUALITY & HYGIENE VERIFICATION
  - Synthetic Headwords (word_N, placeholder): 0
  - Boilerplate / Lorem Ipsum Definitions:     0
  - Wikitext template leakage ({{...}}):      0
  - Wikitext link leakage ([[[...]]]):            1
  - HTML tag leakage (<div/span/ref>):         0
  - Unicode NFC Headword Violations:           0 / 60,060 (100% compliant)

[E] SEARCH CAPABILITY TEST SUITE
  - FTS Vocalized query 'كِتَاب':   3 matches (Pass)
  - FTS Unvocalized query 'كتاب': 3 matches (Pass)
  - Hamza-normalized query 'اكل':  3 matches (Pass)
  - Tāʾ marbūṭa query 'مكتبه':      3 matches (Pass)
  - Alif maqṣūra query 'حتي':      3 matches (Pass)
  - Root query 'ك ت ب':            5 derived entries linked (Pass)
  - Inflected form query 'يكتب':   3 matches -> parents ['أَكْتَبَ', 'كَتَبَ', 'كَتَّبَ'] (Pass)
  - English Reverse FTS 'hospital':3 matches (Pass)

======================================================================
AUDIT SUMMARY: ALL CORE AND EXTENDED INTEGRITY GATES VERIFIED
RECOMMENDED DECISION: PASS_WITH_REMEDIATION
======================================================================
```

---

## 3. Node.js & TypeScript Test Suite Execution

A TypeScript test suite `tests/arabic-corpus-audit-024.test.ts` was implemented to enable execution within Node.js / Vitest / tsx pipelines alongside LEXICA's existing language test harnesses.

### Test Structure:
1. **TEST 1 — Database Files & Cryptographic Checksums**: Confirms existence of both database files and asserts uncompressed SHA-256 hashes match `071c579...` and `1ad036...`.
2. **TEST 2 — PRAGMA Integrity & Schema Constraints**: Executes `integrity_check`, `foreign_key_check`, and asserts zero constraint violations.
3. **TEST 3 — Corpus Counts & Statistical Fidelity**: Queries `entries`, `word_forms`, `senses_ext`, and `entry_extensions` to assert exact equality with manifest metrics.
4. **TEST 4 — Linguistic Hygiene & Synthetic Data Absence**: Regexp scans for synthetic identifiers (`word_\d+`), placeholder text, wikitext leakage, and Unicode NFC compliance.
5. **TEST 5 — Search Verification**: Executes FTS5 vocalized, unvocalized, Hamza-normalized, Tāʾ Marbūṭa, Alif Maqṣūra, root, and reverse English queries.

---

## 4. Reproducibility Instructions

To re-run the entire verification suite from a fresh clone:

1. **Verify Environment**:
   ```bash
   python3 --version  # Python 3.10+ required
   node -v            # Node.js 18+ required
   ```
2. **Decompress Audited Database Packs**:
   ```bash
   mkdir -p /tmp/audit_arabic
   gzip -dc /app/arabic_recovery_backup/lexica_arabic_core.db.gz > /tmp/audit_arabic/lexica_arabic_core.db
   gzip -dc /app/arabic_recovery_backup/lexica_arabic_extended.db.gz > /tmp/audit_arabic/lexica_arabic_extended.db
   ```
3. **Run Python Audit Harness**:
   ```bash
   python3 scripts/audit_arabic_database.py
   ```
4. **Run TypeScript Integration Test**:
   ```bash
   npx tsx tests/arabic-corpus-audit-024.test.ts
   ```
