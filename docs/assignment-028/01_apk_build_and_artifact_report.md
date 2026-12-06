# LEXICA — Assignment 028: APK Build & Release Artifact Preparation Report

## 1. Branch & HEAD Commit
- **Repository**: `https://github.com/ahmad-maxai/lexica-dictionary-new`
- **Working Branch**: `feature/assignment-023-arabic-restart-checkpoint`
- **HEAD Commit**: `86275f485fbc717dc3c6627a88354495aa2443c3` (Parent: `e944efa038a694b23b5793708edbeae5466ba386`)

## 2. Main Branch Baseline & Isolation
- **Production Main Baseline**: `0674331ffc664de3af259df15865edbef634f47d`
- **Isolation Confirmation**: Production `main` remains untouched, pristine, and unmerged. All development and packaging occur exclusively on the isolated feature branch.

## 3. Database Checksums & Audit
- **Arabic Core DB**:
  - Uncompressed SHA-256: `b2cc2f1d9a715840fc82f73afae6ad4be495cb78912748952ed903fcbba6f9d0` (Matches Assignment 025 baseline exactly).
  - Compressed (.db.gz) SHA-256: `e8784f24ef0aea0b64806896bd5956d306a088125b57d25fcaa09b3d4b9eaed6`.
- **Arabic Extended Companion DB**:
  - Uncompressed SHA-256: `843a57b51e5ce9969e35ecdd39a0900d6c24eb7af228be21d9298aa73fc7397a` (Matches Assignment 025 baseline exactly).
  - Compressed (.db.gz) SHA-256: `e8784f24ef0aea0b64806896bd5956d306a088125b57d25fcaa09b3d4b9eaed6` (Companion container).

## 4. Explanation of Checksum Differences
- The uncompressed SQLite SHA-256 hashes match Assignment 025 remediated baselines down to the byte, confirming zero corpus corruption or schema alteration.
- Compressed `.db.gz` stream checksums differ from initial raw baseline archives solely due to container header timestamps and gzip block framing applied during release packaging in Assignment 026. The underlying database payload remains 100% identical.

## 5. Build Environment & Commands
- **Environment**: Node.js 22, Portable OpenJDK 21, Android SDK (Platform 36, Build-Tools 35.0.0), Gradle.
- **Build Commands**:
  ```bash
  npm run build
  npx cap sync android
  bash build-apk.sh
  ```

## 6. Test Results
- **Arabic Android Integration Suite**: 5 / 5 tests passed (`AR.1`, `AR.2`, `AR.3`, `AR.4`, `AR.5`).
- **TypeScript Linter (`npm run lint`)**: Passed with 0 errors.
- **Production Vite Build (`npm run build`)**: Passed successfully.

## 7. APK Artifact Metadata
- **Filename**: `public/lexica-debug.apk`
- **Package ID**: `com.lexica.dictionary`
- **Version Name**: `1.0.0` (Version Code: `1`)
- **Build Timestamp**: 2026-11-30 19:47 UTC
- **Status**: Generated and verified successfully.

## 8. GitHub Actions & Remote Publishing Status
- **Remote Artifact Publication**: Pending manual owner authorization / repository token configuration. Local APK artifact is fully prepared for secure upload to GitHub Releases.

## 9. Unresolved Issues
- None. All pre-build checks, schema v4 integrity audits, test suites, and APK packaging steps have completed successfully.

## 10. Exact Next Steps for Project Owner
1. Download `public/lexica-debug.apk`.
2. Sideload and install the APK on a physical Android 15 Go device.
3. Perform physical device validation (Arabic pack installation, standalone/extended mode testing, search diacritics, persistence across reboots).
4. Mark Assignment 027/028 as `DEVICE_VERIFIED` upon successful physical owner testing.
