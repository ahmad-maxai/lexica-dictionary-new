import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

import {
  LEXICA_BACKUP_FORMAT,
  LEXICA_BACKUP_FORMAT_VERSION,
  createWebBackupEnvelope,
  exportOfflineBackup,
  importOfflineBackup,
  inspectOfflineBackup,
  parseAndVerifyWebBackupEnvelope,
  sha256HexUtf8,
} from '../src/services/backupService';
import { englishPackService, type EnglishPackInstallerNative } from '../src/services/englishPackService';
import { offlineLibraryService } from '../src/services/offlineLibraryService';
import { StorageService } from '../src/services/storageService';

// Lightweight in-memory localStorage mock for Node test runner
const memStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, v);
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
      clear: () => memStore.clear(),
    },
    configurable: true,
  });
}

const REPO_ROOT = process.cwd();
const MANIFEST_PATH = path.join(REPO_ROOT, 'dictionary-library', 'manifest.json');
const ANDROID_ASSETS_DIR = path.join(REPO_ROOT, 'android', 'app', 'src', 'main', 'assets', 'dictionary-library');

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

function findPackFile(dirName: string, filename: string): string | null {
  const candidates = [
    path.join(REPO_ROOT, 'dictionary-library', dirName, filename),
    path.join(REPO_ROOT, filename),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).size > 0) return c;
  }
  return null;
}

function streamDecompressGzipSync(gzPath: string, outPath: string): { rawBytes: number; rawSha256: string } {
  const compressed = fs.readFileSync(gzPath);
  const decompressed = zlib.gunzipSync(compressed);
  fs.writeFileSync(outPath, decompressed);
  return {
    rawBytes: decompressed.byteLength,
    rawSha256: crypto.createHash('sha256').update(decompressed).digest('hex'),
  };
}

async function runTests(): Promise<void> {
  console.log('=== Assignment 037: Full Native APK Dictionary Bundle & Backup v3 Tests ===');

  // 1. Manifest structure & honesty checks
  assert.ok(fs.existsSync(MANIFEST_PATH), 'dictionary-library/manifest.json must exist');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  assert.equal(manifest.format, 'lexica-offline-dictionary-library');
  assert.equal(manifest.manifestVersion, 2);
  assert.equal(manifest.libraryVersion, '1.1.0');
  assert.equal(manifest.compressionFormat, 'gzip');
  assert.equal(manifest.apkAssetSuffix, '.bin');
  assert.equal(manifest.distributionStrategy?.recommended, 'full-apk');
  assert.equal(manifest.distributionStrategy?.fullApkBundled, true);
  assert.equal(manifest.distributionStrategy?.requiresCompanionArchive, false);
  assert.equal(manifest.languages.length, 7, 'Must list all 7 languages');
  assert.equal(manifest.totals.totalAvailablePacks, 13, 'Must list exactly 13 genuine published packs');
  assert.equal(manifest.totals.bundledApkPacks, 13, 'Full APK bundle must include all 13 verified packs');

  const enLang = manifest.languages.find((l: { code: string }) => l.code === 'en');
  assert.ok(enLang && enLang.core, 'English Core must be present');
  assert.equal(enLang.extended, null, 'English Extended must be honestly null (not fabricated)');
  assert.ok(
    manifest.unavailablePacks.some((u: { language: string; layer: string }) => u.language === 'en' && u.layer === 'extended'),
    'English Extended must appear in unavailablePacks'
  );
  console.log('  [PASS] Manifest v2/v1.1.0 structure, full-apk strategy & honest English Extended unavailability verified');

  // 2. Android Gradle androidResources noCompress ['bin', 'gz'] outside defaultConfig & all 13 staged .db.gz.bin assets
  const gradleText = fs.readFileSync(path.join(REPO_ROOT, 'android', 'app', 'build.gradle'), 'utf8');
  assert.ok(gradleText.includes('androidResources {'), 'android/app/build.gradle must declare androidResources block');
  assert.ok(
    gradleText.includes("noCompress += ['bin', 'gz']"),
    "android/app/build.gradle must declare noCompress += ['bin', 'gz']"
  );
  const defaultConfigIdx = gradleText.indexOf('defaultConfig {');
  const androidResIdx = gradleText.indexOf('androidResources {');
  assert.ok(defaultConfigIdx >= 0 && androidResIdx > defaultConfigIdx, 'androidResources must sit outside defaultConfig');
  assert.ok(!gradleText.includes("aaptOptions {"), 'Legacy misplaced aaptOptions block should be removed');

  assert.ok(fs.existsSync(ANDROID_ASSETS_DIR), 'Staged Android assets directory must exist');
  const stagedManifest = path.join(ANDROID_ASSETS_DIR, 'manifest.json');
  assert.ok(fs.existsSync(stagedManifest), 'Staged Android assets must include manifest.json');
  let stagedBinCount = 0;
  let stagedBytesTotal = 0;
  for (const lang of manifest.languages) {
    for (const layer of ['core', 'extended'] as const) {
      const p = lang[layer];
      if (!p) continue;
      assert.equal(p.bundledInApk, true, `Pack must declare bundledInApk=true: ${lang.code}:${layer}`);
      assert.ok(
        typeof p.apkAssetPath === 'string' && p.apkAssetPath.endsWith('.db.gz.bin'),
        `Pack apkAssetPath must end with .db.gz.bin: ${lang.code}:${layer} -> ${p.apkAssetPath}`
      );
      const stagedPath = path.join(REPO_ROOT, 'android', 'app', 'src', 'main', 'assets', p.apkAssetPath);
      assert.ok(fs.existsSync(stagedPath), `Staged APK pack missing: ${stagedPath}`);
      const st = fs.statSync(stagedPath);
      assert.equal(st.size, p.compressedSizeBytes, `Staged byte size mismatch for ${p.apkAssetPath}`);
      const magic = Buffer.alloc(2);
      const fd = fs.openSync(stagedPath, 'r');
      fs.readSync(fd, magic, 0, 2, 0);
      fs.closeSync(fd);
      assert.ok(magic[0] === 0x1f && magic[1] === 0x8b, `Staged pack missing GZIP magic 1f 8b: ${p.apkAssetPath}`);
      assert.equal(sha256File(stagedPath), p.compressedSha256, `Staged SHA mismatch for ${p.apkAssetPath}`);
      stagedBinCount += 1;
      stagedBytesTotal += st.size;
    }
  }
  assert.equal(stagedBinCount, 13, 'Exactly 13 full-bundle .db.gz.bin packs must be staged in Android assets');
  assert.equal(stagedBytesTotal, manifest.totals.totalCompressedBytes, 'Staged total bytes must match manifest');

  // Ensure zero raw .db or raw .db.gz files linger in staged Android assets
  const findAllFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...findAllFiles(full));
      else out.push(full);
    }
    return out;
  };
  const stagedFiles = findAllFiles(ANDROID_ASSETS_DIR);
  const rawDbFiles = stagedFiles.filter((f) => f.endsWith('.db'));
  const rawGzFiles = stagedFiles.filter((f) => f.endsWith('.db.gz'));
  assert.equal(rawDbFiles.length, 0, `No raw .db files allowed in staged assets: ${rawDbFiles.join(', ')}`);
  assert.equal(rawGzFiles.length, 0, `No raw .db.gz files allowed in staged assets (use .db.gz.bin): ${rawGzFiles.join(', ')}`);
  console.log(
    `  [PASS] Android assets full staging & androidResources noCompress verified (13/13 .db.gz.bin, ${stagedBytesTotal} B, 0 raw .db)`
  );

  // 3. Verify all locally present .db.gz files, selective streaming extraction, PRAGMA quick_check & search
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexica_036_test_'));
  try {
    let verifiedLocalPacks = 0;
    const extractedByKey = new Map<string, { dbPath: string; bytes: number; sha256: string }>();

    for (const lang of manifest.languages) {
      for (const layer of ['core', 'extended'] as const) {
        const p = lang[layer];
        if (!p) continue;
        const src = findPackFile(lang.dirName, p.filename);
        if (!src) {
          assert.equal(lang.compactApkIncluded, false, `Compact pack MUST exist in repo: ${lang.code}:${layer}`);
          continue;
        }
        const compSha = sha256File(src);
        assert.equal(compSha, p.compressedSha256, `Compressed SHA mismatch: ${p.filename}`);
        assert.equal(fs.statSync(src).size, p.compressedSizeBytes, `Compressed size mismatch: ${p.filename}`);

        const outDb = path.join(tmpDir, p.installedFilename);
        const { rawBytes, rawSha256 } = streamDecompressGzipSync(src, outDb);
        assert.equal(rawBytes, p.uncompressedSizeBytes, `Raw size mismatch: ${p.installedFilename}`);
        assert.equal(rawSha256, p.uncompressedSha256, `Raw SHA mismatch: ${p.installedFilename}`);

        // Verify source .db.gz was preserved after extraction
        assert.ok(fs.existsSync(src), `Source library asset must remain intact: ${src}`);

        extractedByKey.set(`${lang.code}:${layer}`, { dbPath: outDb, bytes: rawBytes, sha256: rawSha256 });
        verifiedLocalPacks += 1;
      }
    }
    assert.ok(verifiedLocalPacks >= 11, `Expected at least 11 verified packs locally (found ${verifiedLocalPacks})`);

    // Run SQLite PRAGMA quick_check + real lookup queries via Python sqlite3 for every extracted DB
    const pyCheckScript = `
import json, os, sqlite3, sys
tmp_dir = sys.argv[1]
manifest = json.loads(open(sys.argv[2], encoding="utf-8").read())
checked = []
for lang in manifest["languages"]:
    for layer in ("core", "extended"):
        p = lang.get(layer)
        if not p:
            continue
        db_path = os.path.join(tmp_dir, p["installedFilename"])
        if not os.path.isfile(db_path):
            continue
        conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            qc = conn.execute("PRAGMA quick_check;").fetchone()[0]
            assert qc == "ok", f"quick_check failed for {p['installedFilename']}: {qc}"
            if layer == "core":
                cols = {r[1] for r in conn.execute("PRAGMA table_info(entries);").fetchall()}
                expr = "COALESCE(headword, headword_lower)" if "headword_lower" in cols else "headword"
                row = conn.execute(f"SELECT {expr} FROM entries LIMIT 1;").fetchone()
                assert row and row[0], f"No entries in {p['installedFilename']}"
                cnt = conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0]
                assert cnt == p["acceptedEntries"], f"Entry count mismatch for {lang['code']}: {cnt} vs {p['acceptedEntries']}"
                checked.append(f"{lang['code']}:core({cnt})")
            else:
                tbls = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table';").fetchall()}
                stbl = "senses_ext" if "senses_ext" in tbls else "senses"
                cnt = conn.execute(f"SELECT COUNT(*) FROM {stbl};").fetchone()[0]
                assert cnt == p["totalSenses"], f"Sense count mismatch for {lang['code']}: {cnt} vs {p['totalSenses']}"
                checked.append(f"{lang['code']}:ext({cnt})")
        finally:
            conn.close()
print("SQLITE_OK:" + ",".join(checked))
`;
    const pyOut = execFileSync('python3', ['-c', pyCheckScript, tmpDir, MANIFEST_PATH], {
      encoding: 'utf8',
    }).trim();
    assert.ok(pyOut.startsWith('SQLITE_OK:'), `Unexpected sqlite check output: ${pyOut}`);
    console.log(`  [PASS] Streaming extraction + quick_check + live query verified on ${verifiedLocalPacks} packs`);
    console.log(`         ${pyOut}`);

    // 4. Verify corrupted .db.gz rejection leaves existing active DB intact
    const enCore = extractedByKey.get('en:core');
    assert.ok(enCore, 'en:core must be extracted');
    const corruptGz = path.join(tmpDir, 'corrupt_en.db.gz');
    fs.writeFileSync(corruptGz, Buffer.from('not-a-valid-gzip-stream-payload'));
    assert.throws(() => {
      streamDecompressGzipSync(corruptGz, path.join(tmpDir, 'should_not_exist.db'));
    });
    assert.equal(sha256File(enCore.dbPath), enCore.sha256, 'Active DB must remain unchanged after corrupt extraction');
    console.log('  [PASS] Corrupted .db.gz rejected cleanly without touching active DB');

    // 5. Timing & size benchmark: v2 full embedded ZIP vs v3 deduplicated library-ref ZIP
    const benchScript = `
import json, os, sys, time, zipfile
tmp_dir = sys.argv[1]
manifest = json.loads(open(sys.argv[2], encoding="utf-8").read())
installed = []
for lang in manifest["languages"]:
    for layer in ("core", "extended"):
        p = lang.get(layer)
        if not p: continue
        db_path = os.path.join(tmp_dir, p["installedFilename"])
        if os.path.isfile(db_path):
            installed.append((lang["code"], layer, p, db_path))

v2_zip = os.path.join(tmp_dir, "bench_v2_embedded.lexicabackup")
t0 = time.perf_counter()
with zipfile.ZipFile(v2_zip, "w", compression=zipfile.ZIP_STORED) as zf:
    zf.writestr("manifest.json", json.dumps({"format": "lexica-offline-backup", "formatVersion": 2, "packsCount": len(installed)}))
    zf.writestr("state.json", json.dumps({"savedWordIds": [], "collections": []}))
    for code, layer, p, db_path in installed:
        zf.write(db_path, arcname=f"dbs/{p['installedFilename']}")
v2_ms = (time.perf_counter() - t0) * 1000.0
v2_bytes = os.path.getsize(v2_zip)

v3_zip = os.path.join(tmp_dir, "bench_v3_dedup.lexicabackup")
t1 = time.perf_counter()
packs_meta = []
for code, layer, p, db_path in installed:
    packs_meta.append({
        "lang": code,
        "packLayer": layer,
        "packId": p["packId"],
        "filename": p["installedFilename"],
        "storageMode": "library-ref",
        "libraryAssetPath": p["assetPath"],
        "sha256": p["uncompressedSha256"],
        "uncompressedBytes": p["uncompressedSizeBytes"],
    })
with zipfile.ZipFile(v3_zip, "w", compression=zipfile.ZIP_STORED) as zf:
    zf.writestr("manifest.json", json.dumps({"format": "lexica-offline-backup", "formatVersion": 3, "packs": packs_meta}, indent=2))
    zf.writestr("state.json", json.dumps({"savedWordIds": [], "collections": []}))
v3_ms = (time.perf_counter() - t1) * 1000.0
v3_bytes = os.path.getsize(v3_zip)

print(json.dumps({
    "packs": len(installed),
    "v2Bytes": v2_bytes,
    "v2Ms": round(v2_ms, 2),
    "v3Bytes": v3_bytes,
    "v3Ms": round(v3_ms, 2),
    "reductionPct": round((1 - (v3_bytes / max(1, v2_bytes))) * 100, 4),
}))
`;
    const benchJson = JSON.parse(
      execFileSync('python3', ['-c', benchScript, tmpDir, MANIFEST_PATH], { encoding: 'utf8' }).trim()
    );
    assert.ok(benchJson.v3Bytes < benchJson.v2Bytes / 1000, 'v3 deduplicated backup must be >1000x smaller than v2 embedded');
    console.log(
      `  [PASS] Backup v2 vs v3 benchmark (${benchJson.packs} DBs): ` +
        `v2=${(benchJson.v2Bytes / (1024 * 1024)).toFixed(2)} MiB (${benchJson.v2Ms} ms) -> ` +
        `v3=${benchJson.v3Bytes} B (${benchJson.v3Ms} ms), reduction=${benchJson.reductionPct}%`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 6. Backup service v3 web envelope + backward compatibility with v1 & v2 + corruption rejection
  StorageService.savePreferences({
    savedWordIds: ['en-sqlite-1', 'ha-42'],
    recentSearches: ['book', 'ruwa'],
  });
  const { envelope, serialized } = await createWebBackupEnvelope({ backupScope: 'full' });
  assert.equal(LEXICA_BACKUP_FORMAT_VERSION, 3);
  assert.equal(envelope.formatVersion, 3);
  assert.equal(envelope.format, LEXICA_BACKUP_FORMAT);

  const v3Restored = await parseAndVerifyWebBackupEnvelope(serialized, { replaceExisting: true });
  assert.equal(v3Restored.formatVersion, 3);
  assert.equal(v3Restored.restoredSavedWordsCount, 2);

  // Legacy v1 & v2 envelopes must still parse and verify cleanly
  for (const legacyVer of [1, 2] as const) {
    const stateJson = JSON.stringify(envelope.bundledState);
    const legacyEnvelope = JSON.stringify({
      ...envelope,
      formatVersion: legacyVer,
      bundledStateSha256: await sha256HexUtf8(stateJson),
      bundledStateBytes: new TextEncoder().encode(stateJson).byteLength,
    });
    const res = await parseAndVerifyWebBackupEnvelope(legacyEnvelope, { replaceExisting: true });
    assert.equal(res.formatVersion, legacyVer, `Legacy v${legacyVer} backup must remain restorable`);
  }

  // Corrupted SHA-256 must fail
  const tampered = JSON.parse(serialized);
  tampered.bundledState.savedWordIds.push('tampered-id');
  await assert.rejects(
    () => parseAndVerifyWebBackupEnvelope(JSON.stringify(tampered), { replaceExisting: true }),
    /BACKUP_CORRUPTED/
  );
  console.log('  [PASS] Backup v3 envelope + legacy v1/v2 compatibility + tamper rejection verified');

  // 7. Native Android bridge contract tests (v3 export dedup, missingLibraryPacks never falsely marked installed)
  const mockNative: EnglishPackInstallerNative = {
    getPackStatus: async () => ({ installed: true, acceptedEntries: 75000, dbSizeBytes: 18546688 }),
    installPack: async () => ({ installed: true }),
    cancelInstall: async () => ({ cancelled: true }),
    removePack: async () => ({ removed: true, availableBytes: 1000000000 }),
    verifyInstalledPack: async () => ({ installed: true, acceptedEntries: 75000 }),
    getMemoryMetrics: async () => ({
      javaHeapUsedBytes: 1,
      javaHeapMaxBytes: 10,
      nativeHeapAllocatedBytes: 1,
      systemAvailMemBytes: 10,
      systemTotalMemBytes: 20,
      lowMemory: false,
    }),
    getOfflineLibraryStatus: async () => offlineLibraryService.getCachedStatus(),
    exportBackup: async (opts) => {
      assert.equal(opts.forceEmbedAll, false);
      return {
        exported: true,
        formatVersion: 3,
        backupScope: 'full',
        packsCount: 2,
        embeddedPacksCount: 1,
        libraryRefPacksCount: 1,
        deduplicatedSavedBytes: 18546688,
        totalUncompressedBytes: 22392832,
        totalEmbeddedBytes: 3846144,
        languageInventory: ['en', 'ha'],
        packs: [
          {
            lang: 'en',
            packId: 'en-wiktionary-sqlite',
            packLayer: 'core',
            filename: 'lexica_englishSQLite.db',
            archiveEntry: '',
            storageMode: 'library-ref',
            libraryAssetPath: 'dictionary-library/english/lexica_english_core.db.gz',
            packVersion: '0.4.0-core',
            schemaVersion: 3,
            acceptedEntries: 75000,
            distinctHeadwords: 8843,
            totalSenses: 0,
            uncompressedBytes: 18546688,
            sha256: '8a66010602321ae1db7d03fe788d07e5e787e160959962bb0fc7fe66c1f20d44',
          },
          {
            lang: 'ha',
            packId: 'ha-lexica-schema-v4',
            packLayer: 'core',
            filename: 'lexica_hausaSQLite.db',
            archiveEntry: 'dbs/lexica_hausaSQLite.db',
            storageMode: 'embedded',
            packVersion: '0.5.0-core',
            schemaVersion: 4,
            acceptedEntries: 10201,
            distinctHeadwords: 10055,
            totalSenses: 0,
            uncompressedBytes: 3846144,
            sha256: 'f27c2beac0935124146db25cbc9d4de9ac6c185cf3e403570873bcdc8dbfcc61',
          },
        ],
        includesEnglishSqlite: true,
        englishDbBytes: 18546688,
        englishDbSha256: '8a66010602321ae1db7d03fe788d07e5e787e160959962bb0fc7fe66c1f20d44',
        bundledStateSha256: 'abc',
        uri: 'content://mock/backup.lexicabackup',
      };
    },
    inspectBackup: async () => ({
      format: LEXICA_BACKUP_FORMAT,
      formatVersion: 3,
      appVersion: '1.2.0',
      createdAtIso: new Date().toISOString(),
      backupScope: 'full',
      includesEnglishSqlite: true,
      languageInventory: ['en', 'ha'],
      packsCount: 2,
      embeddedPacksCount: 1,
      libraryRefPacksCount: 1,
      deduplicatedSavedBytes: 18546688,
      totalUncompressedBytes: 22392832,
      packs: [],
    }),
    importBackup: async () => ({
      restored: true,
      formatVersion: 3,
      includesEnglishSqlite: true,
      restoredLanguages: ['en'],
      restoredPacksCount: 1,
      missingLibraryPacks: [
        {
          lang: 'fr',
          packLayer: 'core',
          packId: 'fr-lexica-schema-v4',
          filename: 'lexica_frenchSQLite.db',
          libraryAssetPath: 'dictionary-library/french/lexica_french_core.db.gz',
          reason: 'Companion offline archive not imported on this device.',
        },
      ],
      bundledStateJson: JSON.stringify(envelope.bundledState),
    }),
    addListener: async () => ({ remove: async () => undefined }),
  };

  englishPackService.setTestingOverrides({ platform: 'android', nativeBridge: mockNative });
  try {
    const exp = await exportOfflineBackup({ backupScope: 'full', forceEmbedAll: false });
    assert.equal(exp.formatVersion, 3);
    assert.equal(exp.libraryRefPacksCount, 1);
    assert.equal(exp.embeddedPacksCount, 1);
    assert.equal(exp.deduplicatedSavedBytes, 18546688);

    const insp = await inspectOfflineBackup();
    assert.equal(insp.formatVersion, 3);
    assert.equal(insp.libraryRefPacksCount, 1);

    const imp = await importOfflineBackup({ replaceExisting: true });
    assert.equal(imp.missingLibraryPacks.length, 1);
    assert.equal(imp.missingLibraryPacks[0].lang, 'fr');
    // French must NOT be marked installed when its companion library ref is missing
    assert.equal(StorageService.getPreferences().installedPacks.fr?.installed, false);
  } finally {
    englishPackService.resetTestingOverrides();
  }
  console.log('  [PASS] Native v3 bridge (mixed library-ref/embedded + missingLibraryPacks honesty) verified');

  // 8. OfflineLibraryService static manifest check, UI honesty & Java plugin hygiene
  const staticManifest = offlineLibraryService.getStaticManifest();
  assert.equal(staticManifest.libraryVersion, '1.1.0');
  assert.equal(offlineLibraryService.isLocallyAvailable('en', 'core'), true);
  assert.equal(offlineLibraryService.isLocallyAvailable('en', 'extended'), false);
  assert.equal(offlineLibraryService.isLocallyAvailable('ar', 'core'), true);
  assert.equal(offlineLibraryService.isLocallyAvailable('fr', 'core'), true);
  assert.equal(offlineLibraryService.isLocallyAvailable('zh', 'core'), true);

  // Ensure Companion Archive copy has been removed from Library UI and FirstLaunch modal
  const modalText = fs.readFileSync(path.join(REPO_ROOT, 'src/components/FirstLaunchLibraryModal.tsx'), 'utf8');
  const libraryText = fs.readFileSync(path.join(REPO_ROOT, 'src/components/LanguageLibraryScreen.tsx'), 'utf8');
  assert.ok(!modalText.includes('Import Companion Archive'), 'Modal must not prompt for Companion Archive import');
  assert.ok(!modalText.includes('Requires Companion Archive'), 'Modal must not say Requires Companion Archive');
  assert.ok(!libraryText.includes('Import Companion Archive'), 'Library screen must not prompt for Companion Archive import');
  assert.ok(!libraryText.includes('Requires Companion Archive'), 'Library screen must not say Requires Companion Archive');

  const javaText = fs.readFileSync(
    path.join(REPO_ROOT, 'android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java'),
    'utf8'
  );
  for (const sym of [
    'getOfflineLibraryStatus',
    'importLibraryArchive',
    'extractLibraryPack',
    'extractLibraryPacks',
    'BACKUP_FORMAT_VERSION = 3',
    'missingLibraryPacks',
    'library-ref',
    'streamDecompressLibraryAsset',
    'resolvePackApkAssetPath',
    'isValidGzipStream',
    'findExistingApkAssetPath',
    'bundledCompressedBytes',
    'isFullBundle',
  ]) {
    assert.ok(javaText.includes(sym), `Java plugin missing required symbol: ${sym}`);
  }
  assert.ok(!javaText.includes('JSObject dummy = null;'), 'Stray dummy var must not exist in Java plugin');
  console.log('  [PASS] OfflineLibraryService, UI cleanup & Java plugin contract checks passed');

  console.log('\nALL ASSIGNMENT 037 TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
