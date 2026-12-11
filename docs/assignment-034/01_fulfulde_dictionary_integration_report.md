# LEXICA — Assignment 034: Fulfulde Dictionary Completion, Schema v4 Packaging & Android Integration Report

**Repository:** `ahmad-maxai/lexica-dictionary-new` (`origin`)  
**Active Feature Branch:** `feature/fulfulde-dictionary-integration`  
**Restored Working Baseline:** `feature/french-dictionary-integration` (`ea587c9bd5bf4b4153ce6c049b6bd5332fa929ec`) — preserved untouched  
**Production `main` Baseline:** `0674331ffc664de3af259df15865edbef634f47d` — preserved untouched  
**Abandoned Arabic `v0.8.0` Expansion:** Excluded / never restored  
**Target Release Tag:** `prototype-ff-core-v0.8.0`  
**External Native-Speaker Review Status:** `AWAITING_EXTERNAL_REVIEW` (`0` external native-speaker reviews received)  
**Report Date:** `2026-12-07`

---

## 1. Corpus Sources, Provenance, Licensing & Transformations

All entries in `lexica_fulfulde_core.db` and `lexica_fulfulde_extended.db` come exclusively from seven documented, verified open-licensed or curated project sources. Zero fabricated definitions and zero machine-translated filler records (`machineTranslatedCount: 0`) are included.

| # | Source (`code`) | License | Role & Provenance | Entries Included | Key Transformations & Safeguards |
|---|---|---|---|---:|---|
| 1 | **Lexica Curated & Recovery Fulfulde Corpus** (`lexica-curated-ff`) | `CC0 1.0 / Lexica Project License` | Curated Assignment 016–018 recovery entries (`20`) and Nigerian Adamawa / Pan-Fulfulde starter core entries (`57`) | `77` | Audited all 20 Assignment 016–018 recovery records: normalized canonical `Naggge -> Nagge` (preserving `Naggge` in `word_forms`) and flagged `ff-rec-004` (`A jaaraama`) and `ff-rec-005` (`Ndiyam`) inside `ext.conflict_reviews` as `AWAITING_EXTERNAL_REVIEW`. |
| 2 | **English Wiktionary Fula via Kaikki.org** (`kaikki-en-wikt-ff`) | `CC BY-SA 4.0 & GFDL` | `en.wiktionary` Fula (`ff`) Wiktextract dump: English glosses, IPA (`entriesWithIpa: 90`), etymologies, regional dialect labels & inflections | `1,887` | Extracted English glosses (`english_gloss`), IPA, etymology text, regional tags, and inflected forms (`word_forms`); preserved multi-source disagreements in `conflict_reviews`. |
| 3 | **French Wiktionary Peul via Kaikki.org** (`kaikki-fr-wikt-ff`) | `CC BY-SA 4.0 & GFDL` | `fr.wiktionary` Peul Wiktextract dump: French glosses, IPA & Peul plural/verbal forms | `454` | Enriched overlapping entries with `definition_fr` and kept French-only lemmas as `definition_type = 'french_gloss'` (e.g., `adjarama -> Merci.`) without machine translation. |
| 4 | **Wikidata Lexemes** (`wikidata-q33454`) | `CC0 1.0` | Structured Fula (`Q33454`) & Fulfulde (`Q35022`) lexemes, noun classes (`P5185`), concept links (`P5137`) & forms | `6,371` | Normalized `83` Czech `ď`/`đ` substitution artifacts (`wikidataDCaronNormalized: 83`) into standard hooked `ɗ`, retaining original spellings in `word_forms` and flagging them in `conflict_reviews`. |
| 5 | **Unicode CLDR Fulfulde Latin (`ff`) & Adlam (`ff-Adlm`)** (`unicode-cldr-ff`) | `Unicode-3.0` | Months, weekdays, calendar/time units, territories, languages & currencies in Latin + Adlam | `330` | Paired Latin headwords with native Adlam script (`𞤀–𞤵`, contributing to `459` Adlam-linked entries) and English reference glosses. |
| 6 | **Polyglotta Africana (Sigismund Koelle 1854, via CLDF Lexibank)** (`polyglotta-koelle-1854`) | `CC BY 4.0` | Historical comparative forms across Kano, Goburu, Timbo & Saalum varieties | `940` | Segregated strictly with `Historical (Koelle 1854 · ...)` dialect labels and `unverified_import` verification status so 19th-century comparative transcriptions do not overwrite modern orthography. |
| 7 | **Tatoeba Fulfulde Sentence Corpus** (`tatoeba-ff`) | `CC BY 2.0 FR / CC BY 4.0` | Authentic Pulaar (`fuc`) and Nigerian Fulfulde (`fuv`) bilingual usage sentences | `0` headwords (`examples` in Extended) | Paired authentic bilingual sentences onto matching lemmas in `ext.senses_ext` (`entriesWithExamples: 202`) without creating standalone headword stubs from raw sentences. |

### Share-Alike & Excluded Sources Audit
- Open-licensed dictionary datasets remain segregated from the proprietary LEXICA client bundle (`appVsDataLicensingNote` in `src/config/fulfuldeDictionaryConfig.ts` and `HausaAttributionAndReviewModal.tsx`).
- Scraped websites without verifiable redistribution licenses (e.g., unlicensed web wordlists or proprietary print scans noted in Assignment 015), `glottolog` stubs without lexical glosses, and machine-translated glosses remain strictly excluded.

---

## 2. Schema v4 Dual-Pack Packaging & Audit Results

Built via `scripts/build_fulfulde_schema_v4.py` and audited independently via `scripts/audit_fulfulde_database.py`:

| Artifact | Uncompressed Size | Uncompressed SHA-256 | Compressed (`.db.gz`) Size | Compressed SHA-256 |
|---|---:|---|---:|---|
| `lexica_fulfulde_core.db` / `.db.gz` | `2,756,608` bytes | `4353cc325c46a3e4febe94831b2948476ab0d780afadea137063a510620657a0` | `856,370` bytes | `8d9474a5a813bf58997336a5f037920f23d1242e3fbf7643068a0e90d7174520` |
| `lexica_fulfulde_extended.db` / `.db.gz` | `1,982,464` bytes | `fea83084e9fc93395002f6aef969010118350c9055358e2b4baee0df13242c26` | `395,512` bytes | `9349e6b62fd24ce1b525974bc4100c0e0f07ff2a61e81dd4ff83cae4ab1ecde6` |

### Audited Corpus & Schema v4 Metrics (`fulfulde_pack_manifest.json`)
- **PRAGMA `quick_check` & FTS5 Parity (`audit_fulfulde_database.py`):** `ok` (100% FTS5 parity across all accepted entries; `detail=none` standard `MATCH` queries verified across English, French, Fulfulde Latin, and Adlam lookups).
- **Accepted Entries:** `10,059` (`9,617` distinct headwords; `9,278` distinct normalized lemmas)
- **Total Senses (`ext.senses_ext`):** `11,810` (`10,059` primary senses in Core)
- **Total Word Forms (`word_forms`):** `5,837` (inflected plurals/verb grades, Adlam variants, historical Koelle/Wikidata variant forms such as `Naggge -> Nagge`)
- **Definition Type Breakdown:**
  - `bilingual_explanation`: `80`
  - `english_gloss`: `9,525`
  - `french_gloss`: `454`
  - `fulfulde_monolingual`: `0`
  - `machine_translated`: `0`
- **Enrichment & Review Metrics:** `459` entries with Adlam script variants (`headwordScriptVariant`); `202` entries with bilingual examples; `90` entries with IPA; `83` Wikidata `ď`/`đ` artifacts normalized & preserved; `349` multi-source conflicts logged in `ext.conflict_reviews`.
- **Verification Counts:** `human_verified: 75` (internal Assignment 016–018 audit only — **not** external native-speaker verified), `conflict_flagged: 305`, `community_reviewed: 8,739`, `unverified_import: 940`.

---

## 3. Application & Native Android Integration

- **Native Android Plugin (`android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java`):** Extended multi-pack routing for `'ff'` (`lexica_fulfuldeSQLite.db` / `lexica_fulfulde_extended.db`) with resumable gzip download, dual SHA-256 verification, fast staging validation, and isolated Core/Extended removal.
- **Configuration & Services:**
  - `src/config/fulfuldeDictionaryConfig.ts`: Production Schema v4 manifest (`ff-lexica-schema-v4`, release `prototype-ff-core-v0.8.0`), SHA-256 validation, and feature toggle.
  - `src/services/fulfuldePackService.ts`: Lifecycle service managing Core + Extended status, install, cancel, verify, and remove.
  - `src/services/fulfuldeSqliteRepository.ts`: Schema v4 SQLite repository (`ff-sqlite-<id>`) using `CapacitorSQLite` non-conformed connection open/close, coalesced connection lock, exact hooked letters (`ɓ`, `ɗ`, `ƴ`, `ŋ`, `ɲ`, `ñ`), flexible ASCII folding, Adlam `script_variant` lookup, case-insensitive `word_forms` variant lookup, FTS5 `detail=none` reverse EN/FR search, Extended attachment/hydration, and conflict review queue.
  - `src/services/fulfuldeSearchCoordinator.ts`: Unified search coordinator enforcing strict non-fallback on Android native (`status: 'language_not_installed'` when Core is absent; explicit `'error'` on SQLite/bridge failure).
- **UI Components:**
  - `src/App.tsx`: Subscribes to `fulfuldePackService` and hydrates `^ff-sqlite-\d+$` saved/selected entries.
  - `src/components/LanguageLibraryScreen.tsx`: Full Fulfulde Core + Extended pack management, storage telemetry, install/verify/cancel/remove controls, benchmark action, and `'ff'` Attribution/Conflict modal trigger (`ff-lexica-schema-v4-proto` prototype ID remains completely absent).
  - `src/components/DictionaryScreen.tsx` & `src/components/HomeScreen.tsx`: Debounced request-ID-guarded Fulfulde SQLite searches with guaranteed `finally` loading reset, `Exact hooked/accents` vs `Flexible orthography` toggle, Fulfulde hooked-letter alphabet strip, split FF/EN/FR sense rendering, `genderOrClass` badge, pagination, Install CTA, and Retry action.
  - `src/components/WordDetailModal.tsx` & `src/components/HausaAttributionAndReviewModal.tsx`: Split Fulfulde/English/French sense rendering, gloss-only transparency notice with explicit `AWAITING_EXTERNAL_REVIEW` badge, and multi-source attribution + conflict review modal for `'ff'`.

---

## 4. Verification Summary & Delivery Status

- **Database Audit (`python3 scripts/audit_fulfulde_database.py`):** Passed (`entries=10059, distinct=9617, senses=11810, adlam=459, conflicts=349, recovery_20=OK, fts5_parity=OK`).
- **Full Test Suite (`npm test`):** All `14 / 14` suites passed, including `tests/fulfulde-runtime-integration.test.ts` (`6 / 6` passed), `tests/fulfulde-lexicography-audit.test.ts` (`6 / 6`), `tests/fulfulde-human-validation.test.ts` (`3 / 3`), and all existing English, Hausa, Yoruba, Arabic, French, and Search Input Regression suites.
- **TypeScript Lint & Production Web + Capacitor Sync:**
  - `npm run lint` (`tsc --noEmit`): Passed (`0` errors).
  - `npm run build` (`vite build`): Passed (`0` errors).
  - `npm run cap:build` (`vite build && cap sync android`): Passed (`dist/` synced into `android/app/src/main/assets/public`).
- **Android Gradle APK / GitHub Release Notes:** JDK/Android SDK (`java`/`gradle`) and GitHub push credentials are not installed in this container, so changes remain committed locally on `feature/fulfulde-dictionary-integration`. Next operational steps on an authenticated workstation:
  1. Push `feature/fulfulde-dictionary-integration` to `origin`.
  2. Publish GitHub Release `prototype-ff-core-v0.8.0` uploading `lexica_fulfulde_core.db.gz`, `lexica_fulfulde_extended.db.gz`, and `fulfulde_pack_manifest.json`.
  3. Trigger `.github/workflows/build-android-apk.yml` (Gradle Debug APK build & verification).
