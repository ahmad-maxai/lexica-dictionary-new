# LEXICA — Assignment 024: Final Issue Register & Quality Audit Decision

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Audit Target**: Recovered Arabic Core & Extended SQLite Databases (`v0.6.0-ar-core`)

---

## 1. Final Audit Decision

### Decision: **`PASS_WITH_REMEDIATION`**

```text
======================================================================
FINAL QUALITY AUDIT VERDICT: PASS_WITH_REMEDIATION
======================================================================
The audited Arabic Core and Extended databases represent a genuine, 
high-fidelity, open-licensed linguistic corpus that completely purges 
the synthetic fabrications of Assignments 020 and 021.

Technical integrity, cryptographic checksums, Schema v4 compliance, 
FTS5 full-text indexing, and morphological root linkages are 100% verified.

Remediations cataloged below are minor data-hygiene and query-construction 
recommendations that must be implemented prior to or during the Android 
offline dictionary activation phase.
======================================================================
```

---

## 2. Decision Rationale: Why Not "FAIL" or "UNCONDITIONAL PASS"?

1. **Why `FAIL_REQUIRES_CORPUS_RECOVERY` is Rejected**:
   - The corpus is **not synthetic**. In Assignment 020/021, the dataset contained hundreds of thousands of algorithmic placeholder entries (`word_1`, `fake_definition`, fabricated IPA strings).
   - In the audited dataset, **0 synthetic entries exist**. Every single headword and definition traces back to legitimate open-access projects (Arabic Wiktionary, Kaikki Wiktextract, Wikidata Lexemes Q13955, and Arabic WordNet v2).
   - Integrity check returns `ok` and foreign key violations are `0`.
   - Forcing another corpus recovery from scratch would discard verified, high-quality lexicographical work.

2. **Why `PASS_FOR_ANDROID_INTEGRATION` (Unconditional) is Nuanced**:
   - Although the database is structurally sound, three minor technical and linguistic issues were discovered that require developer awareness and minor remediation during Android pack integration (e.g., handling the single wikitext bracket, contentless FTS5 query joining, and binary pack size).
   - Therefore, the standard engineering and lexicographical rating is **`PASS_WITH_REMEDIATION`**.

---

## 3. Comprehensive Issue Register

| Issue ID | Severity | Category | Description | Evidence | Remediation Action |
|---|---|---|---|---|---|
| **ISSUE-AR-001** | **Low** | Data Hygiene | Stray Wikitext bracket artifact in single definition | Entry ID `877` (`أَثْخَنَ`): `"...render heavy or languid]], devitalize..."` | Strip trailing `]]` via regex or patch script in pack release pipeline. |
| **ISSUE-AR-002** | **Medium** | Architecture | Contentless FTS5 table requires table join for column retrieval | `CREATE VIRTUAL TABLE entries_fts ... content=''` returns NULL if selecting columns directly from `entries_fts` without joining `entries`. | Android Room / SQLite query builder must always execute: `SELECT e.* FROM entries_fts f JOIN entries e ON f.rowid = e.id WHERE entries_fts MATCH ?`. |
| **ISSUE-AR-003** | **Medium** | Storage / Distribution | Uncompressed Core database exceeds 100 MB Git single-file limit | Uncompressed size is 106,500,096 bytes (~101.57 MiB). Raw uncompressed `.db` cannot be committed directly to GitHub without Git LFS. | Maintain `.db` in `.gitignore`. Distribute exclusively via GZIP-compressed `lexica_arabic_core.db.gz` (30.7 MB) and decompress on Android device via background Room pack installer. |
| **ISSUE-AR-004** | **Informational** | Lexicography | English-only gloss predominance in general vocabulary | 41,121 of 60,060 entries (68.5%) have English-only glosses from Kaikki / WordNet rather than Arabic monolingual definitions. | Accurately tagged as `definition_type = 'english_gloss'`. Display appropriately in UI with English gloss badge; schedule progressive expansion of native Arabic definitions in future releases. |
| **ISSUE-AR-005** | **Informational** | Search Retrieval | Unscoped English reverse queries match example sentences | Querying general words like `book` in FTS without column prefix matches usage examples mentioning books. | Scope reverse search queries in Android UI to `definition_en: <term>` or prioritize headword lemma matches above example matches. |

---

## 4. Remediation Roadmap for Android Integration

Prior to or during Android pack activation (Assignment 025):

1. **Pack Installer Wiring**:
   - Utilize Capacitor / Android native SQLite pack installer to stream `lexica_arabic_core.db.gz` and decompress to internal app storage (`context.getDatabasePath("lexica_arabic_core.db")`).
   - Validate uncompressed SHA-256 against `071c5792833193ae8b29c24a3de4f65da70d1c6f3e971d5a9f732063ac5653d4` upon installation.
2. **Search Query Builder Template**:
   - Ensure Android repository classes use the verified FTS join syntax:
     ```sql
     SELECT e.id, e.headword, e.primary_definition, e.definition_type, e.dialect, p.name AS pos
     FROM entries_fts f
     JOIN entries e ON f.rowid = e.id
     JOIN parts_of_speech p ON p.id = e.pos_id
     WHERE entries_fts MATCH :query
     LIMIT 50;
     ```
3. **Data Polish**:
   - Apply clean text regex replace on entry 877.

---

## 5. Final Sign-off

* **Corpus Authenticity**: Verified Genuine Open-Licensed Data.
* **Database Structural Integrity**: Verified 100% PRAGMA OK, 0 Foreign Key Violations.
* **Corpus Metrics**: 60,060 Entries, 55,954 Headwords, 725,247 Word Forms, 127,456 Senses.
* **Search Performance**: Verified Vocalized, Unvocalized, Hamza, Tāʾ Marbūṭa, Root, and English Reverse.
* **Status**: **READY FOR ANDROID INTEGRATION UPON REMEDIATION OF CATALOGED ISSUES.**
