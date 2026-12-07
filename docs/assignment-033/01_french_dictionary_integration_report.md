# LEXICA — Assignment 033: French Dictionary Corpus Recovery, Schema v4 SQLite Packaging & Full Android Integration Report

**Repository:** `ahmad-maxai/lexica-dictionary-new`  
**Feature Branch:** `feature/french-dictionary-integration`  
**Verified Baseline:** `main` preserved untouched at `0674331ffc664de3af259df15865edbef634f47d`; `feature/assignment-023-arabic-restart-checkpoint` preserved untouched at `5371d56fe5620c3d11e4384b7e3d01c1625d585a`  
**Verified Build Commit:** `1371cc4b98b42b61a682f0804ab0a503545ef18e`  
**GitHub Release:** `prototype-fr-core-v0.7.0`  
**Audit Date:** 2026-12-05

---

## 1. Corpus Sources, Provenance, Licensing & Transformations

All entries in the French Core and Extended SQLite databases originate exclusively from five documented open-licensed linguistic corpora downloaded cleanly on **2026-12-05**. Zero fabricated entries, zero machine-translated definitions (`machine_translated = 0`), and zero runtime remote API dependencies are present.

| Source | Dataset / Version | Download Location | Retrieval Date | License & Attribution | Transformation & Filtering Procedures | Known Limitations |
|---|---|---|---|---|---|---|
| **French Wiktionary (`frwiktionary`)** | Wiktextract JSONL dump (`2026-11-02`) | `https://kaikki.org/frwiktionary/Fran%C3%A7ais/raw-wiktextract-data.jsonl.gz` | 2026-12-05 | **CC BY-SA 4.0 & GFDL** (Wikimedia Contributors & Kaikki.org) | Parsed 2,112,394 French section records (`lang_code="fr"`), separating 1,547,877 `form_of` inflected-form rows into `word_forms` (`156,156` attached + `86,393` direct forms) and preserving lemma senses, grammatical gender, verb groups (`1er groupe`, `2e groupe`, `3e groupe`, `defective`), IPA, etymology, and literary examples. Top 20,000 high-richness French-native entries were supplemented into Core. Rejected 360 invalid/long headwords and 426 empty-gloss rows. | French monolingual explanations (`19,568` entries) have French definitions without an automated English gloss unless paired with another source; proper names / noisy encyclopedic compounds > 60 chars filtered (`138,174` skipped). |
| **English Wiktionary French (`kaikki-en-wikt-fr`)** | Wiktextract JSONL dump (`2026-10-30`) | `https://kaikki.org/dictionary/French/kaikki.org-dictionary-French.jsonl.gz` | 2026-12-05 | **CC BY-SA 4.0 & GFDL** (Wikimedia Contributors & Kaikki.org) | Parsed 404,127 records (`103,224` lemmas, `300,563` `form_of` inflections). Extracted `word_forms` with morphological `form_label` tags (plural, feminine, verbal person/tense/mood), IPA, Wikimedia/Lingua Libre audio file references (`85,502` entries), full conjugation grids (`conjugation_json`), and English glosses paired cleanly with matching French Wiktionary lemmas. Rejected 234 invalid headwords and 106 empty-gloss records. | Entries present solely in `en.wiktionary` (`45,668` total across `en.wiktionary` + `wikidata` + `omw`) carry `definition_type = 'english_gloss'` rather than a fabricated French explanation. |
| **Wikidata Lexemes (`wikidata-q150`)** | SPARQL / API export for French Q150 (`2026-12-05`) | `https://www.wikidata.org/` (Lexemes `dct:language wd:Q150`) | 2026-12-05 | **CC0 1.0** (Public Domain Dedication) | Parsed 12,878 structured French lexeme records (`12,877` accepted senses, `978` standalone primary entries), extracting grammatical gender (`P5185`), lemmas, and structured bilingual glosses. | Compact structured lexeme coverage compared to Wiktionary; used mainly as a supplemental cross-verification & gender source. |
| **Open Multilingual WordNet French — WOLF (`omw-fra`)** | WOLF 1.0b4 + Princeton WordNet 3.0 (`2014-wolf-1.0b4 / PWN-3.0`) | `https://github.com/omwn/omw-data/tree/main/wns/fra` | 2026-12-05 | **CeCILL-C; Princeton WordNet 3.0 License** | Parsed 102,647 synset rows (`97,493` accepted senses, `28,796` unique supplemental entries), mapping WordNet `-s` adjective satellite offsets cleanly onto Princeton WN 3.0 English synset glosses. | English gloss-based definitions linked via synsets (`english_gloss`); broad noun/technical terminology coverage with fewer inflection tables than Wiktionary. |
| **Tatoeba French-English Corpus (`tatoeba-fra`)** | `fra_sentences` + `eng_sentences` + `links` (`2026-12-05`) | `https://tatoeba.org/` | 2026-12-05 | **CC BY 2.0 FR** (Tatoeba Project contributors) | Indexed verified human-translated French-English sentence pairs in `examples` on `senses_ext` inside the Extended companion (`149,867` senses with examples across `99,309` entries). | Short conversational sentences matched conservatively; zero standalone headword entries created from sentences (`entriesIncludedCount: 0`). |

### Share-Alike & License Compliance
The LEXICA application source code remains proprietary, while `french_pack_manifest.json`, `src/config/frenchDictionaryConfig.ts`, `HausaAttributionAndReviewModal.tsx` (`language='fr'`), and `sources` inside SQLite preserve source-level attribution, CC BY-SA 4.0 / CeCILL-C / CC0 1.0 / CC BY 2.0 FR notices, and conflicting cross-source definitions separately without silent auto-merging.

---

## 2. Schema v4 Dual-Pack Packaging & Audit Results

Built via `scripts/build_french_schema_v4.py` and independently audited via `scripts/audit_french_database.py` (reports stored in `docs/assignment-033/french_core_audit_report.json` and `docs/assignment-033/french_audit_verification.json`):

### Published Artifacts (`prototype-fr-core-v0.7.0`)
| Artifact | Uncompressed Size | Uncompressed SHA-256 | Compressed (`.db.gz`) Size | Compressed SHA-256 |
|---|---|---|---|---|
| `lexica_french_core.db` / `.db.gz` | `164,405,248` bytes | `1d86ffe5ded4b0d780723fc11ad0e81aa3b1f04bd2ef1c38b55d09e91916eb51` | `48,344,705` bytes | `664946f85c079aef9227515abaabb106048a5cc76b3a2db95a1f103304611c96` |
| `lexica_french_extended.db` / `.db.gz` | `403,832,832` bytes | `99d76f0cd2ff56f4571d610a390a57bd25e410dda9bfb49cf15ad498e28792fd` | `62,777,081` bytes | `971228e8447218f7f82b61d6e4ad326cf529a7413b2f609b76f0b39699aed604` |

### Verified Corpus Metrics
- **PRAGMA `integrity_check` (Core & Extended):** `ok` (0 errors, 0 non-NFC violations)
- **Accepted Entries:** `151,421` (`135,654` distinct headwords; `133,548` distinct normalized lemmas)
- **Total Word Forms (`word_forms`):** `857,203` (including inflected plurals/feminines, conjugated verbs, compact apostrophe-less keys like `aujourdhui`, and orthographic normalization keys)
- **Total Senses (`senses_ext`):** `403,747` (`149,867` senses with usage examples across `99,309` entries)
- **Definition Type Breakdown:**
  - `bilingual_explanation` (split genuine FR + EN): `86,185`
  - `english_gloss` (honestly labeled English gloss only): `45,668`
  - `french_monolingual`: `19,568`
  - `machine_translated`: `0`
- **Linguistic Annotations:** `61,238` grammatical gender labels; `26,180` verb group tags (`1er groupe: 24,180`, `2e groupe: 938`, `3e groupe: 1,054`, `defective: 8`); `113,785` IPA pronunciations; `85,502` audio references; `105,502` etymologies; `25,746` preserved multi-source conflicts (`conflict_reviews`).
- **Regional Varieties Tagged:** Standard French (`148,180`), Québec (`835`), France (`609`), Canada (`598`), Louisiana French (`441`), Belgian French (`345`), Swiss French (`261`), African French (`84`), Acadian French (`37`), Haitian French (`14`), Paris (`12`), Maghreb (`5`).
- **Search Architecture:** FTS5 `entries_fts` (`unicode61 remove_diacritics 1`) + indexed B-tree prefix/exact scans + `word_forms` inflection/conjugation lookup + Unicode NFC normalization & French ligature/diacritic/apostrophe folding (`œ -> oe`, `æ -> ae`, `é/è/ê/ë -> e`, `ç -> c`, `'` stripped).

---

## 3. Application & Native Android Integration

Following the established LEXICA Schema v4 dual-pack architecture (`LanguageConfig` + native Java downloader + TypeScript pack service + repository + coordinator + UI):
- **Native Android (`EnglishPackInstallerPlugin.java`):** Added `'fr'` routing (`lexica_frenchSQLite.db` / `lexica_french_extended.db`) with resumable streaming download, compressed/uncompressed SHA-256 verification, SQLite `PRAGMA quick_check` validation, and isolated Core/Extended removal.
- **Configuration & Services:** `src/config/frenchDictionaryConfig.ts`, `src/services/frenchPackService.ts`, `src/services/frenchSqliteRepository.ts`, `src/services/frenchSearchCoordinator.ts`, `src/services/textNormalization.ts` (`normalizeFrench`), and `src/types/dictionary.ts` (`verbGroup`, `definitionFr`, `conjugations`).
- **UI Components:**
  - `src/components/LanguageLibraryScreen.tsx`: Live native Core & Extended installation, cancel/retry/verify/remove controls, benchmark button, storage/entry counters, and attribution/conflict modal launch.
  - `src/components/DictionaryScreen.tsx` & `src/components/HomeScreen.tsx`: Routed French searches through `searchFrenchStandardUnified`, disabled starter-entry silent fallback (`engineSource: 'sqlite-fr'`), added `Exact accents` / `Flexible accents` toggle, letter-filter pagination, `Open Lexicon · SQLite` badge, split FR/EN definition display, and `English gloss only` notice.
  - `src/components/WordDetailModal.tsx`, `src/components/HausaAttributionAndReviewModal.tsx`, and `src/App.tsx`: Support `fr-sqlite-*` entry hydration, verb group tags, conjugation paradigm grid, derived/related words chips, and `language='fr'` attribution & conflict review queue.

---

## 4. Verification & GitHub Actions Build Results

- **TypeScript & Production Bundle:** `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) passed with 0 errors.
- **Full Test Suite (`npm test`):** All 13 suites (English, Hausa, Yoruba, Fulfulde, Search Input Regression, Arabic, and French Assignment 033 runtime integration tests) passed, plus `LEXICA_FORCE_PYTHON_SQLITE=1 npx tsx tests/french-runtime-integration.test.ts` (6/6 passed using the Node 20 `python3` `sqlite3` fallback and downloading directly from live `prototype-fr-core-v0.7.0` release assets).
- **GitHub Actions Workflow:** `Build Android Debug APK` (`.github/workflows/build-android-apk.yml`)
  - **Run ID:** `47555033249`
  - **Run URL:** `https://github.com/ahmad-maxai/lexica-dictionary-new/actions/runs/47555033249`
  - **Commit Built:** `1371cc4b98b42b61a682f0804ab0a503545ef18e` (`feature/french-dictionary-integration`)
  - **Result:** `success` (all steps passed: Node 20 tests, `vite build`, `npx cap sync android`, JDK 21 Gradle `assembleDebug`, artifact upload)
  - **Artifact:** `lexica-multilingual-dictionary-debug-apk` (`ID: 15948070235`, ZIP `15,911,330` bytes, expires `2027-01-04T18:43:21Z`)
  - **APK Verified Contents:** `app-debug.apk` (`26,615,332` bytes, SHA-256 `44cf189f957e0351a0db4af2f573b84dcf4eec9e27bddcebe1bf9cd81eff9453`) containing compiled `lexica_frenchSQLite.db` / `lexica_french_extended.db` DEX handlers and Web bundle assets with `prototype-fr-core-v0.7.0` and `prototype-ar-core-v0.6.0`.

*(Note: Verification covers automated tests, SQLite audit, HTTP release verification, and GitHub Actions APK inspection; physical Android device UI/download execution was not performed in this environment.)*
