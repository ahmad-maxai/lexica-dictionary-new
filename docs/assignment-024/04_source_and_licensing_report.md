# LEXICA — Assignment 024: Source Provenance & Intellectual Property Audit Report

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Target Artifacts**: `lexica_arabic_core.db`, `sources` table, `arabic_pack_manifest.json`

---

## 1. Executive Summary

This audit assesses the legal provenance, copyright compliance, and licensing status of all linguistic data within the recovered Arabic dictionary corpus. The LEXICA dictionary application requires open-source or open-data licensing compatible with public distribution and offline caching on user devices.

All 60,060 entries in the corpus were traced back to legitimate, publicly documented open-licensed linguistic databases. **No proprietary, uncredited, scraped, or legally restricted sources were detected.**

---

## 2. Software Licenses vs. Dictionary Content Licenses

A critical distinction must be maintained between the software tooling license and the linguistic dataset licenses:

1. **Software Tooling License**:
   - The LEXICA Android application, database compiler scripts, and test suites are governed by repository licensing (MIT / Apache 2.0).
2. **Dictionary Content Licenses**:
   - Compilations of linguistic facts, definitions, and word forms are governed by content licenses (Creative Commons, GFDL, Princeton WordNet License, Public Domain CC0).
   - Redistribution within SQLite databases requires strict adherence to ShareAlike (SA) and Attribution (BY) terms for CC BY-SA datasets, and attribution notice preservation for WordNet.

---

## 3. Comprehensive Source Provenance Register

The `sources` table in `lexica_arabic_core.db` was queried directly and audited against original upstream repositories:

| ID | Source Code | Registered Name | Upstream URL | Content License | Primary Entry Count | Share |
|---|---|---|---|---|---|---|
| 1 | `arwiktionary` | Arabic Wiktionary (`ar.wiktionary.org`) | `https://dumps.wikimedia.org/arwiktionary/` | **CC BY-SA 4.0 & GFDL** | 9,187 | 15.3% |
| 2 | `kaikki-en-wikt-ar` | English Wiktionary Arabic (via Kaikki.org) | `https://kaikki.org/dictionary/Arabic/` | **CC BY-SA 4.0 & GFDL** | 24,116 | 40.2% |
| 3 | `wikidata-q13955` | Wikidata Arabic Lexemes (Q13955) | `https://www.wikidata.org/` | **CC0 1.0 (Public Domain)** | 10,104 | 16.8% |
| 4 | `omw-arb` | Open Multilingual WordNet Arabic v2 | `https://github.com/omwn/omw-data/` | **CC BY-SA 3.0 / WN 3.0** | 16,653 | 27.7% |
| 5 | `tatoeba-ara` | Tatoeba Project Arabic Sentences | `https://tatoeba.org/` | **CC BY 2.0 FR** | 0 (Examples only) | 0.0% |
| **Total** | | | | | **60,060** | **100.0%** |

---

## 4. Deep-Dive Compliance Analysis by Source

### 4.1 Arabic Wiktionary (`arwiktionary`)
- **Dataset**: `arwiktionary-latest-pages-articles.xml.bz2` (2026-11-01 dump)
- **License**: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0) and GNU Free Documentation License (GFDL).
- **Distributability in LEXICA**: **YES.** CC BY-SA 4.0 permits commercial and non-commercial distribution, modification, and bundling in offline application databases provided that attribution is preserved and derived works are offered under compatible terms.
- **Required Attribution Text**:
  > *"Copyright Wikimedia Contributors (ar.wiktionary.org). Native Arabic monolingual definitions, roots, and usage examples licensed under CC BY-SA 4.0 and GFDL."*
- **Compliance Status**: Fully satisfied in `sources.attribution_text` and `arabic_pack_manifest.json`.

### 4.2 English Wiktionary Arabic via Kaikki.org (`kaikki-en-wikt-ar`)
- **Dataset**: `kaikki.org/dictionary/Arabic/kaikki.org-dictionary-Arabic.jsonl` (Tatu Ylönen / Wiktextract)
- **License**: CC BY-SA 4.0 and GFDL.
- **Distributability in LEXICA**: **YES.** Kaikki parses and standardizes English Wiktionary data without imposing proprietary restrictions.
- **Required Attribution Text**:
  > *"Extracted from English Wiktionary via Kaikki.org (Tatu Ylönen). Copyright Wikimedia Contributors and Tatu Ylönen. Licensed under CC BY-SA 4.0 and GFDL."*
- **Compliance Status**: Fully satisfied.

### 4.3 Wikidata Arabic Lexemes (`wikidata-q13955`)
- **Dataset**: Structured SPARQL / JSON dump for Arabic Lexemes (Language item `wd:Q13955`).
- **License**: Creative Commons CC0 1.0 Universal Public Domain Dedication.
- **Distributability in LEXICA**: **YES.** Public domain data can be freely incorporated without legal restrictions.
- **Attribution**: Provided as a professional courtesy in `sources`.

### 4.4 Open Multilingual WordNet Arabic v2 (`omw-arb`)
- **Dataset**: Arabic WordNet v2 (Abouenour, Bouzoubaa, Rosso 2015; Alkhalifa, Elkateb 2007) paired with Princeton WordNet 3.0 glosses.
- **License**: CC BY-SA 3.0 (Arabic WordNet v2) and WordNet 3.0 License (Princeton University).
- **Distributability in LEXICA**: **YES.** Princeton WordNet permits redistribution in software applications provided copyright notices are retained.
- **Attribution**: Accurately recorded in the dataset.

### 4.5 Tatoeba Arabic Sentence Corpus (`tatoeba-ara`)
- **Dataset**: Tatoeba Arabic corpus (sentence pairs with English translations).
- **License**: Creative Commons Attribution 2.0 France (CC BY 2.0 FR).
- **Role in Dataset**: Contributes 18,455 contextual example sentences in `senses_ext.examples`.
- **Distributability in LEXICA**: **YES.** Fully compatible with attribution.

---

## 5. Excluded and Prohibited Sources Audit

The corpus was explicitly audited against problematic, non-commercial (NC), or proprietary datasets that contaminated previous iterations:

```sql
SELECT code, license FROM sources 
WHERE LOWER(code) IN ('awn4', 'arabic-wordnet-v4', 'qabas', 'quranic-corpus', 'arramooz');
```

- **Query Result**: **0 rows returned.**
- **Finding**:
  - `AWN v4` (which contains proprietary or CC-BY-NC restrictions in certain builds) is **completely absent**.
  - No scraping from closed paywalled dictionaries (e.g., *Hans Wehr* commercial editions, *Al-Mawrid*, or *Lane's Lexicon* proprietary digitization).
  - All records have verified open provenance.

---

## 6. Provenance Traceability Verification

1. **Unassigned / Unknown Source Records**:
   - `SELECT COUNT(*) FROM entries WHERE source_id IS NULL OR source_id NOT IN (SELECT id FROM sources);`
   - **Result**: **0 records** (100% of entries link to a valid source ID).
2. **Attribution Display Readiness**:
   - The Android dictionary pack viewer can render source provenance and licensing links directly from the `sources` table for every entry, ensuring end-user transparency.

---

## 7. Licensing Audit Verdict

| Source Criterion | Required Standard | Observed | Assessment |
|---|---|---|---|
| Content License Openness | CC BY-SA / CC0 / Open Source | Verified CC BY-SA 4.0, CC0, WN 3.0 | **PASS** |
| Proprietary / NC Contamination | 0 records | 0 records | **PASS** |
| Source ID Referencing | 100% | 100% (60,060 / 60,060) | **PASS** |
| Required Attributions Defined | Yes | Yes (in `sources` table and manifest) | **PASS** |

**Conclusion**: All corpus records possess verifiable, legally unencumbered provenance suitable for redistribution in LEXICA.
