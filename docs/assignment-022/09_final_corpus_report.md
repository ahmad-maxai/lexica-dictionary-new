# LEXICA — Assignment 022: Final Arabic Corpus Recovery Report

**Branch:** `feature/assignment-022-arabic-corpus-recovery`  
**Base Commit (Verified Remote):** `e944efa038a694b23b5793708edbeae5466ba386` (`origin/feature/assignment-018-fulfulde-human-validation`)  
**Production `main` (Verified Untouched):** `0674331ffc664de3af259df15865edbef634f47d`  
**Corpus Recovery Readiness Decision:** **`ARABIC_CORPUS_RECOVERED`**  
**Remote Push & GitHub Actions Status:** **`BLOCKED`** (sandbox environment lacks GitHub PAT/SSH push credentials; local commit verified and ready to push by maintainer)

---

## 1. Recovery Summary

Assignment 022 completely replaced the fabricated Assignment 020–021 synthetic Arabic dataset with a genuine, multi-source, open-licensed **SQLite Schema v4** corpus built reproducibly by `scripts/build_arabic_schema_v4.py`:

- **Verified Scale Exceeding Targets:**
  - **`60,060`** accepted lexical entries (**`55,954`** distinct Arabic headwords; target: `30,000+`)
  - **`127,456`** deduplicated extended senses (`senses_ext`; target: `60,000+`)
  - **`725,247`** genuine Arabic inflected/normalized/root forms (`word_forms`; target: `50,000+`)
  - **`18,939`** entries with genuine native Arabic definitions (`15,384` monolingual + `3,555` bilingual)
  - **`45,775`** entries with verified Arabic roots (`entry_extensions.root`)
  - **`18,261`** entries with IPA transcriptions and **`18,120`** entries with usage examples
  - **`4,221`** cross-source definition differences surfaced transparently in `conflict_reviews`
  - **`0`** synthetic numbered entries, boilerplate phrases, `machine_translated` records, `{{`/`[[` template leaks, self-echoing stubs, or corrupted `U+FFFD` headwords.
- **Populated FTS5 Search Restored:** Resolved both SQLite `unicode61` Arabic harakat limitations and `detail=none` phrase errors, restoring `< 1 ms` vocalized, unvocalized, *hamza*/*tāʾ marbūṭa*/*alif maqṣūra*-normalized, root, inflected-form, and English reverse lookups across all `60,060` entries.
- **Scope Boundaries Respected:**
  - Android UI/APK integration was **not** begun (deferred to post-recovery integration assignment).
  - Pre-existing English, Hausa, Yoruba, and Fulfulde corpora, manifests, and source code remain completely unaltered.
  - `origin/main` (`0674331ffc664de3af259df15865edbef634f47d`) remains untouched.

---

## 2. Verification & Repository Handover

- **Arabic Recovery Test Suite (`tests/arabic-corpus-recovery.test.ts`):** **`6 / 6 PASSED`**
- **Build & TypeScript Verification (`npm run lint`, `npm run build`):** **PASSED**
- **Action Required for Remote Sync:** Push local branch `feature/assignment-022-arabic-corpus-recovery` to `origin` from an authenticated maintainer shell. Because uncompressed `lexica_arabic_core.db` (`101.57 MiB`) exceeds GitHub's `100 MiB` single-file limit, `.gitignore` excludes uncompressed `lexica_arabic_*.db` while tracking the compressed packs (`lexica_arabic_core.db.gz` at `29.28 MiB` and `lexica_arabic_extended.db.gz` at `9.94 MiB`), `arabic_pack_manifest.json`, builder script, tests, and reports. Run `gunzip -k lexica_arabic_core.db.gz lexica_arabic_extended.db.gz` after checkout to materialize the bit-exact SQLite databases locally (`SHA-256` verified).
