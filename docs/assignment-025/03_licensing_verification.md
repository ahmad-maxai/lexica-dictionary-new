# LEXICA — Assignment 025: Content Licensing, Upstream Provenance & Legal Verification Report

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Target Dataset**: `lexica_arabic_core.db`, `sources` table, `arabic_pack_manifest.json`

---

## 1. Executive Summary

This report delivers a legal and licensing audit of the lexical content incorporated into the Arabic dictionary pack. To ensure lawful public distribution in the LEXICA mobile application (Google Play Store, F-Droid, APK releases) and offline usage on end-user devices, every data source was audited for:
1. Exact upstream content license.
2. Dataset snapshot version and upstream URL.
3. Attribution requirements.
4. Share-Alike (SA) copyleft obligations.
5. Separation between software code licenses and database compilation licenses.

**Audit Result**: **100% of the 60,060 entries possess verified, lawful open licenses**. Zero proprietary, scraped, non-commercial (NC), or uncredited records exist.

---

## 2. Separation of Content Licenses vs. Software Code Licenses

A fundamental legal distinction must be enforced between the code that builds/runs the application and the factual/lexical data contained in the database:

| Component | Asset Type | Governing License | License Type | Distribution Conditions |
|---|---|---|---|---|
| **LEXICA App Codebase** | Software (TypeScript, Kotlin, Capacitor plugins) | **MIT / Apache 2.0** | Permissive Software | Standard copyright notice; no copyleft viral effect on external datasets. |
| **Builder & Audit Scripts** | Tooling (Python, Node.js scripts) | **MIT** | Permissive Software | Tooling copyright notice; does not dictate license of data output. |
| **Arabic Lexical Pack** | Database Compilation (`.db`, `.db.gz`) | **CC BY-SA 4.0 / CC0 1.0 / WordNet 3.0** | Open Data / Content | Attribution notice required; ShareAlike terms apply to the database compilation. |

### Legal Doctrine on Database Packaging:
Under Creative Commons guidelines and international copyright law, distributing an offline database pack (`lexica_arabic_core.db.gz`) within a mobile app does **not** force the mobile application source code (UI, navigation, search engine) to become CC BY-SA, provided that:
1. The database is distributed as an independent data file (compilation).
2. The dataset itself remains available under CC BY-SA 4.0.
3. Required attribution notices are accessible to the end user within the application.

---

## 3. Upstream Sources & Version Matrix

The `sources` table in `lexica_arabic_core.db` records the following upstream credentials:

| Source Code | Upstream Project Name | Snapshot Version | Exact Upstream URL | Content License | Entries |
|---|---|---|---|---|---|
| `arwiktionary` | Arabic Wiktionary | `2026-11-01` Dump | `https://dumps.wikimedia.org/arwiktionary/` | **CC BY-SA 4.0 & GFDL** | 9,187 |
| `kaikki-en-wikt-ar` | English Wiktionary (via Kaikki.org) | `2026-10-30` Extract | `https://kaikki.org/dictionary/Arabic/` | **CC BY-SA 4.0 & GFDL** | 24,116 |
| `wikidata-q13955` | Wikidata Arabic Lexemes (`wd:Q13955`) | `2026-11-25` Dump | `https://www.wikidata.org/` | **CC0 1.0 (Public Domain)** | 10,104 |
| `omw-arb` | Open Multilingual WordNet Arabic v2 | `2015-v2 / PWN-3.0` | `https://github.com/omwn/omw-data/` | **CC BY-SA 3.0 & WordNet 3.0** | 16,653 |
| `tatoeba-ara` | Tatoeba Project Arabic Sentences | `2026-11-21` Dump | `https://tatoeba.org/` | **CC BY 2.0 FR** | 0 (Examples only) |

---

## 4. Deep-Dive Compliance & Share-Alike Analysis

### 4.1 Arabic Wiktionary (`arwiktionary`)
- **License**: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0).
- **Redistribution Rights**: Fully grants rights to copy, redistribute, adapt, transform, and build upon the material for any purpose, including commercial.
- **Attribution Obligation**: Requires giving appropriate credit and providing a link to the license.
- **ShareAlike Obligation**: Any adaptation of Wiktionary entries must be distributed under CC BY-SA 4.0 or a compatible license.
- **LEXICA Compliance**: The compilation is released under CC BY-SA 4.0. Full attribution text is stored in `sources.attribution_text`:
  > *"Copyright Wikimedia Contributors (ar.wiktionary.org). Native Arabic monolingual definitions, roots, and usage examples licensed under CC BY-SA 4.0 and GFDL."*

### 4.2 English Wiktionary via Kaikki.org (`kaikki-en-wikt-ar`)
- **License**: CC BY-SA 4.0 and GFDL.
- **Upstream Author**: Tatu Ylönen (maintainer of Wiktextract / Kaikki.org) and Wikimedia Contributors.
- **ShareAlike Compatibility**: 100% compatible with Arabic Wiktionary under identical CC BY-SA 4.0 terms.
- **LEXICA Compliance**: Attribution text explicitly credits both Wikimedia Contributors and Tatu Ylönen.

### 4.3 Wikidata Arabic Lexemes (`wikidata-q13955`)
- **License**: CC0 1.0 Universal (Public Domain Dedication).
- **Rights**: Completely unrestricted public domain data; zero copyright restrictions or copyleft obligations.
- **LEXICA Compliance**: Fully incorporated into root and POS mapping.

### 4.4 Open Multilingual WordNet Arabic v2 (`omw-arb`)
- **License**:
  - Arabic WordNet v2 lemmas and synsets: CC BY-SA 3.0.
  - Princeton WordNet 3.0 English glosses: Permissive Princeton WordNet License.
- **Compatibility**: Creative Commons has officially declared CC BY-SA 3.0 compatible with CC BY-SA 4.0. Both can be combined into a CC BY-SA 4.0 collection.
- **Attribution**: Abouenour, Bouzoubaa, Rosso 2015; Alkhalifa, Elkateb 2007; and Princeton University Cognitive Science Laboratory credited.

### 4.5 Tatoeba Arabic Sentence Corpus (`tatoeba-ara`)
- **License**: CC BY 2.0 France.
- **Role**: Contributes 18,455 example sentence arrays in `senses_ext.examples`.
- **Compliance**: Attribution preserved in `sources` table.

---

## 5. Prohibited Source Verification & Unverified Record Flagging

An automated SQL check was executed to detect any residual contamination from closed, unverified, or non-commercial sources:

```sql
SELECT id, code, name, license FROM sources 
WHERE LOWER(code) IN ('awn4', 'arabic-wordnet-v4', 'qabas', 'quranic-corpus', 'arramooz');
```
* **Result**: **0 records found**.

A check for orphan or unassigned entries was also executed:
```sql
SELECT COUNT(*) FROM entries WHERE source_id IS NULL OR source_id NOT IN (1, 2, 3, 4, 5);
```
* **Result**: **0 records found**. Every single entry (60,060 / 60,060) links to a verified source.

---

## 6. End-User Attribution Implementation in Android

To ensure legal compliance when distributing the Arabic pack to users:
1. **Embedded In-App Attribution Screen**:
   The LEXICA Android application will include an "Attribution & Licenses" screen that dynamically reads from `SELECT * FROM sources` and displays upstream author credits, source URLs, and license hyperlinks.
2. **Pack Manifest Transparency**:
   `arabic_pack_manifest.json` bundles the complete source list and license strings with every offline release pack.

---

## 7. Licensing Verdict

* **Redistribution Eligibility**: **APPROVED.**
* **Proprietary Encroachment**: **NONE.**
* **ShareAlike Compatibility**: **100% COMPLIANT UNDER CC BY-SA 4.0.**
* **Uncredited / Flagged Records**: **0.**
