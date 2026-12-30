# Assignment 037 — Full Native APK Dictionary Bundling & Offline Extraction Report

## 1. Executive Summary

Assignment 037 resolves the `"0 in APK"` defect discovered in the Assignment 036 Android APK and fulfills the full offline product requirement: **all 13 genuinely available, verified compressed dictionary packs across all 7 languages** (`en:core`, `ha`, `yo`, `ff`, `ar`, `fr`, `zh`) are now **physically bundled verbatim inside the single compiled Android APK** (`app-debug.apk`).

Users can install the single APK, disable internet access completely, and select, unpack, install, search, remove, and reinstall any of the 13 bundled packs offline with zero companion archive download, zero internet dependency, and zero external dictionary import. English Extended (`0.4.0-extended`) remains honestly marked unavailable (`downloadUrl: null`; no placeholder fabricated).

## 2. Branch & Commit Provenance

| Branch | SHA | Status |
| --- | --- | --- |
| `main` | `0674331ffc664de3af259df15865edbef634f47d` | Untouched (protected) |
| `feature/french-dictionary-integration` | `ea587c9bd5bf4b4153ce6c049b6bd5332fa929ec` | Untouched (protected) |
| `feature/fulfulde-dictionary-integration` | `ca10a4e94cea1a3cd3a58f2f21611616dc099fd0` | Untouched (protected) |
| `feature/assignment-036-offline-dictionary-library` (baseline) | `7262c3d0c7bfba14dd6e681503cec4b3ee43f450` | Preserved intact |
| `feature/assignment-037-full-apk-dictionary-bundle` (implementation) | `2a01f696f11c63272a3ab44e33d93dd16bc3dc19` | Published & CI-verified |

## 3. Forensic Root Cause of Assignment 036 `"0 in APK"`

Direct inspection of the actual compiled Assignment 036 `app-debug.apk` (`41,771,472` bytes, GitHub Actions run `52763358188`, artifact `18244889692`) uncovered the exact root cause:

1. **AAPT2 `.gz` stripping & recompression**: Android Gradle Plugin 8.13.0 / `aapt2` automatically decompressed all 7 staged `.db.gz` files, **stripped the `.gz` extension**, and re-deflated them (`compress_type = 8`). For example, `assets/dictionary-library/english/lexica_english_core.db.gz` (`8,602,919` bytes gzip) became `assets/dictionary-library/english/lexica_english_core.db` (`18,546,688` bytes raw, `9,368,361` bytes deflated).
2. **Misplaced Gradle block**: `aaptOptions { noCompress 'gz' }` had been nested inside `defaultConfig { ... }` instead of `android { androidResources { ... } }`.
3. **Runtime lookup failure**: Because `manifest.json` remained intact (`21,009` bytes), the UI displayed `Library v1.0.0` and device free space, while `getContext().getAssets().open(".../*.db.gz")` threw `FileNotFoundException` for every single pack — resulting in `"0 in APK"` and `"Requires Companion Archive"` even for English.

## 4. Packaging & Native Extraction Fix

1. **AAPT2-proof asset naming (`.db.gz.bin`)**: `scripts/build_dictionary_library.py` (`LIBRARY_VERSION = "1.1.0"`, `MANIFEST_VERSION = 2`) stages untouched GZIP bytes using `apkAssetPath = dictionary-library/<lang>/<filename>.bin` (`APK_SAFE_SUFFIX = ".bin"`), keeping the exact original bytes, gzip magic (`0x1f 0x8b`), and SHA-256 checksum.
2. **Correct Gradle configuration**: `android/app/build.gradle` removes the misplaced `aaptOptions` block inside `defaultConfig` and declares top-level `androidResources` with `noCompress += ['bin', 'gz']` and explicit `ignoreAssetsPattern`.
3. **Native Android detection & streaming extraction**: `EnglishPackInstallerPlugin.java` prioritizes the APK's own bundled `dictionary-library/manifest.json`, adds `resolvePackApkAssetPath`, `findExistingApkAssetPath`, and `isValidGzipStream` (checking magic `0x1f 0x8b`), and reports `totalLibraryPacks`, `bundledPacksCount`, `bundledCompressedBytes`, and `isFullBundle` from `getOfflineLibraryStatus()`.
4. **Honest offline UI**: `FirstLaunchLibraryModal.tsx` and `LanguageLibraryScreen.tsx` remove the `"Import Companion Archive"` button, amber companion banner, and `"Requires Companion Archive"` labels, displaying the exact count and compressed size bundled in the APK (`13 bundled in APK · 212.64 MB`).
5. **Automated APK ZIP gate in CI**: `.github/workflows/build-android-apk.yml` defaults `library_profile` to `full`, stages all 13 verified packs directly from repo-tracked `.db.gz` files, runs all tests + build + `cap sync android` + `./gradlew assembleDebug`, and executes `scripts/verify_apk_dictionary_bundle.py` against the compiled `app-debug.apk` before uploading the artifact.

## 5. Build Artifact & Size Comparison

- **GitHub Actions Workflow Run**: `52769507478` (`completed` / `success`) — `https://github.com/ahmad-maxai/lexica-dictionary-new/actions/runs/52769507478`
- **Artifact**: `lexica-multilingual-dictionary-debug-apk` (ID `18248537357`)
- **Artifact ZIP Size**: `236,085,448` bytes (`225.15 MiB`), SHA-256 `c6e1a1150b0d4af8b8bd253cb9f366f616f57af693d2013f5e00b66370d6e196`
- **Compiled `app-debug.apk` Size (Assignment 037)**: **`249,671,699` bytes (`238.11 MiB`)**
- **Compiled `app-debug.apk` SHA-256**: `426b1922d5af0fe741e8b0c554656bb5083be42a0e8be3fe8ddaeba9cb73b902`
- **Assignment 036 Compact `app-debug.apk` Size**: `41,771,472` bytes (`39.84 MiB`)
- **Size Delta (037 vs 036)**: `+207,900,227` bytes (`+198.27 MiB`)
- **Bundled Compressed Library Payload**: `222,964,724` bytes (`212.64 MiB`) across **13 / 13** packs (uncompressed total: `995,020,800` bytes / `948.93 MiB`)

## 6. Independent Verification of Compiled `app-debug.apk` ZIP

The uploaded artifact was downloaded locally and independently audited with `python3 scripts/verify_apk_dictionary_bundle.py /tmp/verify_037_apk/app-debug.apk` (exit code `0`). Every single entry verified: `compress_type == 0` (`ZIP_STORED`), exact byte size match, GZIP magic `0x1f 0x8b`, exact SHA-256 match, and **0** raw `.db` files inside `assets/dictionary-library/`.

| Lang | Layer | APK Asset Entry | ZIP Type | Compressed Bytes | Raw Bytes | Records | Schema | SHA-256 (Compressed) |
| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |
| `en` | core | `assets/dictionary-library/english/lexica_english_core.db.gz.bin` | `0` | 8,602,919 | 18,546,688 | 75,000 entries | v3 | `5c80de4b38765186b8509bd129c8e6de79642e41b020c19a4304eb76e4892788` |
| `en` | extended | *(unavailable — `downloadUrl: null`)* | — | — | — | — | — | Not fabricated |
| `ha` | core | `assets/dictionary-library/hausa/lexica_hausa_core.db.gz.bin` | `0` | 1,250,359 | 3,846,144 | 10,201 entries | v4 | `5a3ca52afceb1565c075f584f511c3e71f129148b13c5a5171c54a7e98dafc0a` |
| `ha` | extended | `assets/dictionary-library/hausa/lexica_hausa_extended.db.gz.bin` | `0` | 1,083,908 | 4,861,952 | 15,010 senses | v4 | `9884ac6d24ece944c66a92499e82c84492b2bd365e9e3059bc650339a5bca9d9` |
| `yo` | core | `assets/dictionary-library/yoruba/lexica_yoruba_core.db.gz.bin` | `0` | 803,953 | 2,166,784 | 5,804 entries | v4 | `d09dc626dbb2a49ba30af6f15465af2115383a5cdcb374125388e043cfbba4bc` |
| `yo` | extended | `assets/dictionary-library/yoruba/lexica_yoruba_extended.db.gz.bin` | `0` | 642,274 | 2,252,800 | 8,024 senses | v4 | `4d51545c3cdf6eca8d8b4ae58fcde630aab8cdf0313788cb11fff456ae907f96` |
| `ff` | core | `assets/dictionary-library/fulfulde/lexica_fulfulde_core.db.gz.bin` | `0` | 856,370 | 2,756,608 | 10,059 entries | v4 | `8d9474a5a813bf58997336a5f037920f23d1242e3fbf7643068a0e90d7174520` |
| `ff` | extended | `assets/dictionary-library/fulfulde/lexica_fulfulde_extended.db.gz.bin` | `0` | 395,512 | 1,982,464 | 11,810 senses | v4 | `9349e6b62fd24ce1b525974bc4100c0e0f07ff2a61e81dd4ff83cae4ab1ecde6` |
| `ar` | core | `assets/dictionary-library/arabic/lexica_arabic_core.db.gz.bin` | `0` | 30,700,603 | 106,500,096 | 60,060 entries | v4 | `e8784f24ef0aea0b64806896bd5956d306a088125b57d25fcaa09b3d4b9eaed6` |
| `ar` | extended | `assets/dictionary-library/arabic/lexica_arabic_extended.db.gz.bin` | `0` | 10,418,819 | 44,883,968 | 127,456 senses | v4 | `6e6d403e5926966fe825d8af01f9b593e847b3d9a4afc5e4d1b8c4ee80d43a46` |
| `fr` | core | `assets/dictionary-library/french/lexica_french_core.db.gz.bin` | `0` | 48,344,705 | 164,405,248 | 151,421 entries | v4 | `664946f85c079aef9227515abaabb106048a5cc76b3a2db95a1f103304611c96` |
| `fr` | extended | `assets/dictionary-library/french/lexica_french_extended.db.gz.bin` | `0` | 62,777,081 | 403,832,832 | 403,747 senses | v4 | `971228e8447218f7f82b61d6e4ad326cf529a7413b2f609b76f0b39699aed604` |
| `zh` | core | `assets/dictionary-library/chinese/lexica_chinese_core.db.gz.bin` | `0` | 32,384,882 | 85,393,408 | 125,680 entries | v4 | `f20cd65a17863ee149d34391120b34e0ebe15765374f6beb2d4435aeb4967fce` |
| `zh` | extended | `assets/dictionary-library/chinese/lexica_chinese_extended.db.gz.bin` | `0` | 24,703,339 | 153,591,808 | 198,402 senses | v4 | `9e7aabb56fbf1f252826b6e0224b7843196f4fcae383045a247f605397bf4c59` |

## 7. Automated Verification Summary

- **TypeScript lint (`tsc --noEmit`)**: Passed (`0` errors)
- **Web production build (`vite build`)**: Passed
- **Capacitor Android sync (`npx cap sync android`)**: Passed (`14` files / `222,987,954` bytes preserved under `android/app/src/main/assets/dictionary-library/`)
- **Java brace-balance check (`EnglishPackInstallerPlugin.java`)**: `depth=0, negative=[], in_str=False, in_blk=False`
- **Full `npm test` (17 suites, incl. updated Assignment 037 packaging suite)**: Passed (`ALL ASSIGNMENT 037 TESTS PASSED`)
  - All 13 packs extracted via streaming gzip, verified with `PRAGMA quick_check == ok` and exact record counts (`en:core=75000`, `ha=10201/15010`, `yo=5804/8024`, `ff=10059/11810`, `ar=60060/127456`, `fr=151421/403747`, `zh=125680/198402`).
  - Corrupted `.db.gz` rejection leaves active DB untouched.
  - Backup v2 vs v3 benchmark (13 DBs): `v2 = 948.93 MiB (5,633.19 ms)` -> `v3 = 5,398 B (0.66 ms)` (`99.9995%` reduction).
  - Legacy v1/v2 backup compatibility and tamper rejection verified.
- **CI Gradle `assembleDebug` & in-CI APK verifier**: Passed (`run 52769507478`)
- **Independent downloaded APK verification**: Passed (`13 / 13` verified, `type=0`, exact sizes & SHA-256)

## 8. Preserved Assignment 036 Capabilities

All Assignment 036 systems remain intact: selective extraction, native streaming gzip decompression, dictionary registry, SHA-256 verification, SQLite integrity validation, atomic installation & rollback, deduplicated backup v3, and legacy v1/v2 backup compatibility.

## 9. Limitations & Owner Device Testing

Physical Android device installation, airplane-mode extraction, runtime search, pack removal/reinstall, and backup/restore checks have **not** been executed in this environment and must be verified on a real Android device by the owner using artifact `18248537357` from run `52769507478`.
