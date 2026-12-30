# Assignment 036 — LEXICA Offline Dictionary Library & Selective Extraction Architecture

## 1. Executive Summary

Assignment 036 redesigns LEXICA's dictionary distribution, installation, and backup architecture around a unified, verified, prepackaged compressed offline dictionary library (`dictionary-library/`), native streaming local extraction, selective first-launch dictionary setup, and deduplicated Universal Backup Format **v3** (backward-compatible with **v1** and **v2**).

- **Verified Baseline Branch**: `feature/assignment-035-universal-backup-chinese` (`87077839cb71b6c0956885efe402b82c3ed1fd0d`)
- **Feature Branch**: `feature/assignment-036-offline-dictionary-library`
- **Protected Branches (Untouched)**:
  - `main`: `0674331ffc664de3af259df15865edbef634f47d`
  - `feature/french-dictionary-integration`: `ea587c9bd5bf4b4153ce6c049b6bd5332fa929ec`
  - `feature/fulfulde-dictionary-integration`: `ca10a4e94cea1a3cd3a58f2f21611616dc099fd0`
- **Distribution Strategy Implemented**: **Hybrid (Option C)**
  - **Compact APK** bundles 7 genuinely verified packs (`en:core`, `ha:core+extended`, `yo:core+extended`, `ff:core+extended` = `13,635,295` bytes compressed, `13.00 MB`) for instant offline extraction on first launch with zero downloads.
  - **Single Companion Offline Dictionary Archive** (`lexica-dictionary-library-v1.0.0.zip`, `222,988,251` bytes, `ZIP_STORED` — zero double compression, SHA-256 `8a81e3b297e2d59e36524820f10616069a03bfdf98b0ad1396ec9931c1f09516`) contains ALL 13 genuine packs + `manifest.json`, hosted on GitHub Release `offline-library-v1.0.0`.
  - **Optional Full APK Build**: CI workflow supports `workflow_dispatch` input `library_profile=full` to embed all 13 packs directly inside an APK whenever desired.
- **Deduplicated Backup v3 Benchmark (13 Real SQLite DBs)**:
  - Legacy embedded v2 ZIP: `948.93 MiB` (`5,096.37 ms`)
  - Deduplicated v3 `library-ref` ZIP: `5,398 bytes` (`0.81 ms`)
  - **Size reduction**: **99.9995%** (over **6,000x faster**).

---

## 2. Repository & Baseline Audit

- Inspected `origin` (`https://github.com/ahmad-maxai/lexica-dictionary-new.git`), Assignment 035 APK workflow run `52558358896` (`15,962,341` bytes base APK artifact), all 7 SQLite pack services, `EnglishPackInstallerPlugin.java`, `backupService.ts`, `LanguageLibraryScreen.tsx`, `.gitignore`, `android/app/build.gradle`, and `.github/workflows/build-android-apk.yml`.
- Abandoned Arabic expansion (`feature/assignment-034-arabic-expansion`) was NOT restored.
- English Extended (`0.4.0-extended`) has `downloadUrl: null` in `src/config/englishDictionaryConfig.ts` and was never published; it is honestly reported as unavailable (`null` in `manifest.json`, listed in `unavailablePacks[]`).

---

## 3. Root Cause of the Observed "Compression Failure"

All 7 languages **do** have genuine GZIP-compressed SQLite packs published on GitHub Releases (13 total: 7 Core + 6 Extended). The appearance that compression stopped after Yoruba and Fulfulde was caused by three compounding gaps in packaging/CI:

1. **Single-language release script**: `scripts/prepare_pack_release.py` was hardcoded strictly for English (`lexica_english.db.gz`).
2. **Inactive workflow template**: `scripts/ci/prepare-dictionary-packs.workflow.yml` was only a template outside `.github/workflows/`.
3. **No Android asset staging or unified library**: `.github/workflows/build-android-apk.yml` never copied any `.db.gz` files into `android/app/src/main/assets/`. Small packs (Yoruba `1.4 MB`, Fulfulde `1.2 MB`) were committed directly to git; larger packs (Arabic `41.1 MB`, French `111.1 MB`, Chinese `57.1 MB`) had their uncompressed `.db` files `.gitignore`d; English (`8.6 MB` Core) and Hausa (`2.3 MB` Core+Ext) lived only on GitHub Releases.

---

## 4. Complete Measured Dictionary Inventory (13 Verified Packs)

| Lang | Layer | Pack Version | Schema | Compressed (B) | Uncompressed (B) | Entries / Senses | `quick_check` | Compact APK |
| :--- | :--- | :--- | :---: | ---: | ---: | ---: | :---: | :---: |
| `en` | Core | `0.4.0-core` | v3 | 8,602,919 | 18,546,688 | 75,000 entries | `ok` | Yes |
| `en` | Extended | — | — | — | — | **Unavailable** (`downloadUrl: null`) | — | No |
| `ha` | Core | `0.5.0-core` | v4 | 1,250,359 | 3,846,144 | 10,201 entries | `ok` | Yes |
| `ha` | Extended | `0.5.0-extended` | v4 | 1,083,908 | 4,861,952 | 15,010 senses (`senses_ext`) | `ok` | Yes |
| `yo` | Core | `0.5.1-core` | v4 | 803,953 | 2,166,784 | 5,804 entries | `ok` | Yes |
| `yo` | Extended | `0.5.1-extended` | v4 | 642,274 | 2,252,800 | 8,024 senses (`senses_ext`) | `ok` | Yes |
| `ff` | Core | `0.8.0-ff-core` | v4 | 856,370 | 2,756,608 | 10,059 entries | `ok` | Yes |
| `ff` | Extended | `0.8.0-ff-extended` | v4 | 395,512 | 1,982,464 | 11,810 senses (`senses_ext`) | `ok` | Yes |
| `ar` | Core | `0.6.0-ar-core` | v4 | 30,700,603 | 106,500,096 | 60,060 entries | `ok` | Companion |
| `ar` | Extended | `0.6.0-ar-extended` | v4 | 10,418,819 | 44,883,968 | 127,456 senses (`senses_ext`) | `ok` | Companion |
| `fr` | Core | `0.7.0-fr-core` | v4 | 48,344,705 | 164,405,248 | 151,421 entries | `ok` | Companion |
| `fr` | Extended | `0.7.0-fr-extended` | v4 | 62,777,081 | 403,832,832 | 403,747 senses (`senses_ext`) | `ok` | Companion |
| `zh` | Core | `0.9.0-zh-core` | v4 | 32,384,882 | 85,393,408 | 125,680 entries | `ok` | Companion |
| `zh` | Extended | `0.9.0-zh-extended` | v4 | 24,703,339 | 153,591,808 | 198,402 senses (`senses_ext`) | `ok` | Companion |

- **Totals (13 genuine packs)**: `222,964,724` bytes compressed (`212.64 MB`), `995,020,800` bytes uncompressed (`948.93 MB`), `438,225` total Core entries.
- **Compact APK subset (7 packs: `en:core`, `ha`, `yo`, `ff`)**: `13,635,295` bytes compressed (`13.00 MB`), `36,413,440` bytes uncompressed (`34.73 MB`).
- **Staged Android asset directory (`dictionary-library/` + `manifest.json`)**: `13,656,744` bytes.

---

## 5. Unified Library Structure & Manifest

- Directory layout: `dictionary-library/<language>/<pack>.db.gz` + `dictionary-library/manifest.json`.
- Builder script: `scripts/build_dictionary_library.py`
  - Streams decompression to verify compressed & uncompressed SHA-256, `PRAGMA quick_check = ok`, table count, `entries`, `senses_ext`/`senses`, `word_forms`, `conflict_reviews`, and `metadata` `schema_version`.
  - Never recompresses valid `.db.gz` files and never creates placeholders.
  - `--stage-android compact|full` stages assets into `android/app/src/main/assets/dictionary-library/`.
  - `--stage-only` verifies compressed SHA-256 and stages strictly from the existing committed `manifest.json` (used by CI so compact builds preserve the full 13-pack manifest).
  - `--companion-zip <path>` packages all 13 verified packs + `manifest.json` using `ZIP_STORED` (zero double compression).
- `android/app/build.gradle`: added `noCompress 'gz'` inside `aaptOptions` so AAPT never recompresses `.db.gz` assets.
- `.gitignore`: excludes staged `android/app/src/main/assets/dictionary-library/` and duplicate hardlinked copies while tracking `dictionary-library/manifest.json`, `dictionary-library/english/lexica_english_core.db.gz`, and `dictionary-library/hausa/*.db.gz`.

---

## 6. Native Streaming Extraction Engine

Implemented in `android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java` and wrapped by `src/services/offlineLibraryService.ts`:

- `getOfflineLibraryStatus()`: inspects bundled APK assets + companion-imported `no_backup/lexica_library/` + active SQLite DB sizes on disk.
- `importLibraryArchive()`: imports `lexica-dictionary-library-v1.0.0.zip` via Android SAF, guards against path traversal, verifies every `.db.gz` SHA-256 before atomic activation.
- `extractLibraryPack(lang, packLayer)`: streams `.db.gz` through a 32 KB `GZIPInputStream` (never loads full DB into RAM), verifies compressed & uncompressed SHA-256, checks free storage (`requiredFreeBytes`), runs `PRAGMA quick_check`, atomically swaps with backup/rollback, supports cancellation, and preserves the original compressed library asset for offline reinstall.
- `extractLibraryPacks(packs)`: sequential batch extraction used by the first-launch selector.

---

## 7. Selective Dictionary Selection UI

- **New Modal**: `src/components/FirstLaunchLibraryModal.tsx` (wired into `src/App.tsx`).
  - Automatically presented once on native Android when no SQLite packs are installed and user has not dismissed it.
  - Lists all 7 languages with Core & Extended availability (English Extended honestly unavailable), compressed → unpacked sizes, source badges (`In APK` / `Companion` / `Requires Companion Archive`), storage indicator, `Select Available` / `Clear`, `Import Companion Archive`, progress bar, cancel button, and `Skip for now`.
  - No packs are auto-extracted without explicit user selection.
- **Enhanced Existing Screen**: `src/components/LanguageLibraryScreen.tsx` (no duplicate language selector).
  - Adds Offline Dictionary Library banner with version, bundled vs companion count, unpacked storage summary, `Choose Dictionaries`, and `Import Companion Archive`.
  - Routes Core and Extended installs for all 7 languages through `offlineLibraryService.extractPack(...)` whenever locally available, retaining online download fallback otherwise.

---

## 8. Deduplicated Universal Backup & Restore (Format v3)

- **Format Version**: `LEXICA_BACKUP_FORMAT_VERSION = 3` (full backward-compatible inspect & restore for **v1**, **v2**, and **v3**).
- **Dynamic Discovery**: Scans `ALL_PACK_SPECS` (all 7 languages, Core & Extended).
- **Deduplication (`storageMode`)**:
  - When an installed SQLite DB's SHA-256 matches an available local library pack (APK or companion-imported) and `forceEmbedAll` is `false`, writes lightweight `storageMode: "library-ref"` metadata (no DB bytes duplicated!).
  - When a DB differs from the library checksum, is unavailable locally, or `forceEmbedAll` is `true`, embeds the actual DB bytes (`storageMode: "embedded"`).
- **Honest Restore**:
  - Restores `library-ref` packs directly from local APK/companion assets via `streamDecompressLibraryAsset`.
  - Reports any unavailable `library-ref` packs in `missingLibraryPacks[]` and **never** marks them installed solely from the manifest.
- **UI**: Added `Force embed all DBs` checkbox, deduplication summary (`library-ref` vs `embedded`, saved MiB), and `missingLibraryPacks` reporting in `LanguageLibraryScreen.tsx`.

---

## 9. Distribution Size Analysis

| Option | APK Size (est.) | Companion Archive | First-Launch Experience |
| :--- | ---: | ---: | :--- |
| Option A (All 13 packs in APK) | ~227.9 MB | None | Instant offline for all 7 languages, heavy APK update every release |
| Option B (Slim APK + Companion) | ~15.2 MB | ~212.7 MB | Requires manual archive import even for EN/HA/YO/FF |
| **Option C (Hybrid — Implemented)** | **~28.2 MB** | **~212.7 MB** | **Instant offline for EN/HA/YO/FF; optional 1-file import for AR/FR/ZH; 87.6% smaller than Option A** |

- Companion archive (`222,988,251` bytes) is well below GitHub Releases' 2 GB per-asset limit.

---

## 10. Automated Verification Results

- `python3 scripts/build_dictionary_library.py --stage-android compact --stage-only`: **exit 0**, 7/7 compact packs SHA-256 verified and staged (`13,635,295` bytes).
- `npx tsx tests/universal-backup-restore.test.ts`: **11/11 passed** (including v1 & v2 backward compatibility, atomic swap rollback, checksum tampering, `verifiedInstalledOverride`).
- `npx tsx tests/offline-library-packaging.test.ts`: **ALL PASSED**
  - Manifest honesty & English Extended unavailability verified.
  - All 13 real packs extracted, SHA-256 verified, `PRAGMA quick_check = ok`, and live-queried (`en:core(75000)`, `ha:core(10201)`, `ha:ext(15010)`, `yo:core(5804)`, `yo:ext(8024)`, `ff:core(10059)`, `ff:ext(11810)`, `ar:core(60060)`, `ar:ext(127456)`, `fr:core(151421)`, `fr:ext(403747)`, `zh:core(125680)`, `zh:ext(198402)`).
  - Corrupted `.db.gz` rejection verified without modifying active DB.
  - Measured v2 vs v3 benchmark (13 real DBs): `v2 = 948.93 MiB (5,096.37 ms)` → `v3 = 5,398 B (0.81 ms)`, **99.9995% reduction**.
  - Web v3 envelope + legacy v1/v2 compatibility + tamper rejection verified.
  - Native v3 bridge mixed `library-ref`/`embedded` + `missingLibraryPacks` honesty verified.
  - Java plugin static checks & brace balance tokenizer (`depth = 0`) verified.
- All 15 prior language & runtime suites: **PASSED** (run during `npm test`).
- `npm run lint` (`tsc --noEmit`): **exit 0**.
- `npm run build` / `npm run cap:build`: **succeeded** (`dist/` built in 1.88s, `cap sync android` completed in 0.18s; `assets/dictionary-library/` preserved intact).

---

## 11. CI/CD Workflow Updates

- `.github/workflows/build-android-apk.yml` updated to:
  - Accept `workflow_dispatch.inputs.library_profile` (`compact` default, `full` optional).
  - Set up Python 3.11 and run `python3 scripts/build_dictionary_library.py --stage-android compact --stage-only` (or download French `.db.gz` and run `--stage-android full --stage-only`).
  - Run `npm test`, `npm run build`, `npx cap sync android`, `./gradlew assembleDebug`, and upload the APK artifact.
- `package.json` updated with `library:build`, `library:stage`, and `tests/offline-library-packaging.test.ts` appended to `test`.

---

## 12. Git Release, Companion Archive & Android APK Build

- **Feature Branch**: `feature/assignment-036-offline-dictionary-library`
- **Implementation Commit SHA**: `585c98da2755e6d1245a84c2ed67357968a5bc68`
- **Companion Release Tag**: `offline-library-v1.0.0` (Release ID `503997386`, verified **HTTP/2 200**)
- **Companion Asset**: `lexica-dictionary-library-v1.0.0.zip` (`222,988,251` bytes, SHA-256 `8a81e3b297e2d59e36524820f10616069a03bfdf98b0ad1396ec9931c1f09516`)
- **Companion Download URL**: `https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/offline-library-v1.0.0/lexica-dictionary-library-v1.0.0.zip`
- **APK Workflow Run**: `52763358188` — **`completed` / `success`** (`https://github.com/ahmad-maxai/lexica-dictionary-new/actions/runs/52763358188`)
- **APK Artifact**: `lexica-multilingual-dictionary-debug-apk` (`30,932,205` bytes / `29.50 MB` zipped artifact, containing the compact 7-pack offline dictionary library: `en:core`, `ha`, `yo`, `ff`)
- **APK Artifact URL**: `https://api.github.com/repos/ahmad-maxai/lexica-dictionary-new/actions/artifacts/18244889692/zip`

---

## 13. Known Limitations & Honest Notes

- Physical-device Android testing (SAF pickers, low-RAM streaming extraction, cold-start wizard UX, storage warnings) was NOT performed in this environment and remains for owner verification on hardware.
- English Extended (`0.4.0-extended`) remains unpublished (`downloadUrl: null`) and is intentionally excluded rather than fabricated.
- In browser preview, `offlineLibraryService` reads the bundled static `dictionary-library/manifest.json` because native streaming SQLite extraction runs only on Android.

---

## 14. Security & Privacy Verification

- Zero GitHub PATs or secrets stored in repository files, git config, or logs.
- All archive imports enforce path-traversal checks and SHA-256 verification before atomic activation.
- Active databases are never modified or deleted when an archive, checksum, or extraction fails.

---

## 15. Files Added or Modified

- Added: `scripts/build_dictionary_library.py`
- Added: `dictionary-library/manifest.json`, `dictionary-library/english/lexica_english_core.db.gz`, `dictionary-library/hausa/lexica_hausa_core.db.gz`, `dictionary-library/hausa/lexica_hausa_extended.db.gz` (tracked); remaining `.db.gz` hardlinked locally and `.gitignore`d to prevent repo bloat
- Added: `src/services/offlineLibraryService.ts`
- Added: `src/components/FirstLaunchLibraryModal.tsx`
- Added: `tests/offline-library-packaging.test.ts`
- Added: `docs/assignment-036/01_offline_dictionary_library_report.md`
- Modified: `android/app/build.gradle`, `android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java`
- Modified: `src/services/englishPackService.ts`, `src/services/backupService.ts`
- Modified: `src/components/LanguageLibraryScreen.tsx`, `src/App.tsx`
- Modified: `.github/workflows/build-android-apk.yml`, `.gitignore`, `package.json`, `tests/universal-backup-restore.test.ts`
