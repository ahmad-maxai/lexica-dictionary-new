# Assignment 035 — Universal Dictionary Backup, Restore & Chinese Dictionary Integration

**Date:** 2026-12-29  
**Target Feature Branch:** `feature/assignment-035-universal-backup-chinese`  
**Parent Baseline:** `feature/fulfulde-dictionary-integration` (`ca10a4e94cea1a3cd3a58f2f21611616dc099fd0`)  
**Protected Branches (Untouched):**
- `main`: `0674331ffc664de3af259df15865edbef634f47d`
- `feature/french-dictionary-integration`: `ea587c9bd5bf4b4153ce6c049b6bd5332fa929ec`
- `feature/fulfulde-dictionary-integration`: `ca10a4e94cea1a3cd3a58f2f21611616dc099fd0`

**Target GitHub Release Tag:** `prototype-zh-core-v0.9.0`

---

## PART A — Universal Offline Backup & Restore (Format v2)

### 1. Root Cause of English-Only Backups
- All installed offline SQLite dictionary packs live in `getContext().getNoBackupFilesDir() + "/lexica_packs/"` across **7 languages × 2 layers (Core & Extended = 14 DB files)**.
- Previously, `EnglishPackInstallerPlugin.java` (`BACKUP_FORMAT_VERSION = 1`) hardcoded `exportBackup` and `importBackup` solely to `lexica_englishSQLite.db`, omitting `lexica_english_extended.db` and all other 6 languages (`ha`, `yo`, `ff`, `ar`, `fr`, `zh`).
- `LanguageLibraryScreen.tsx` only passed `{ includeEnglishPack: englishStatus.installed }`.
- `backupService.ts` previously trusted `bundled_state.json` directly when calling `dictionaryDb.setPackInstalled(...)` and only refreshed English pack status on restore.

### 2. Universal Backup Format v2 Specification (`.lexicabackup`)
- **Format identifier:** `lexica-offline-backup` (`formatVersion: 2`; backward-compatible restore for `formatVersion: 1`).
- **Supported pack registry (`ALL_PACK_SPECS`, 14 SQLite files):**
  - English (`en`): `lexica_englishSQLite.db`, `lexica_english_extended.db`
  - Hausa (`ha`): `lexica_hausaSQLite.db`, `lexica_hausa_extended.db`
  - Yoruba (`yo`): `lexica_yorubaSQLite.db`, `lexica_yoruba_extended.db`
  - Fulfulde (`ff`): `lexica_fulfuldeSQLite.db`, `lexica_fulfulde_extended.db`
  - Arabic (`ar`): `lexica_arabicSQLite.db`, `lexica_arabic_extended.db`
  - French (`fr`): `lexica_frenchSQLite.db`, `lexica_french_extended.db`
  - Chinese (`zh`): `lexica_chineseSQLite.db`, `lexica_chinese_extended.db`
- **Archive layout:**
  - `manifest.json` — `formatVersion`, `appVersion`, `createdAtIso`, `backupScope` (`full` | `selective`), `selectedLanguages`, `languageInventory`, `bundledStateBytes`, `bundledStateSha256`, `packsCount`, `totalUncompressedBytes`, `packs[]` (each recording `lang`, `packId`, `layer`, `filename`, `archiveEntry`, `compressedBytes`, `uncompressedBytes`, `sha256`, `schemaVersion`, `datasetVersion`), plus legacy `includesEnglishSqlite` & `englishPack` metadata when English Core is included.
  - `bundled_state.json` — user preferences, saved words, recent searches, collections, and pack metadata.
  - `packs/<lang>/<filename>` — non-empty, validated SQLite database files streamed directly via 32 KB buffers (`ZipOutputStream` with `Deflater.BEST_SPEED`).
- **Safety & Atomic Restore Guarantees:**
  - Read-only `inspectBackup` parses only `manifest.json` (supports v1 and v2) before modifying device storage.
  - Path traversal protection blocks `..`, `\`, and leading `/`; archive entries are validated strictly against the `ALL_PACK_SPECS` allowlist.
  - Every extracted database is staged inside `backup_stage/`, verified for exact byte length + SHA-256 checksum + SQLite `PRAGMA quick_check = ok` + schema checks before touching any active database.
  - Multi-file atomic swap uses `.bak` backups and reverses in full rollback order if any step fails.
  - After native restore, `backupService.ts` calls `refreshAllLanguagePackStatuses()` across all 7 pack services and passes `verifiedInstalledOverride` so a pack is **never** marked installed merely because its name appeared in the manifest.
- **Full & Selective Support:**
  - Users can choose Full vs Selective language backup, toggle Extended companion databases, inspect an archive prior to restoring, and restore all or a subset of included languages completely offline.

---

## PART B — Genuine Offline Chinese (`zh`) Dictionary (Schema v4)

### 1. Open-Licensed Source Corpus Register
Downloaded and compiled with `/scripts/build_chinese_schema_v4.py`, audited with `/scripts/audit_chinese_database.py`:

| Source | Dataset Version | License | Role |
|---|---|---|---|
| CC-CEDICT (MDBG / Paul Andrew Denisowski) | `1.0 (2026-12-29T05:38:59Z)` | CC BY-SA 4.0 | Traditional & Simplified headwords, Pinyin, measure words (`CL:`), character variants, idioms & English senses |
| English Wiktionary Chinese via Kaikki.org | `2026-12-29` | CC BY-SA 4.0 & GFDL | POS tags, Mandarin IPA, Bopomofo/Zhuyin, etymologies, usage examples, synonyms, antonyms & compounds |
| Make Me a Hanzi (Unihan + CJKlib) | `master (dictionary.txt)` | LGPL-3.0-or-later | Character radicals, IDS decomposition & structural etymology hints (segregated `characters` table) |

### 2. Artifact Checksums & Sizes (`chinese_pack_manifest.json`)

| Artifact | Size (bytes) | SHA-256 | Integrity |
|---|---:|---|---|
| `lexica_chinese_core.db` | `85,393,408` | `877e6dcc40bf1c23ba560f3819623be80aafbf76b9d7480ab21d15dd61d6e662` | `PRAGMA quick_check = ok` |
| `lexica_chinese_core.db.gz` | `32,384,882` | `f20cd65a17863ee149d34391120b34e0ebe15765374f6beb2d4435aeb4967fce` | Verified |
| `lexica_chinese_extended.db` | `153,591,808` | `a6da8d318e4a1c77b6f3d873776655f0e7e2b35bfc06dcb3eaf4e67e2b0f8657` | `PRAGMA quick_check = ok` |
| `lexica_chinese_extended.db.gz` | `24,703,339` | `9e7aabb56fbf1f252826b6e0224b7843196f4fcae383045a247f605397bf4c59` | Verified |

### 3. Corpus Metrics (`scripts/audit_chinese_database.py` — PASSED)
- Accepted entries: `125,680` (`distinctHeadwords: 121,902`, `distinctTraditional: 123,100`, `distinctNormalizedLemmas: 86,968`)
- Entry segregation: `13,492` characters, `101,401` words, `10,787` expressions/idioms, `1,243` entries with measure words (`CL:`)
- Senses: `198,402` (`125,680` Core primary senses)
- Word forms: `332,361`
- Make Me a Hanzi characters metadata: `9,574`
- Entries with examples: `14,758` · with IPA: `81,230` · with etymology: `14,243` · Kaikki-enriched: `80,870`
- Conflict review QA queue: `5,000`
- Machine-translated / fabricated entries: `0`

### 4. Android & UI Integration
- `EnglishPackInstallerPlugin.java`: added `isChinese(call)` (`lexica_chineseSQLite.db` / `lexica_chinese_extended.db`) plus Universal Backup Format v2 across all 7 languages.
- TypeScript services: `chineseDictionaryConfig.ts`, `chinesePackService.ts`, `chineseSqliteRepository.ts` (Simplified/Traditional/variant Hanzi search, toned/numbered/toneless/compact/`ü↔u/v` Pinyin search, FTS5 English reverse lookup, Forward Maximum Matching segmentation, `entryKind` filter, lowercase-over-surname tie ranking, Extended companion attachment & conflict QA queue), `chineseSearchCoordinator.ts` (strict non-fallback on Android native), and `backupService.ts`.
- UI screens: `App.tsx`, `HomeScreen.tsx`, `DictionaryScreen.tsx` (tone toggle, `entryKind` filter, segmentation chips, pagination including `sqlite-zh`), `WordDetailModal.tsx` (Pinyin, Zhuyin, clickable `CL:` measure words, Make Me a Hanzi radical/IDS cards, word segments), `HausaAttributionAndReviewModal.tsx` (`'zh'` mode), and `LanguageLibraryScreen.tsx` (Chinese Core/Extended install card + Universal Backup v2 controls).

---

## Verification Results
- `npm test`: **All 16 test suites passed (exit code 0)**, including:
  - `tests/chinese-runtime-integration.test.ts`: **12/12 passed**
  - `tests/universal-backup-restore.test.ts`: **11/11 passed**
  - All existing English, Hausa, Yoruba, Fulfulde, Arabic, and French suites passed.
- `tsc --noEmit` (`npm run lint`): **0 errors**.
- `vite build` & `npm run cap:build` (`vite build && cap sync android`): **Succeeded** (`dist/assets/index-DjEo4GfT.js`, synced to Android in `0.225s`).
- Issues caught and resolved during verification:
  - `WordDetailModal.tsx`: fixed `characterInfo` (array) and `wordSegments` (`string[]`) rendering to match `WordEntry`.
  - `DictionaryScreen.tsx`: mapped `segmentSentence` strings to `{ text }` chips and added `sqlite-zh` to the paginated Load More button condition.
  - `chineseSqliteRepository.ts`: expanded `v` ↔ `u:` / `ü` / `u` Pinyin variants for numbered queries (e.g. `nv3` → `女` `nu:3`) and ranked lowercase common-word Pinyin entries ahead of capitalized surnames on score ties (e.g. `书` `shū` before `Shū`).

---

## Publishing & Android APK Build (Verified)
- **Feature Branch:** `feature/assignment-035-universal-backup-chinese`
- **Published Commit SHA:** `5c8e930d45c935e5c2a4daacd0b11d68f2217656`
- **Protected Branches (Verified Untouched):**
  - `main`: `0674331ffc664de3af259df15865edbef634f47d`
  - `feature/french-dictionary-integration`: `ea587c9bd5bf4b4153ce6c049b6bd5332fa929ec`
  - `feature/fulfulde-dictionary-integration`: `ca10a4e94cea1a3cd3a58f2f21611616dc099fd0`
- **GitHub Release:** `https://github.com/ahmad-maxai/lexica-dictionary-new/releases/tag/prototype-zh-core-v0.9.0`
  - `lexica_chinese_core.db.gz` (`32,384,882` bytes) — public HTTP `200`
  - `lexica_chinese_extended.db.gz` (`24,703,339` bytes) — public HTTP `200`
  - `chinese_pack_manifest.json` (`3,584` bytes) — public HTTP `200`
- **Android Debug APK Workflow Run:** `https://github.com/ahmad-maxai/lexica-dictionary-new/actions/runs/52558358896` (`completed` / `success`)
  - **Artifact:** `lexica-multilingual-dictionary-debug-apk` (`15,962,341` bytes)
  - **Artifact URL:** `https://api.github.com/repos/ahmad-maxai/lexica-dictionary-new/actions/artifacts/18161376159/zip`
- **Known Limitations:**
  - Uncompressed `lexica_chinese_core.db` (81.4 MB) and `lexica_chinese_extended.db` (146.5 MB) are `.gitignore`d and distributed via compressed GitHub Release assets.
  - On web preview (outside Android native), `.lexicabackup.json` protects preferences, saved words, collections, and pack state; full binary SQLite database backup/restore runs on Android via SAF streaming ZIP I/O.
  - On-device Android end-to-end SAF backup/restore and live pack downloads should be smoke-tested on a physical Android device using the built APK artifact above.
