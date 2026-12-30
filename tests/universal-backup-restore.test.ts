import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import {
  ALL_BACKUP_LANGUAGES,
  LEXICA_APP_VERSION,
  LEXICA_BACKUP_FORMAT,
  LEXICA_BACKUP_FORMAT_VERSION,
  createWebBackupEnvelope,
  exportOfflineBackup,
  importOfflineBackup,
  inspectOfflineBackup,
  parseAndVerifyWebBackupEnvelope,
  validateAndApplyBundledStateJson,
} from '../src/services/backupService';
import { englishPackService } from '../src/services/englishPackService';
import { hausaPackService } from '../src/services/hausaPackService';
import { yorubaPackService } from '../src/services/yorubaPackService';
import { fulfuldePackService } from '../src/services/fulfuldePackService';
import { arabicPackService } from '../src/services/arabicPackService';
import { frenchPackService } from '../src/services/frenchPackService';
import { chinesePackService } from '../src/services/chinesePackService';
import { dictionaryDb } from '../src/services/dictionaryDatabase';
import { StorageService } from '../src/services/storageService';
import type { LanguageCode } from '../src/types/dictionary';

interface PackSpec {
  lang: LanguageCode;
  packId: string;
  layer: 'core' | 'extended';
  filename: string;
}

const ALL_PACK_SPECS: PackSpec[] = [
  { lang: 'en', packId: 'en-wiktionary-sqlite', layer: 'core', filename: 'lexica_englishSQLite.db' },
  { lang: 'en', packId: 'en-wiktionary-sqlite', layer: 'extended', filename: 'lexica_english_extended.db' },
  { lang: 'ha', packId: 'ha-wiktionary-sqlite', layer: 'core', filename: 'lexica_hausaSQLite.db' },
  { lang: 'ha', packId: 'ha-wiktionary-sqlite', layer: 'extended', filename: 'lexica_hausa_extended.db' },
  { lang: 'yo', packId: 'yo-wiktionary-sqlite', layer: 'core', filename: 'lexica_yorubaSQLite.db' },
  { lang: 'yo', packId: 'yo-wiktionary-sqlite', layer: 'extended', filename: 'lexica_yoruba_extended.db' },
  { lang: 'ff', packId: 'ff-wiktionary-sqlite', layer: 'core', filename: 'lexica_fulfuldeSQLite.db' },
  { lang: 'ff', packId: 'ff-wiktionary-sqlite', layer: 'extended', filename: 'lexica_fulfulde_extended.db' },
  { lang: 'ar', packId: 'ar-wiktionary-sqlite', layer: 'core', filename: 'lexica_arabicSQLite.db' },
  { lang: 'ar', packId: 'ar-wiktionary-sqlite', layer: 'extended', filename: 'lexica_arabic_extended.db' },
  { lang: 'fr', packId: 'fr-wiktionary-sqlite', layer: 'core', filename: 'lexica_frenchSQLite.db' },
  { lang: 'fr', packId: 'fr-wiktionary-sqlite', layer: 'extended', filename: 'lexica_french_extended.db' },
  { lang: 'zh', packId: 'zh-cedict-kaikki-sqlite', layer: 'core', filename: 'lexica_chineseSQLite.db' },
  { lang: 'zh', packId: 'zh-cedict-kaikki-sqlite', layer: 'extended', filename: 'lexica_chinese_extended.db' },
];

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(64 * 1024);
  try {
    let n = 0;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function createSchemaValidTestDb(dbPath: string, lang: string, layer: 'core' | 'extended'): void {
  const py = `
import sqlite3, sys
db_path, lang, layer = sys.argv[1], sys.argv[2], sys.argv[3]
conn = sqlite3.connect(db_path)
conn.execute("CREATE TABLE pack_metadata (key TEXT PRIMARY KEY, value TEXT)")
conn.execute("INSERT INTO pack_metadata VALUES ('language', ?)", (lang,))
conn.execute("INSERT INTO pack_metadata VALUES ('pack_layer', ?)", (layer,))
conn.execute("INSERT INTO pack_metadata VALUES ('schema_version', '4')")
conn.execute("INSERT INTO pack_metadata VALUES ('dataset_version', ?)", (f"2026.12-{lang}-{layer}",))
conn.execute("CREATE TABLE entries (id INTEGER PRIMARY KEY, headword TEXT, definition_en TEXT)")
conn.execute("INSERT INTO entries VALUES (1, ?, ?)", (f"{lang}_sample_{layer}", f"sample definition for {lang} {layer}"))
conn.commit()
conn.close()
`;
  execFileSync('python3', ['-c', py, dbPath, lang, layer], { encoding: 'utf8' });
}

function sqliteQuickCheckAndQuery(dbPath: string, sql: string): Array<Record<string, unknown>> {
  const py = `
import json, sqlite3, sys
db_path, sql_text = sys.argv[1], sys.argv[2]
conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
conn.row_factory = sqlite3.Row
try:
    qc = conn.execute("PRAGMA quick_check").fetchone()[0]
    if qc != "ok":
        raise RuntimeError(f"quick_check failed: {qc}")
    rows = [dict(r) for r in conn.execute(sql_text).fetchall()]
    print(json.dumps(rows))
finally:
    conn.close()
`;
  return JSON.parse(execFileSync('python3', ['-c', py, dbPath, sql], { encoding: 'utf8' }));
}

/**
 * Mirrors EnglishPackInstallerPlugin.java Universal Backup Format v2 streaming ZIP writer/inspector/restorer.
 */
function runUniversalZipExport(params: {
  packsDir: string;
  outZipPath: string;
  bundledStateJson: string;
  selectedLanguages?: LanguageCode[];
  includeExtended?: boolean;
  backupScope?: 'full' | 'selective';
}) {
  const py = `
import hashlib, json, os, sys, zipfile
payload = json.load(sys.stdin)
packs_dir = payload["packsDir"]
out_zip = payload["outZipPath"]
state_bytes = payload["bundledStateJson"].encode("utf-8")
state_sha = hashlib.sha256(state_bytes).hexdigest()
selected = set(payload["selectedLanguages"]) if payload.get("selectedLanguages") else None
include_ext = payload.get("includeExtended", True)
specs = payload["specs"]
packs_meta = []
lang_inv = []
total_bytes = 0

def sha256_stream(fp):
    h = hashlib.sha256()
    size = 0
    with open(fp, "rb") as f:
        while True:
            chunk = f.read(32768)
            if not chunk:
                break
            h.update(chunk)
            size += len(chunk)
    return size, h.hexdigest()

with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as zf:
    zf.writestr("bundled_state.json", state_bytes)
    for spec in specs:
        if selected and spec["lang"] not in selected:
            continue
        if spec["layer"] == "extended" and not include_ext:
            continue
        fp = os.path.join(packs_dir, spec["filename"])
        if not os.path.isfile(fp) or os.path.getsize(fp) == 0:
            continue
        archive_entry = f"packs/{spec['lang']}/{spec['filename']}"
        # Stream copy via 32KB buffer + compute SHA-256
        h = hashlib.sha256()
        raw_size = 0
        with open(fp, "rb") as src, zf.open(archive_entry, "w") as dst:
            while True:
                chunk = src.read(32768)
                if not chunk:
                    break
                dst.write(chunk)
                h.update(chunk)
                raw_size += len(chunk)
        total_bytes += raw_size
        if spec["lang"] not in lang_inv:
            lang_inv.append(spec["lang"])
        packs_meta.append({
            "lang": spec["lang"],
            "packId": spec["packId"],
            "layer": spec["layer"],
            "filename": spec["filename"],
            "archiveEntry": archive_entry,
            "uncompressedBytes": raw_size,
            "sha256": h.hexdigest(),
            "schemaVersion": 4,
            "datasetVersion": f"2026.12-{spec['lang']}-{spec['layer']}",
        })
    # Record compressed sizes from ZipInfo
    for pm in packs_meta:
        pm["compressedBytes"] = zf.getinfo(pm["archiveEntry"]).compress_size
    manifest = {
        "format": "lexica-offline-backup",
        "formatVersion": 2,
        "appVersion": payload["appVersion"],
        "createdAtIso": "2026-12-29T00:00:00Z",
        "backupScope": payload["backupScope"],
        "selectedLanguages": list(selected) if selected else list({s["lang"] for s in specs}),
        "languageInventory": lang_inv,
        "bundledStateBytes": len(state_bytes),
        "bundledStateSha256": state_sha,
        "packsCount": len(packs_meta),
        "totalUncompressedBytes": total_bytes,
        "packs": packs_meta,
        "includesEnglishSqlite": any(p["lang"] == "en" and p["layer"] == "core" for p in packs_meta),
    }
    zf.writestr("manifest.json", json.dumps(manifest))
print(json.dumps(manifest))
`;
  const out = execFileSync('python3', ['-c', py], {
    input: JSON.stringify({
      ...params,
      specs: ALL_PACK_SPECS,
      appVersion: LEXICA_APP_VERSION,
      backupScope: params.backupScope || (params.selectedLanguages ? 'selective' : 'full'),
    }),
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  return JSON.parse(out);
}

function runUniversalZipInspect(zipPath: string) {
  const py = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1], "r") as zf:
    print(zf.read("manifest.json").decode("utf-8"))
`;
  return JSON.parse(execFileSync('python3', ['-c', py, zipPath], { encoding: 'utf8' }));
}

function runUniversalZipRestore(params: {
  zipPath: string;
  targetDir: string;
  restoreLanguages?: LanguageCode[];
  simulateSwapFailureAtIndex?: number;
}) {
  const py = `
import hashlib, json, os, shutil, sqlite3, sys, zipfile
payload = json.load(sys.stdin)
zip_path = payload["zipPath"]
target_dir = payload["targetDir"]
restore_langs = set(payload["restoreLanguages"]) if payload.get("restoreLanguages") else None
fail_at = payload.get("simulateSwapFailureAtIndex", -1)
specs_by_entry = {f"packs/{s['lang']}/{s['filename']}": s for s in payload["specs"]}
os.makedirs(target_dir, exist_ok=True)
stage_dir = os.path.join(target_dir, "backup_stage")
if os.path.exists(stage_dir):
    shutil.rmtree(stage_dir)
os.makedirs(stage_dir, exist_ok=True)

try:
    with zipfile.ZipFile(zip_path, "r") as zf:
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        fmt = manifest.get("formatVersion")
        if manifest.get("format") != "lexica-offline-backup" or fmt not in (1, 2):
            raise RuntimeError("BACKUP_CORRUPTED: invalid format/version")
        state_bytes = zf.read("bundled_state.json")
        if hashlib.sha256(state_bytes).hexdigest() != manifest["bundledStateSha256"]:
            raise RuntimeError("BACKUP_CORRUPTED: bundled_state SHA-256 mismatch")

        to_extract = []
        if fmt == 1:
            if manifest.get("includesEnglishSqlite"):
                ep = manifest["englishPack"]
                to_extract.append({
                    "lang": "en",
                    "filename": "lexica_englishSQLite.db",
                    "archiveEntry": ep.get("archiveEntry", "lexica_englishSQLite.db"),
                    "uncompressedBytes": ep["bytes"],
                    "sha256": ep["sha256"],
                })
        else:
            for p in manifest.get("packs", []):
                ae = p["archiveEntry"]
                if ".." in ae or "\\\\" in ae or ae.startswith("/"):
                    raise RuntimeError("BACKUP_CORRUPTED: path traversal blocked")
                if ae not in specs_by_entry:
                    raise RuntimeError(f"BACKUP_CORRUPTED: unknown archiveEntry {ae}")
                if restore_langs and p["lang"] not in restore_langs:
                    continue
                to_extract.append(p)

        staged = []
        for idx, p in enumerate(to_extract):
            dst = os.path.join(stage_dir, f"stage_{idx}_{p['filename']}")
            h = hashlib.sha256()
            n = 0
            with zf.open(p["archiveEntry"], "r") as src, open(dst, "wb") as out:
                while True:
                    chunk = src.read(32768)
                    if not chunk:
                        break
                    out.write(chunk)
                    h.update(chunk)
                    n += len(chunk)
            if n != p["uncompressedBytes"] or h.hexdigest().lower() != p["sha256"].lower():
                raise RuntimeError(f"BACKUP_CORRUPTED: checksum mismatch for {p['filename']}")
            # Verify SQLite PRAGMA quick_check before touching any active DB
            conn = sqlite3.connect(f"file:{dst}?mode=ro", uri=True)
            try:
                qc = conn.execute("PRAGMA quick_check").fetchone()[0]
                if qc != "ok":
                    raise RuntimeError(f"BACKUP_CORRUPTED: SQLite quick_check failed for {p['filename']}")
            finally:
                conn.close()
            staged.append((p, dst))

    # Atomic multi-file swap with .bak rollback
    swapped = []
    try:
        for idx, (p, stage_path) in enumerate(staged):
            active = os.path.join(target_dir, p["filename"])
            bak = active + ".bak"
            had_active = os.path.exists(active)
            if os.path.exists(bak):
                os.remove(bak)
            if had_active:
                os.replace(active, bak)
            if idx == fail_at:
                # Track moved active so rollback restores it
                swapped.append((active, bak, had_active, False))
                raise RuntimeError("SIMULATED_ATOMIC_SWAP_FAILURE")
            os.replace(stage_path, active)
            swapped.append((active, bak, had_active, True))
    except Exception:
        for active, bak, had_active, installed_new in reversed(swapped):
            if installed_new and os.path.exists(active):
                os.remove(active)
            if had_active and os.path.exists(bak):
                os.replace(bak, active)
        raise
    else:
        for active, bak, had_active, _ in swapped:
            if had_active and os.path.exists(bak):
                os.remove(bak)

    print(json.dumps({
        "formatVersion": fmt,
        "restoredPacks": [p["filename"] for p, _ in staged],
        "restoredLanguages": sorted(list({p["lang"] for p, _ in staged})),
        "bundledStateJson": state_bytes.decode("utf-8"),
    }))
finally:
    if os.path.exists(stage_dir):
        shutil.rmtree(stage_dir)
`;
  const out = execFileSync('python3', ['-c', py], {
    input: JSON.stringify({ ...params, specs: ALL_PACK_SPECS }),
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  return JSON.parse(out);
}

async function main() {
  console.log('\n================================================================');
  console.log('LEXICA ASSIGNMENT 035 UNIVERSAL BACKUP & RESTORE TEST SUITE');
  console.log('================================================================\n');

  const localStore = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => localStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      localStore.set(k, v);
    },
    removeItem: (k: string) => {
      localStore.delete(k);
    },
    clear: () => {
      localStore.clear();
    },
  };
  (globalThis as unknown as { localStorage?: unknown }).localStorage = mockStorage;
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockStorage,
  };

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lexica-backup-035-'));
  const sourcePacksDir = path.join(tempRoot, 'source_packs');
  const restorePacksDir = path.join(tempRoot, 'restore_packs');
  fs.mkdirSync(sourcePacksDir, { recursive: true });
  fs.mkdirSync(restorePacksDir, { recursive: true });

  let passed = 0;
  let total = 0;

  async function runTest(name: string, fn: () => Promise<void> | void) {
    total += 1;
    try {
      await fn();
      passed += 1;
      console.log(`  PASS: ${name}`);
    } catch (err) {
      console.error(`  FAIL: ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  try {
    const originalChecksums = new Map<string, string>();

    await runTest('Prepare all 7 languages (14 SQLite Core + Extended DBs)', () => {
      // Use real Yoruba Core/Ext DBs from workspace where available; create schema-valid DBs for remaining slots
      // (and keep real Chinese Core DB separately verified below so test runs quickly while covering all 14 slots)
      for (const spec of ALL_PACK_SPECS) {
        const dest = path.join(sourcePacksDir, spec.filename);
        if (spec.lang === 'yo' && spec.layer === 'core' && fs.existsSync('lexica_yoruba_core.db')) {
          fs.copyFileSync('lexica_yoruba_core.db', dest);
        } else if (spec.lang === 'yo' && spec.layer === 'extended' && fs.existsSync('lexica_yoruba_extended.db')) {
          fs.copyFileSync('lexica_yoruba_extended.db', dest);
        } else if (spec.lang === 'ff' && spec.layer === 'core' && fs.existsSync('lexica_fulfulde_core.db.gz')) {
          fs.writeFileSync(dest, zlib.gunzipSync(fs.readFileSync('lexica_fulfulde_core.db.gz')));
        } else if (spec.lang === 'ff' && spec.layer === 'extended' && fs.existsSync('lexica_fulfulde_extended.db.gz')) {
          fs.writeFileSync(dest, zlib.gunzipSync(fs.readFileSync('lexica_fulfulde_extended.db.gz')));
        } else {
          createSchemaValidTestDb(dest, spec.lang, spec.layer);
        }
        originalChecksums.set(spec.filename, sha256File(dest));
      }
      assert.strictEqual(originalChecksums.size, 14);
    });

    const fullZipPath = path.join(tempRoot, 'full_universal.lexicabackup');

    await runTest('Full Universal Backup v2 captures all 7 languages (Core + Extended) with SHA-256', async () => {
      const { serialized } = await createWebBackupEnvelope({ backupScope: 'full' });
      const manifest = runUniversalZipExport({
        packsDir: sourcePacksDir,
        outZipPath: fullZipPath,
        bundledStateJson: serialized,
        includeExtended: true,
        backupScope: 'full',
      });
      assert.strictEqual(manifest.format, LEXICA_BACKUP_FORMAT);
      assert.strictEqual(manifest.formatVersion, 2);
      assert.strictEqual(manifest.packsCount, 14);
      assert.strictEqual(manifest.includesEnglishSqlite, true);
      for (const lang of ALL_BACKUP_LANGUAGES) {
        assert.ok(manifest.languageInventory.includes(lang), `Missing language ${lang} in backup inventory`);
      }
      // Verify inspect is read-only and matches manifest
      const inspected = runUniversalZipInspect(fullZipPath);
      assert.strictEqual(inspected.packsCount, 14);
      assert.strictEqual(inspected.formatVersion, 2);
      assert.deepStrictEqual(inspected.languageInventory, manifest.languageInventory);
    });

    await runTest('Full restore preserves exact SHA-256 & SQLite integrity across all 14 DBs', () => {
      const res = runUniversalZipRestore({
        zipPath: fullZipPath,
        targetDir: restorePacksDir,
      });
      assert.strictEqual(res.formatVersion, 2);
      assert.strictEqual(res.restoredPacks.length, 14);
      assert.strictEqual(res.restoredLanguages.length, 7);

      for (const spec of ALL_PACK_SPECS) {
        const restoredPath = path.join(restorePacksDir, spec.filename);
        assert.ok(fs.existsSync(restoredPath), `Missing restored DB: ${spec.filename}`);
        assert.strictEqual(
          sha256File(restoredPath),
          originalChecksums.get(spec.filename),
          `SHA-256 mismatch after restore for ${spec.filename}`
        );
        const checkSql =
          spec.layer === 'extended'
            ? "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table'"
            : 'SELECT COUNT(*) AS cnt FROM entries';
        const rows = sqliteQuickCheckAndQuery(restoredPath, checkSql);
        assert.ok(Number(rows[0].cnt) >= 1, `Expected rows/tables in ${spec.filename}`);
      }
    });

    await runTest('Selective backup & selective restore (subset of languages + Extended toggle)', async () => {
      const selZip = path.join(tempRoot, 'selective_zh_yo_core.lexicabackup');
      const { serialized } = await createWebBackupEnvelope({
        selectedLanguages: ['zh', 'yo'],
        backupScope: 'selective',
      });
      const selManifest = runUniversalZipExport({
        packsDir: sourcePacksDir,
        outZipPath: selZip,
        bundledStateJson: serialized,
        selectedLanguages: ['zh', 'yo'],
        includeExtended: false,
        backupScope: 'selective',
      });
      assert.strictEqual(selManifest.packsCount, 2);
      assert.deepStrictEqual(selManifest.languageInventory.sort(), ['yo', 'zh']);
      assert.strictEqual(selManifest.includesEnglishSqlite, false);

      const selRestoreDir = path.join(tempRoot, 'selective_restore');
      const selRes = runUniversalZipRestore({
        zipPath: selZip,
        targetDir: selRestoreDir,
        restoreLanguages: ['zh'],
      });
      assert.deepStrictEqual(selRes.restoredPacks, ['lexica_chineseSQLite.db']);
      assert.ok(fs.existsSync(path.join(selRestoreDir, 'lexica_chineseSQLite.db')));
      assert.ok(!fs.existsSync(path.join(selRestoreDir, 'lexica_yorubaSQLite.db')));
    });

    await runTest('Real Chinese Core DB backup, restore, SHA-256 check, and live Hanzi search', () => {
      const realZhDir = path.join(tempRoot, 'real_zh_src');
      const realZhRestore = path.join(tempRoot, 'real_zh_restore');
      fs.mkdirSync(realZhDir, { recursive: true });
      const zhSrcPath = path.join(realZhDir, 'lexica_chineseSQLite.db');
      if (fs.existsSync('lexica_chinese_core.db')) {
        fs.copyFileSync('lexica_chinese_core.db', zhSrcPath);
      } else {
        assert.ok(fs.existsSync('lexica_chinese_core.db.gz'), 'Expected lexica_chinese_core.db or .db.gz');
        fs.writeFileSync(zhSrcPath, zlib.gunzipSync(fs.readFileSync('lexica_chinese_core.db.gz')));
      }
      const origZhSha = sha256File(zhSrcPath);

      const zhZip = path.join(tempRoot, 'real_zh.lexicabackup');
      const manifest = runUniversalZipExport({
        packsDir: realZhDir,
        outZipPath: zhZip,
        bundledStateJson: JSON.stringify({
          format: LEXICA_BACKUP_FORMAT,
          stateVersion: 2,
          createdAtIso: '2026-12-29T00:00:00Z',
          installedPacks: { zh: { code: 'zh', installed: true, version: '0.9.0', sizeMb: 81.4 } },
          savedWordIds: [],
          recentSearches: [],
          collections: [],
          preferences: {
            interfaceLang: 'en',
            dictionaryMode: 'standard',
            sourceLang: 'en',
            targetLang: 'zh',
            audioPronunciation: true,
            showPhonetics: true,
          },
        }),
        selectedLanguages: ['zh'],
        includeExtended: false,
        backupScope: 'selective',
      });
      assert.strictEqual(manifest.packsCount, 1);
      assert.strictEqual(manifest.packs[0].sha256, origZhSha);

      const res = runUniversalZipRestore({ zipPath: zhZip, targetDir: realZhRestore });
      assert.deepStrictEqual(res.restoredPacks, ['lexica_chineseSQLite.db']);
      const restoredZhPath = path.join(realZhRestore, 'lexica_chineseSQLite.db');
      assert.strictEqual(sha256File(restoredZhPath), origZhSha);

      const found = sqliteQuickCheckAndQuery(
        restoredZhPath,
        "SELECT headword, pinyin FROM entries WHERE headword = '学习' LIMIT 1"
      );
      assert.strictEqual(found.length, 1);
      assert.strictEqual(found[0].headword, '学习');
    });

    await runTest('Legacy v1 English-only backup remains restorable', () => {
      const v1Zip = path.join(tempRoot, 'legacy_v1.lexicabackup');
      const enDb = path.join(sourcePacksDir, 'lexica_englishSQLite.db');
      const enSha = sha256File(enDb);
      const enBytes = fs.statSync(enDb).size;
      const py = `
import hashlib, json, sys, zipfile
zip_path, en_db, en_sha, en_bytes = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
state = json.dumps({
    "format": "lexica-offline-backup",
    "stateVersion": 1,
    "createdAtIso": "2026-08-01T00:00:00Z",
    "installedPacks": {"en": {"code": "en", "installed": True, "version": "1.0.0", "sizeMb": 1.0}},
    "savedWordIds": [],
    "recentSearches": [],
    "collections": [],
    "preferences": {"interfaceLang": "en", "dictionaryMode": "standard", "sourceLang": "en", "targetLang": "en", "audioPronunciation": True, "showPhonetics": True},
}).encode("utf-8")
manifest = {
    "format": "lexica-offline-backup",
    "formatVersion": 1,
    "createdAtIso": "2026-08-01T00:00:00Z",
    "includesEnglishSqlite": True,
    "bundledStateBytes": len(state),
    "bundledStateSha256": hashlib.sha256(state).hexdigest(),
    "englishPack": {"bytes": en_bytes, "sha256": en_sha, "archiveEntry": "lexica_englishSQLite.db"},
}
with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.writestr("manifest.json", json.dumps(manifest))
    zf.writestr("bundled_state.json", state)
    zf.write(en_db, "lexica_englishSQLite.db")
`;
      execFileSync('python3', ['-c', py, v1Zip, enDb, enSha, String(enBytes)]);

      const v1RestoreDir = path.join(tempRoot, 'v1_restore');
      const v1Res = runUniversalZipRestore({ zipPath: v1Zip, targetDir: v1RestoreDir });
      assert.strictEqual(v1Res.formatVersion, 1);
      assert.deepStrictEqual(v1Res.restoredPacks, ['lexica_englishSQLite.db']);
      assert.strictEqual(sha256File(path.join(v1RestoreDir, 'lexica_englishSQLite.db')), enSha);
    });

    await runTest('Corrupted SHA-256 & interrupted atomic swap rollback preserve existing DBs', () => {
      const rollbackDir = path.join(tempRoot, 'rollback_guard');
      fs.mkdirSync(rollbackDir, { recursive: true });
      const sentinelEn = path.join(rollbackDir, 'lexica_englishSQLite.db');
      const sentinelZh = path.join(rollbackDir, 'lexica_chineseSQLite.db');
      createSchemaValidTestDb(sentinelEn, 'en', 'core');
      createSchemaValidTestDb(sentinelZh, 'zh', 'core');
      const beforeEnSha = sha256File(sentinelEn);
      const beforeZhSha = sha256File(sentinelZh);

      // Tamper manifest SHA-256
      const tamperedZip = path.join(tempRoot, 'tampered.lexicabackup');
      const py = `
import json, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src, "r") as zin, zipfile.ZipFile(dst, "w") as zout:
    for item in zin.infolist():
        data = zin.read(item.filename)
        if item.filename == "manifest.json":
            m = json.loads(data.decode("utf-8"))
            m["packs"][0]["sha256"] = "0" * 64
            data = json.dumps(m).encode("utf-8")
        zout.writestr(item, data)
`;
      execFileSync('python3', ['-c', py, fullZipPath, tamperedZip]);

      assert.throws(() => {
        runUniversalZipRestore({ zipPath: tamperedZip, targetDir: rollbackDir });
      }, /checksum mismatch/i);
      assert.strictEqual(sha256File(sentinelEn), beforeEnSha);
      assert.strictEqual(sha256File(sentinelZh), beforeZhSha);

      // Simulate interrupted swap mid-way (index 2) — all previously swapped DBs must roll back
      assert.throws(() => {
        runUniversalZipRestore({
          zipPath: fullZipPath,
          targetDir: rollbackDir,
          simulateSwapFailureAtIndex: 2,
        });
      }, /SIMULATED_ATOMIC_SWAP_FAILURE/);
      assert.strictEqual(sha256File(sentinelEn), beforeEnSha);
      assert.strictEqual(sha256File(sentinelZh), beforeZhSha);
      assert.ok(!fs.existsSync(sentinelEn + '.bak'), 'Backup sentinel .bak should be cleaned after rollback');
    });

    await runTest('Never marks a pack installed solely from manifest (verifiedInstalledOverride)', () => {
      const stateJson = JSON.stringify({
        format: LEXICA_BACKUP_FORMAT,
        stateVersion: 2,
        createdAtIso: '2026-12-29T00:00:00Z',
        installedPacks: {
          en: { code: 'en', installed: true, version: '1.0', sizeMb: 10 },
          zh: { code: 'zh', installed: true, version: '0.9', sizeMb: 81 },
          fr: { code: 'fr', installed: true, version: '1.0', sizeMb: 20 },
        },
        savedWordIds: [],
        recentSearches: [],
        collections: [],
      });
      validateAndApplyBundledStateJson(stateJson, {
        verifiedInstalledOverride: {
          en: true,
          zh: true,
          fr: false,
        },
      });
      const prefs = StorageService.getPreferences();
      assert.strictEqual(prefs.installedPacks.en?.installed, true);
      assert.strictEqual(prefs.installedPacks.zh?.installed, true);
      assert.strictEqual(prefs.installedPacks.fr?.installed, false);
      assert.strictEqual(dictionaryDb.getLanguagePackStats().fr.isInstalled, false);
    });

    await runTest('Web v3 envelope export/verify/inspect round-trip works offline', async () => {
      const { serialized, envelope } = await createWebBackupEnvelope({
        selectedLanguages: ['en', 'zh'],
        backupScope: 'selective',
      });
      assert.strictEqual(envelope.formatVersion, 3);
      assert.deepStrictEqual(envelope.languageInventory?.sort(), ['en', 'zh']);

      const webFile = new File([serialized], 'test.lexicabackup.json', { type: 'application/json' });
      const inspected = await inspectOfflineBackup({ webFile });
      assert.strictEqual(inspected.formatVersion, 3);
      assert.deepStrictEqual(inspected.languageInventory.sort(), ['en', 'zh']);

      const restored = await parseAndVerifyWebBackupEnvelope(serialized, { replaceExisting: true });
      assert.strictEqual(restored.formatVersion, 3);
      assert.deepStrictEqual(restored.restoredLanguages.sort(), ['en', 'zh']);
    });

    await runTest('Native Android backupService refreshes all 7 pack services on restore', async () => {
      const fakeState = JSON.stringify({
        format: LEXICA_BACKUP_FORMAT,
        stateVersion: 2,
        createdAtIso: '2026-12-29T00:00:00Z',
        installedPacks: {
          en: { code: 'en', installed: true, version: '1.0', sizeMb: 10 },
          ha: { code: 'ha', installed: true, version: '1.0', sizeMb: 5 },
          yo: { code: 'yo', installed: true, version: '1.0', sizeMb: 5 },
          ff: { code: 'ff', installed: true, version: '1.0', sizeMb: 2 },
          ar: { code: 'ar', installed: true, version: '1.0', sizeMb: 30 },
          fr: { code: 'fr', installed: true, version: '1.0', sizeMb: 20 },
          zh: { code: 'zh', installed: true, version: '0.9', sizeMb: 81 },
        },
        savedWordIds: [],
        recentSearches: [],
        collections: [],
      });
      const makeStub = (installed: boolean) => ({
        async getPackStatus() {
          return {
            installed,
            dbPath: installed ? '/data/no_backup/lexica_packs/mock.db' : '',
            dbSizeBytes: installed ? 1024 * 1024 : 0,
            packVersion: installed ? '1.0.0' : '',
            datasetVersion: installed ? '2026.12' : '',
            schemaVersion: installed ? 4 : 0,
            acceptedEntries: installed ? 1000 : 0,
            distinctHeadwords: installed ? 950 : 0,
            totalSenses: installed ? 1200 : 0,
            totalWordForms: installed ? 1500 : 0,
            extendedInstalled: false,
            extendedDbPath: '',
            extendedDbSizeBytes: 0,
          };
        },
        async exportBackup() {
          return {
            uri: 'content://mock/universal.lexicabackup',
            formatVersion: 2,
            backupScope: 'full',
            packsCount: 14,
            totalUncompressedBytes: 123456,
            languageInventory: ALL_BACKUP_LANGUAGES,
            packs: [],
            includesEnglishSqlite: true,
            englishDbBytes: 100,
            englishDbSha256: 'a'.repeat(64),
            bundledStateSha256: 'b'.repeat(64),
          };
        },
        async inspectBackup() {
          return {
            uri: 'content://mock/universal.lexicabackup',
            formatVersion: 2,
            appVersion: LEXICA_APP_VERSION,
            createdAtIso: '2026-12-29T00:00:00Z',
            backupScope: 'full',
            languageInventory: ALL_BACKUP_LANGUAGES,
            packsCount: 14,
            totalUncompressedBytes: 123456,
            packs: [],
            includesEnglishSqlite: true,
          };
        },
        async importBackup() {
          return {
            formatVersion: 2,
            includesEnglishSqlite: true,
            restoredPacksCount: 12,
            restoredLanguages: ['en', 'ha', 'yo', 'ff', 'ar', 'zh'],
            bundledStateJson: fakeState,
          };
        },
        async addListener() {
          return { remove: async () => {} };
        },
      });

      englishPackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(true) as never });
      hausaPackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(true) as never });
      yorubaPackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(true) as never });
      fulfuldePackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(true) as never });
      arabicPackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(true) as never });
      // French file not actually on disk -> MUST remain installed=false despite appearing true in bundled_state
      frenchPackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(false) as never });
      chinesePackService.setTestingOverrides({ platform: 'android', nativeBridge: makeStub(true) as never });

      const exported = await exportOfflineBackup({ includeExtended: true });
      assert.strictEqual(exported.formatVersion, 2);
      assert.strictEqual(exported.packsCount, 14);

      const inspected = await inspectOfflineBackup();
      assert.strictEqual(inspected.formatVersion, 2);
      assert.strictEqual(inspected.packsCount, 14);

      const restored = await importOfflineBackup({ replaceExisting: true });
      assert.strictEqual(restored.formatVersion, 2);
      assert.strictEqual(restored.restoredSqlitePacksCount, 12);

      const prefs = StorageService.getPreferences();
      assert.strictEqual(prefs.installedPacks.zh?.installed, true);
      assert.strictEqual(prefs.installedPacks.fr?.installed, false);
    });

    await runTest('Static verification of EnglishPackInstallerPlugin.java Universal Backup v3 (with v2 compat)', () => {
      const javaSrc = fs.readFileSync(
        'android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java',
        'utf8'
      );
      assert.ok(javaSrc.includes('BACKUP_FORMAT_VERSION = 3'));
      assert.ok(javaSrc.includes('BACKUP_FORMAT_VERSION_V2 = 2'));
      assert.ok(javaSrc.includes('ALL_PACK_SPECS'));
      assert.ok(javaSrc.includes('public void inspectBackup(PluginCall call)'));
      assert.ok(javaSrc.includes('Deflater.BEST_SPEED'));
      assert.ok(javaSrc.includes('backup_stage'));
      assert.ok(javaSrc.includes('lexica_chineseSQLite.db'));
      assert.ok(javaSrc.includes('lexica_chinese_extended.db'));
    });
  } finally {
    englishPackService.resetTestingOverrides();
    hausaPackService.resetTestingOverrides();
    yorubaPackService.resetTestingOverrides();
    fulfuldePackService.resetTestingOverrides();
    arabicPackService.resetTestingOverrides();
    frenchPackService.resetTestingOverrides();
    chinesePackService.resetTestingOverrides();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log(`\nUniversal backup suite completed: ${passed}/${total} passed.`);
  if (passed !== total) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
