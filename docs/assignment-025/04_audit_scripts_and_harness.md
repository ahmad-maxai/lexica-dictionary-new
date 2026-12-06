# LEXICA — Assignment 025: Audit Scripts & Regression Test Harness

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Harness Files**:
- `scripts/audit_arabic_database.py` (Python 3 Database Audit Harness)
- `tests/arabic-regression-025.test.ts` (TypeScript / Node.js Automated Regression Suite)

---

## 1. Overview

To guarantee complete reproducibility, all audit and remediation verifications are codified in standalone scripts that run in standard Linux, CI/CD, and local developer environments.

Two primary harnesses are maintained:
1. **`scripts/audit_arabic_database.py`**: A Python-based database inspector checking PRAGMA integrity, table counts, FTS5 sync, and linguistic hygiene.
2. **`tests/arabic-regression-025.test.ts`**: An automated TypeScript test runner executed via `npx tsx` verifying all 8 regression gates specified in Assignment 025.

---

## 2. Updated Python Audit Script (`scripts/audit_arabic_database.py`)

The script accepts optional command-line arguments to specify Core and Extended database paths:

```bash
# Run against original recovery backup
python3 scripts/audit_arabic_database.py \
    /tmp/audit_arabic/lexica_arabic_core.db \
    /tmp/audit_arabic/lexica_arabic_extended.db

# Run against remediated working copies
python3 scripts/audit_arabic_database.py \
    /tmp/remediation_arabic/lexica_arabic_core.db \
    /tmp/remediation_arabic/lexica_arabic_extended.db
```

### Key Verification Functions:
* `sha256_file()`: Calculates 256-bit cryptographic digest.
* `PRAGMA integrity_check`: Validates B-tree structure.
* `PRAGMA foreign_key_check`: Ensures relational referential integrity.
* FTS5 Synchronized Rowcount: Asserts `COUNT(entries) == COUNT(entries_fts)`.
* Linguistic Hygiene Check: Scans for wikitext artifacts (`[[`, `]]`, `{{`, `}}`), HTML tags, and non-NFC Unicode strings.
* Scoped Search Verification: Tests `entries_fts MATCH 'definition_en: book'`.

---

## 3. Automated TypeScript Regression Test Suite (`tests/arabic-regression-025.test.ts`)

The TypeScript harness integrates directly into LEXICA's Node.js test runner pipeline:

```bash
npx tsx tests/arabic-regression-025.test.ts
```

### Test Gate Structure:
1. **GATE 1 — SQLite Integrity & Foreign Keys**: Asserts `integrity_check == 'ok'` and zero foreign key errors across both Core and Extended databases.
2. **GATE 2 — FTS5 Virtual Table Synchronization**: Confirms exact 60,060 rowcount parity between `entries` and `entries_fts`.
3. **GATE 3 — Vocalized & Unvocalized Arabic Retrieval**: Asserts that unvocalized queries (`كتاب`) and vocalized queries (`كِتَاب`) both resolve to canonical lemmas.
4. **GATE 4 — Orthographic Normalization (Hamza / Tāʾ Marbūṭa / Alif Maqṣūra)**: Validates that `اكل` maps to `أَكَلَ`, `مكتبه` maps to `مَكْتَبَة`, and `حتي` maps to `حَتَّى`.
5. **GATE 5 — Morphological Root & Inflected Form Lookup**: Tests verb conjugation lookup (`يكتب` -> `كَتَبَ`) and Semitic root derivation (`ك ت ب` -> 68 entries).
6. **GATE 6 — Scoped Reverse English Search**: Verifies that querying `definition_en: book` prioritizes headword lemmas over secondary usage examples.
7. **GATE 7 — Accurate Definition Classification**: Asserts zero machine-translated definitions and verified counts across Arabic monolingual, bilingual, and English glosses.
8. **GATE 8 — Entry 877 Wikitext Remediation & Cryptographic Checksums**: Confirms entry 877 definition is clean of `]]` and asserts byte-level checksums.

---

## 4. Verification Workflow for External Auditors

To reproduce all results independently:

```bash
# 1. Prepare environment
cd /app/lexica-clean
python3 --version

# 2. Decompress databases into temp workspace
mkdir -p /tmp/audit_arabic
gzip -dc /app/arabic_recovery_backup/lexica_arabic_core.db.gz > /tmp/audit_arabic/lexica_arabic_core.db
gzip -dc /app/arabic_recovery_backup/lexica_arabic_extended.db.gz > /tmp/audit_arabic/lexica_arabic_extended.db

# 3. Execute Python verification
python3 scripts/audit_arabic_database.py /tmp/audit_arabic/lexica_arabic_core.db /tmp/audit_arabic/lexica_arabic_extended.db

# 4. Execute TypeScript regression test suite
npx tsx tests/arabic-regression-025.test.ts
```
