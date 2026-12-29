import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  CHINESE_PACK_MANIFEST,
  setChineseSqliteIntegrationEnabled,
  validateChinesePackManifest,
} from '../src/config/chineseDictionaryConfig';
import {
  chinesePackService,
  ChinesePackInstallError,
} from '../src/services/chinesePackService';
import { chineseSqliteRepo } from '../src/services/chineseSqliteRepository';
import { searchChineseStandardUnified } from '../src/services/chineseSearchCoordinator';

const require = createRequire(import.meta.url);
let NodeDatabaseSync: (new (dbPath: string, opts?: { readOnly?: boolean }) => {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown };
  close(): void;
}) | null = null;
try {
  if (process.env.LEXICA_FORCE_PYTHON_SQLITE !== '1') {
    const mod = require('node:sqlite') as { DatabaseSync?: typeof NodeDatabaseSync };
    if (mod?.DatabaseSync) NodeDatabaseSync = mod.DatabaseSync;
  }
} catch {
  NodeDatabaseSync = null;
}

function querySqlitePython<T = unknown>(
  dbPath: string,
  sql: string,
  params: unknown[] = [],
  attachPath?: string | null
): T[] {
  const py = `
import json, sqlite3, sys
payload = json.load(sys.stdin)
db_path = payload["dbPath"]
attach_path = payload.get("attachPath")
sql_text = payload.get("sql", "").strip()
conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
conn.row_factory = sqlite3.Row
if attach_path:
    conn.execute("ATTACH DATABASE ? AS ext;", (attach_path,))
try:
    cur = conn.execute(sql_text, payload.get("params", []))
    rows = [dict(r) for r in cur.fetchall()]
    print(json.dumps(rows))
finally:
    conn.close()
`;
  const out = execFileSync('python3', ['-c', py], {
    input: JSON.stringify({ dbPath, attachPath, sql, params }),
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  return JSON.parse(out) as T[];
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

class DiskBackedNodeSqliteExecutor {
  private db: InstanceType<NonNullable<typeof NodeDatabaseSync>> | null = null;
  private dbPath: string | null = null;
  private attachedPath: string | null = null;

  public isOpen(): boolean {
    return this.db !== null || this.dbPath !== null;
  }

  public getDbPath(): string | null {
    return this.dbPath;
  }

  public async open(dbPath: string): Promise<void> {
    if (this.db && this.dbPath === dbPath) return;
    if (this.isOpen()) {
      await this.close();
    }
    if (NodeDatabaseSync) {
      this.db = new NodeDatabaseSync(dbPath, { readOnly: true });
    }
    this.dbPath = dbPath;
  }

  public async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.dbPath = null;
    this.attachedPath = null;
  }

  public async query<T = Record<string, unknown>>(statement: string, values: unknown[] = []): Promise<T[]> {
    if (!this.isOpen() || !this.dbPath) {
      throw new Error('Chinese SQLite connection is not open.');
    }
    const upper = statement.trim().toUpperCase();
    if (upper.startsWith('ATTACH') && values[0]) {
      this.attachedPath = String(values[0]);
      if (this.db) {
        this.db.prepare(statement).all(...values);
      }
      return [] as T[];
    }
    if (upper.startsWith('DETACH')) {
      this.attachedPath = null;
      if (this.db) {
        try {
          this.db.prepare(statement).all(...values);
        } catch {
          // ignore
        }
      }
      return [] as T[];
    }
    if (this.db) {
      const stmt = this.db.prepare(statement);
      return stmt.all(...values) as T[];
    }
    return querySqlitePython<T>(this.dbPath, statement, values, this.attachedPath);
  }
}

async function ensureDbAvailable(params: {
  localDbFile: string;
  localGzFile: string;
  destDbPath: string;
  compressedSizeBytes: number;
  compressedSha256: string;
  uncompressedSizeBytes: number;
  uncompressedSha256: string;
}): Promise<string> {
  if (fs.existsSync(params.localDbFile)) {
    const stat = fs.statSync(params.localDbFile);
    assert.strictEqual(
      stat.size,
      params.uncompressedSizeBytes,
      `Uncompressed size mismatch for ${params.localDbFile}: got ${stat.size}`
    );
    assert.strictEqual(
      sha256File(params.localDbFile),
      params.uncompressedSha256,
      `Uncompressed SHA-256 mismatch for ${params.localDbFile}`
    );
    return path.resolve(params.localDbFile);
  }

  assert.ok(fs.existsSync(params.localGzFile), `Missing Chinese gzip artifact ${params.localGzFile}`);
  const gzStat = fs.statSync(params.localGzFile);
  assert.strictEqual(gzStat.size, params.compressedSizeBytes, `Compressed size mismatch for ${params.localGzFile}`);
  assert.strictEqual(sha256File(params.localGzFile), params.compressedSha256, `Compressed SHA-256 mismatch`);

  const rawBuf = zlib.gunzipSync(fs.readFileSync(params.localGzFile));
  fs.mkdirSync(path.dirname(params.destDbPath), { recursive: true });
  fs.writeFileSync(params.destDbPath, rawBuf);
  assert.strictEqual(rawBuf.length, params.uncompressedSizeBytes);
  assert.strictEqual(sha256File(params.destDbPath), params.uncompressedSha256);
  return params.destDbPath;
}

async function main() {
  console.log('\n================================================================');
  console.log('LEXICA ASSIGNMENT 035 CHINESE RUNTIME INTEGRATION TEST SUITE');
  console.log('================================================================\n');

  setChineseSqliteIntegrationEnabled(true);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lexica-zh-035-'));
  const nativeStateFile = path.join(tempRoot, 'native_zh_pack_state.json');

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

  const localStore = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => localStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        localStore.set(k, v);
      },
      removeItem: (k: string) => {
        localStore.delete(k);
      },
    },
  };

  let coreDbPath = '';
  let extDbPath = '';

  const readPersisted = (): { coreInstalled: boolean; extInstalled: boolean } => {
    if (!fs.existsSync(nativeStateFile)) return { coreInstalled: false, extInstalled: false };
    return JSON.parse(fs.readFileSync(nativeStateFile, 'utf8'));
  };
  const writePersisted = (s: { coreInstalled: boolean; extInstalled: boolean }) => {
    fs.writeFileSync(nativeStateFile, JSON.stringify(s));
  };

  function createNativeBridge() {
    return {
      async getPackStatus() {
        const persisted = readPersisted();
        const coreExists = persisted.coreInstalled && fs.existsSync(coreDbPath);
        const extExists = coreExists && persisted.extInstalled && fs.existsSync(extDbPath);
        return {
          installed: coreExists,
          dbPath: coreExists ? coreDbPath : '',
          dbSizeBytes: coreExists ? fs.statSync(coreDbPath).size : 0,
          packVersion: coreExists ? CHINESE_PACK_MANIFEST.packVersion : '',
          datasetVersion: coreExists ? CHINESE_PACK_MANIFEST.datasetVersion : '',
          schemaVersion: coreExists ? CHINESE_PACK_MANIFEST.schemaVersion : 0,
          acceptedEntries: coreExists ? CHINESE_PACK_MANIFEST.acceptedEntries : 0,
          distinctHeadwords: coreExists ? CHINESE_PACK_MANIFEST.distinctHeadwords : 0,
          totalSenses: coreExists ? CHINESE_PACK_MANIFEST.totalSenses : 0,
          totalWordForms: coreExists ? CHINESE_PACK_MANIFEST.totalWordForms : 0,
          extendedInstalled: extExists,
          extendedDbPath: extExists ? extDbPath : '',
          extendedDbSizeBytes: extExists ? fs.statSync(extDbPath).size : 0,
          extendedPackVersion: extExists ? CHINESE_PACK_MANIFEST.extendedCompanion.packVersion : '',
          extendedDatasetVersion: extExists ? CHINESE_PACK_MANIFEST.datasetVersion : '',
          extendedSchemaVersion: extExists ? CHINESE_PACK_MANIFEST.extendedCompanion.schemaVersion : 0,
        };
      },
      async installPack(opts: { packLayer?: string }) {
        if (opts?.packLayer === 'extended') {
          writePersisted({ coreInstalled: true, extInstalled: true });
        } else {
          writePersisted({ coreInstalled: true, extInstalled: readPersisted().extInstalled });
        }
        return this.getPackStatus();
      },
      async removePack(opts: { packLayer?: string }) {
        if (opts?.packLayer === 'extended') {
          writePersisted({ coreInstalled: readPersisted().coreInstalled, extInstalled: false });
        } else {
          writePersisted({ coreInstalled: false, extInstalled: false });
        }
        return this.getPackStatus();
      },
      async verifyInstalledPack(opts: { packLayer?: string }) {
        const target = opts?.packLayer === 'extended' ? extDbPath : coreDbPath;
        if (!fs.existsSync(target)) {
          throw new Error('Pack DB file missing on disk');
        }
        return this.getPackStatus();
      },
      async cancelInstall() {
        return { cancelled: true };
      },
      async getMemoryMetrics() {
        return {
          totalRamBytes: 4 * 1024 * 1024 * 1024,
          availRamBytes: 2 * 1024 * 1024 * 1024,
          lowMemory: false,
          usableStorageBytes: 10 * 1024 * 1024 * 1024,
          nativeHeapAllocatedBytes: 16 * 1024 * 1024,
        };
      },
      async addListener() {
        return { remove: async () => {} };
      },
    };
  }

  try {
    await runTest('Manifest validation & real Chinese Core/Extended artifact checksums', async () => {
      const check = validateChinesePackManifest(CHINESE_PACK_MANIFEST);
      assert.strictEqual(check.valid, true, check.message);
      assert.strictEqual(CHINESE_PACK_MANIFEST.targetLanguage, 'zh');
      assert.strictEqual(CHINESE_PACK_MANIFEST.schemaVersion, 4);
      assert.strictEqual(CHINESE_PACK_MANIFEST.machineTranslatedCount, 0);
      assert.strictEqual(CHINESE_PACK_MANIFEST.releaseTag, 'prototype-zh-core-v0.9.0');

      const badCheck = validateChinesePackManifest({ ...CHINESE_PACK_MANIFEST, compressedSha256: 'bad' });
      assert.strictEqual(badCheck.valid, false);

      coreDbPath = await ensureDbAvailable({
        localDbFile: 'lexica_chinese_core.db',
        localGzFile: 'lexica_chinese_core.db.gz',
        destDbPath: path.join(tempRoot, 'lexica_chineseSQLite.db'),
        compressedSizeBytes: CHINESE_PACK_MANIFEST.compressedSizeBytes,
        compressedSha256: CHINESE_PACK_MANIFEST.compressedSha256,
        uncompressedSizeBytes: CHINESE_PACK_MANIFEST.uncompressedSizeBytes,
        uncompressedSha256: CHINESE_PACK_MANIFEST.uncompressedSha256,
      });

      extDbPath = await ensureDbAvailable({
        localDbFile: 'lexica_chinese_extended.db',
        localGzFile: 'lexica_chinese_extended.db.gz',
        destDbPath: path.join(tempRoot, 'lexica_chinese_extended.db'),
        compressedSizeBytes: CHINESE_PACK_MANIFEST.extendedCompanion.compressedSizeBytes,
        compressedSha256: CHINESE_PACK_MANIFEST.extendedCompanion.compressedSha256,
        uncompressedSizeBytes: CHINESE_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes,
        uncompressedSha256: CHINESE_PACK_MANIFEST.extendedCompanion.uncompressedSha256,
      });

      const manifestDisk = JSON.parse(fs.readFileSync('chinese_pack_manifest.json', 'utf8'));
      assert.strictEqual(manifestDisk.acceptedEntries, CHINESE_PACK_MANIFEST.acceptedEntries);
      assert.strictEqual(manifestDisk.compressedSha256, CHINESE_PACK_MANIFEST.compressedSha256);
      assert.strictEqual(
        manifestDisk.extendedCompanion.compressedSha256,
        CHINESE_PACK_MANIFEST.extendedCompanion.compressedSha256
      );
    });

    await runTest('Android native coordinator NEVER falls back to starter corpus when uninstalled', async () => {
      const bridge = createNativeBridge();
      chinesePackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: bridge as never,
      });
      writePersisted({ coreInstalled: false, extInstalled: false });
      await chinesePackService.refreshStatus();

      const res = await searchChineseStandardUnified('水');
      assert.strictEqual(res.status, 'language_not_installed');
      assert.strictEqual(res.engineSource, 'sqlite-zh');
      assert.strictEqual(res.results.length, 0);
    });

    await runTest('Install Core + Extended, attach, and verify restart persistence', async () => {
      const exec = new DiskBackedNodeSqliteExecutor();
      chineseSqliteRepo._injectExecutor(exec);
      chineseSqliteRepo._injectExtendedDbPathForTest(extDbPath);

      await chinesePackService.installCorePack();
      await chinesePackService.installExtendedPack();
      const status = await chinesePackService.refreshStatus();
      assert.strictEqual(status.installed, true);
      assert.strictEqual(status.extendedInstalled, true);

      // Simulate restart: close SQLite and reload persisted status
      await chineseSqliteRepo.closeConnection();
      const afterRestart = await chinesePackService.refreshStatus();
      assert.strictEqual(afterRestart.installed, true);
      assert.strictEqual(afterRestart.extendedInstalled, true);

      const stats = await chineseSqliteRepo.getInstalledStats();
      assert.strictEqual(stats.acceptedEntries, CHINESE_PACK_MANIFEST.acceptedEntries);
      assert.strictEqual(stats.machineTranslatedCount, 0);
      assert.strictEqual(stats.extendedAttached, true);
    });

    await runTest('Simplified & Traditional Hanzi exact lookups (学习, 书, 水, 中国, 你好)', async () => {
      const queries: Array<[string, string]> = [
        ['学习', '学习'],
        ['學習', '学习'],
        ['书', '书'],
        ['書', '书'],
        ['水', '水'],
        ['中国', '中国'],
        ['中國', '中国'],
        ['你好', '你好'],
      ];
      for (const [q, expectedHeadword] of queries) {
        const res = await searchChineseStandardUnified(q, { limit: 10 });
        assert.strictEqual(res.status, 'ok', `Expected ok for ${q}`);
        assert.strictEqual(res.engineSource, 'sqlite-zh');
        assert.ok(
          res.results.some((r) => r.entry.headword === expectedHeadword),
          `Expected ${expectedHeadword} in results for ${q}, got ${res.results.map((r) => r.entry.headword).join(', ')}`
        );
      }
    });

    await runTest('Pinyin lookups: toned, numbered, toneless compact, and ü/v normalization', async () => {
      const toned = await searchChineseStandardUnified('xué xí', { limit: 10, strictDiacritics: true });
      assert.strictEqual(toned.status, 'ok');
      assert.ok(toned.results.some((r) => r.entry.headword === '学习'));

      const numbered = await searchChineseStandardUnified('xue2xi2', { limit: 10 });
      assert.strictEqual(numbered.status, 'ok');
      assert.ok(numbered.results.some((r) => r.entry.headword === '学习'));

      const compact = await searchChineseStandardUnified('nihao', { limit: 10 });
      assert.strictEqual(compact.status, 'ok');
      assert.ok(compact.results.some((r) => r.entry.headword === '你好'));

      const vAsUmlaut = await searchChineseStandardUnified('nv3', { limit: 15 });
      assert.strictEqual(vAsUmlaut.status, 'ok');
      assert.ok(
        vAsUmlaut.results.some((r) => r.entry.headword === '女'),
        `Expected 女 for nv3, got ${vAsUmlaut.results.map((r) => r.entry.headword).join(', ')}`
      );
    });

    await runTest('English reverse FTS5 search ranks exact core terms accurately', async () => {
      const water = await searchChineseStandardUnified('water', { limit: 15 });
      assert.strictEqual(water.status, 'ok');
      assert.ok(
        water.results.slice(0, 5).some((r) => r.entry.headword === '水'),
        `Expected 水 near top for 'water', got ${water.results.slice(0, 5).map((r) => r.entry.headword).join(', ')}`
      );

      const book = await searchChineseStandardUnified('book', { limit: 15 });
      assert.strictEqual(book.status, 'ok');
      assert.ok(
        book.results.slice(0, 8).some((r) => r.entry.headword === '书'),
        `Expected 书 near top for 'book', got ${book.results.slice(0, 8).map((r) => r.entry.headword).join(', ')}`
      );
    });

    await runTest('Character vs word segregation, measure words (CL:), and Hanzi metadata', async () => {
      const charRes = await searchChineseStandardUnified('水', { limit: 10, entryKind: 'character' });
      assert.strictEqual(charRes.status, 'ok');
      assert.ok(charRes.results.every((r) => r.entry.entryKind === 'character'));
      const shui = charRes.results.find((r) => r.entry.headword === '水');
      assert.ok(shui, 'Expected character entry for 水');
      assert.ok(
        shui!.entry.characterInfo && shui!.entry.characterInfo.length > 0,
        'Expected Make Me a Hanzi characterInfo array on 水'
      );
      assert.ok(shui!.entry.characterInfo![0].radical, 'Expected radical on 水');
      assert.ok(shui!.entry.characterInfo![0].decomposition, 'Expected IDS decomposition on 水');

      const wordRes = await searchChineseStandardUnified('学习', { limit: 10, entryKind: 'word' });
      assert.strictEqual(wordRes.status, 'ok');
      assert.ok(wordRes.results.every((r) => r.entry.entryKind === 'word'));

      const bookRes = await searchChineseStandardUnified('书', { limit: 10 });
      const bookEntry = bookRes.results.find((r) => r.entry.headword === '书');
      assert.ok(bookEntry, 'Expected entry for 书');
      assert.ok(
        Array.isArray(bookEntry!.entry.measureWords) &&
          bookEntry!.entry.measureWords.some((mw) => mw.includes('本')),
        `Expected measure word containing 本 for 书, got ${JSON.stringify(bookEntry!.entry.measureWords)}`
      );
    });

    await runTest('Forward Maximum Matching word segmentation', async () => {
      const segs = await chineseSqliteRepo.segmentSentence('我学习中文');
      assert.ok(segs.length >= 2, `Expected segmented tokens, got ${JSON.stringify(segs)}`);
      assert.strictEqual(segs.join(''), '我学习中文');
      assert.ok(segs.includes('学习'), `Expected 学习 token in ${JSON.stringify(segs)}`);
    });

    await runTest('Extended companion hydration, etymology, examples, and conflict QA queue', async () => {
      const entryRes = await searchChineseStandardUnified('学习', { limit: 5 });
      const firstId = entryRes.results[0].entry.id;
      assert.ok(/^zh-sqlite-\d+$/.test(firstId), `Unexpected ID format: ${firstId}`);

      const hydrated = await chineseSqliteRepo.getEntryById(firstId);
      assert.ok(hydrated, 'Expected hydrated entry from getEntryById');
      assert.strictEqual(hydrated!.id, firstId);
      assert.ok(hydrated!.pinyin, 'Expected pinyin on hydrated entry');

      const conflicts = await chineseSqliteRepo.getConflictReviewQueue(5, 0);
      assert.ok(conflicts.items.length > 0, 'Expected real conflict QA records in Extended DB');
      assert.ok(conflicts.totalCount >= 1000, `Expected substantial conflict queue, got ${conflicts.totalCount}`);
    });

    await runTest('SQLite runtime error surfaces cleanly instead of silent fallback', async () => {
      const failingExec = {
        isOpen: () => true,
        getDbPath: () => coreDbPath,
        open: async () => {},
        close: async () => {},
        query: async () => {
          throw new Error('SIMULATED_SQLITE_DISK_IO_ERROR');
        },
      };
      chineseSqliteRepo._injectExecutor(failingExec);
      const res = await searchChineseStandardUnified('水');
      assert.strictEqual(res.status, 'error');
      assert.strictEqual(res.engineSource, 'sqlite-zh');
      assert.ok(res.message?.includes('SIMULATED_SQLITE_DISK_IO_ERROR'));

      // Restore healthy executor for benchmark
      const exec = new DiskBackedNodeSqliteExecutor();
      chineseSqliteRepo._injectExecutor(exec);
      chineseSqliteRepo._injectExtendedDbPathForTest(extDbPath);
    });

    await runTest('Chinese SQLite benchmark completes cleanly', async () => {
      const bench = await chineseSqliteRepo.runBenchmark();
      assert.ok(bench.simplifiedLookupMs >= 0);
      assert.ok(bench.traditionalLookupMs >= 0);
      assert.ok(bench.pinyinTonelessMs >= 0);
      assert.ok(bench.englishReverseMs >= 0);
      assert.strictEqual(bench.totalEntriesVerified, CHINESE_PACK_MANIFEST.acceptedEntries);
    });

    await runTest('Static Java plugin & UI wiring verification for Chinese', () => {
      const javaSrc = fs.readFileSync(
        'android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java',
        'utf8'
      );
      assert.ok(javaSrc.includes('lexica_chineseSQLite.db'));
      assert.ok(javaSrc.includes('lexica_chinese_extended.db'));
      assert.ok(javaSrc.includes('isChinese('));

      const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
      assert.ok(appSrc.includes('chinesePackService'));
      assert.ok(appSrc.includes('zh-sqlite-'));

      const homeSrc = fs.readFileSync('src/components/HomeScreen.tsx', 'utf8');
      assert.ok(homeSrc.includes('searchChineseStandardUnified'));

      const dictSrc = fs.readFileSync('src/components/DictionaryScreen.tsx', 'utf8');
      assert.ok(dictSrc.includes('useChineseSqlitePath'));
      assert.ok(dictSrc.includes('chineseSegments'));

      const libSrc = fs.readFileSync('src/components/LanguageLibraryScreen.tsx', 'utf8');
      assert.ok(libSrc.includes('chinesePackService'));
      assert.ok(libSrc.includes('CHINESE_PACK_MANIFEST'));
    });

    // Ensure non-ChinesePackInstallError unused import check doesn't fail lint
    assert.strictEqual(typeof ChinesePackInstallError, 'function');
  } finally {
    await chineseSqliteRepo.closeConnection();
    chineseSqliteRepo._injectExecutor(null);
    chineseSqliteRepo._injectExtendedDbPathForTest(null);
    chinesePackService.resetTestingOverrides();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log(`\nChinese runtime suite completed: ${passed}/${total} passed.`);
  if (passed !== total) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
