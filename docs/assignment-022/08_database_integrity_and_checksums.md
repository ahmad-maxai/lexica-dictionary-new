# LEXICA — Assignment 022: Database Integrity, Compression & Checksums Report

**Pack Manifest:** `arabic_pack_manifest.json`  
**Audit Snapshot:** `docs/assignment-022/arabic_core_audit_report.json`

---

## 1. File Sizes, Compression Ratios & SHA-256 Checksums

| Artifact | Size (Bytes) | Human Size | SHA-256 Checksum |
| :--- | ---: | ---: | :--- |
| `lexica_arabic_core.db` | `106,500,096` | `101.57 MiB` | `071c5792833193ae8b29c24a3de4f65da70d1c6f3e971d5a9f732063ac5653d4` |
| `lexica_arabic_core.db.gz` (`gzip -9`, `mtime=0`) | `30,700,501` | `29.28 MiB` (`71.2%` reduction) | `cf22d7461f606ca2b134099a50b4409f9b0a9305ed651cfb302e74a2a41ac95b` |
| `lexica_arabic_extended.db` | `44,883,968` | `42.80 MiB` | `1ad036020985cf0de75676857a3a98f0ad0e9cb088df95c77473234a7bf02e35` |
| `lexica_arabic_extended.db.gz` (`gzip -9`, `mtime=0`) | `10,418,793` | `9.94 MiB` (`76.8%` reduction) | `01a26c68d7be3ae6871f484f434ea1450410d8a53caf7795f31e136ebc7026eb` |

---

## 2. Independent Verification Checks Executed

1. **Stream Decompression & Bit-Exact Hash Verification:**
   - Decompressed both `lexica_arabic_core.db.gz` and `lexica_arabic_extended.db.gz` independently into temporary storage via Python `gzip.open` and Node.js `zlib.gunzipSync`.
   - Verified decompressed byte lengths (`106,500,096` bytes Core; `44,883,968` bytes Extended) and SHA-256 digests match `arabic_pack_manifest.json` identically (`CORE_DECOMP_OK: True`, `EXT_DECOMP_OK: True`).
2. **SQLite Engine Structural Checks:**
   - `PRAGMA integrity_check;` on Core (`lexica_arabic_core.db`): **`ok`**
   - `PRAGMA integrity_check;` on Extended (`lexica_arabic_extended.db`): **`ok`**
   - `PRAGMA foreign_key_check;` on Core: **`0` violations**
   - Cross-database foreign key parity (`senses_ext` → `entries`): **`0` orphan rows**
3. **Metadata–SQL Reconciliation:**
   - `entries`: `60,060` == `metadata.accepted_entries` == `manifest.acceptedEntries`
   - `DISTINCT headword_lower`: `55,954` == `metadata.distinct_headwords` == `manifest.distinctHeadwords`
   - `senses_ext`: `127,456` == `metadata.total_senses` == `manifest.totalSenses`
   - `word_forms`: `725,247` == `metadata.total_word_forms` == `manifest.totalWordForms`
   - `conflict_reviews`: `4,221` == `metadata.conflict_count` == `manifest.conflictCount`
   - `entries_fts`: `60,060` indexed rows (`100%` parity with `entries`)
   - `machine_translated`: `0` rows across both databases.
