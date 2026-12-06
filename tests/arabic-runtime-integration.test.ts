import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  ARABIC_PACK_MANIFEST,
  isArabicSqliteIntegrationEnabled,
  setArabicSqliteIntegrationEnabled,
} from '../src/config/arabicDictionaryConfig';
import {
  arabicPackService,
  ArabicPackInstallError,
} from '../src/services/arabicPackService';
import { arabicSqliteRepo } from '../src/services/arabicSqliteRepository';
import { searchArabicStandardUnified } from '../src/services/arabicSearchCoordinator';

const require = createRequire(import.meta.url);
let NodeDatabaseSync: (new (path: string, opts?: { readOnly?: boolean }) => {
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

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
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
      throw new Error('Arabic SQLite connection is not open.');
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

async function downloadAndVerifyGzipPack(params: {
  url: string;
  compressedSizeBytes: number;
  compressedSha256: string;
  uncompressedSizeBytes: number;
  uncompressedSha256: string;
  destDbPath: string;
}): Promise<Buffer> {
  const res = await fetch(params.url, { redirect: 'follow' });
  assert.strictEqual(res.status, 200, `Expected HTTP 200 from ${params.url}, got ${res.status}`);
  const gzBuf = Buffer.from(await res.arrayBuffer());
  assert.strictEqual(
    gzBuf.length,
    params.compressedSizeBytes,
    `Compressed size mismatch for ${params.url}: got ${gzBuf.length}, expected ${params.compressedSizeBytes}`
  );
  assert.strictEqual(
    sha256Buffer(gzBuf),
    params.compressedSha256,
    `Compressed SHA-256 mismatch for ${params.url}`
  );

  const rawBuf = zlib.gunzipSync(gzBuf);
  assert.strictEqual(
    rawBuf.length,
    params.uncompressedSizeBytes,
    `Uncompressed size mismatch for ${params.url}: got ${rawBuf.length}, expected ${params.uncompressedSizeBytes}`
  );
  assert.strictEqual(
    sha256Buffer(rawBuf),
    params.uncompressedSha256,
    `Uncompressed SHA-256 mismatch for ${params.url}`
  );

  fs.mkdirSync(path.dirname(params.destDbPath), { recursive: true });
  fs.writeFileSync(params.destDbPath, rawBuf);
  return rawBuf;
}

async function main() {
  console.log('\n================================================================');
  console.log('LEXICA ASSIGNMENT 032 ARABIC RUNTIME INTEGRATION TEST SUITE');
  console.log('================================================================\n');

  setArabicSqliteIntegrationEnabled(true);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lexica-ar-032-'));
  const nativeFilesDir = path.join(tempRoot, 'android_files');
  const nativeCoreDbPath = path.join(nativeFilesDir, 'lexica_arabicSQLite.db');
  const nativeExtDbPath = path.join(nativeFilesDir, 'lexica_arabic_extended.db');
  const nativeStateFile = path.join(nativeFilesDir, 'native_pack_state.json');
  fs.mkdirSync(nativeFilesDir, { recursive: true });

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

  // Simulated localStorage for service persistence checks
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

  let failNextCoreInstall = true;

  function readNativePersistedState(): { coreInstalled: boolean; extInstalled: boolean } {
    if (!fs.existsSync(nativeStateFile)) {
      return { coreInstalled: false, extInstalled: false };
    }
    return JSON.parse(fs.readFileSync(nativeStateFile, 'utf8')) as {
      coreInstalled: boolean;
      extInstalled: boolean;
    };
  }

  function writeNativePersistedState(state: { coreInstalled: boolean; extInstalled: boolean }): void {
    fs.writeFileSync(nativeStateFile, JSON.stringify(state));
  }

  function createNativeBridge() {
    return {
      async getPackStatus() {
        const persisted = readNativePersistedState();
        const coreExists = persisted.coreInstalled && fs.existsSync(nativeCoreDbPath);
        const extExists = coreExists && persisted.extInstalled && fs.existsSync(nativeExtDbPath);
        let acceptedEntries = 0;
        let distinctHeadwords = 0;
        let totalSenses = 0;
        let totalWordForms = 0;

        if (coreExists) {
          const checkRows = NodeDatabaseSync
            ? (() => {
                const db = new NodeDatabaseSync(nativeCoreDbPath, { readOnly: true });
                try {
                  return {
                    check: db.prepare('PRAGMA quick_check;').get() as { quick_check?: string },
                    metaRows: db.prepare('SELECT key, value FROM metadata;').all() as Array<{
                      key: string;
                      value: string;
                    }>,
                  };
                } finally {
                  db.close();
                }
              })()
            : {
                check: querySqlitePython<{ quick_check?: string }>(nativeCoreDbPath, 'PRAGMA quick_check;')[0],
                metaRows: querySqlitePython<{ key: string; value: string }>(
                  nativeCoreDbPath,
                  'SELECT key, value FROM metadata;'
                ),
              };
          if (checkRows.check?.quick_check !== 'ok') {
            throw new Error('Core SQLite quick_check failed');
          }
          const meta = new Map(checkRows.metaRows.map((r) => [r.key, r.value]));
          acceptedEntries = Number(meta.get('accepted_entries') || 0);
          distinctHeadwords = Number(meta.get('distinct_headwords') || 0);
          totalWordForms = Number(meta.get('total_word_forms') || 0);
          totalSenses = acceptedEntries;
        }

        if (extExists) {
          const row = NodeDatabaseSync
            ? (() => {
                const extDb = new NodeDatabaseSync(nativeExtDbPath, { readOnly: true });
                try {
                  return extDb.prepare('SELECT COUNT(*) AS c FROM senses_ext;').get() as { c: number };
                } finally {
                  extDb.close();
                }
              })()
            : querySqlitePython<{ c: number }>(nativeExtDbPath, 'SELECT COUNT(*) AS c FROM senses_ext;')[0];
          if (row?.c) totalSenses = Number(row.c);
        }

        return {
          installed: coreExists && acceptedEntries > 0,
          dbPath: coreExists ? nativeCoreDbPath : '',
          dbSizeBytes: coreExists ? fs.statSync(nativeCoreDbPath).size : 0,
          partialBytes: 0,
          availableBytes: 2_000_000_000,
          inProgress: false,
          datasetVersion: ARABIC_PACK_MANIFEST.packVersion,
          schemaVersion: 4,
          packLayer: 'core' as const,
          acceptedEntries,
          distinctHeadwords,
          totalSenses,
          corePrimarySenses: acceptedEntries,
          totalWordForms,
          extendedInstalled: extExists,
          extendedDbPath: extExists ? nativeExtDbPath : '',
          extendedDbSizeBytes: extExists ? fs.statSync(nativeExtDbPath).size : 0,
        };
      },

      async installPack(opts: {
        lang?: string;
        packLayer?: 'core' | 'extended';
        url: string;
        compressedSha256: string;
        uncompressedSha256: string;
        compressedSizeBytes: number;
        uncompressedSizeBytes: number;
      }) {
        assert.strictEqual(opts.lang, 'ar');
        if (opts.packLayer === 'extended') {
          await downloadAndVerifyGzipPack({
            url: opts.url,
            compressedSizeBytes: opts.compressedSizeBytes,
            compressedSha256: opts.compressedSha256,
            uncompressedSizeBytes: opts.uncompressedSizeBytes,
            uncompressedSha256: opts.uncompressedSha256,
            destDbPath: nativeExtDbPath,
          });
          const cur = readNativePersistedState();
          writeNativePersistedState({ coreInstalled: cur.coreInstalled, extInstalled: true });
          return this.getPackStatus();
        }

        if (failNextCoreInstall) {
          failNextCoreInstall = false;
          throw new Error('NETWORK_TIMEOUT: Simulated connection drop downloading Arabic Core');
        }

        await downloadAndVerifyGzipPack({
          url: opts.url,
          compressedSizeBytes: opts.compressedSizeBytes,
          compressedSha256: opts.compressedSha256,
          uncompressedSizeBytes: opts.uncompressedSizeBytes,
          uncompressedSha256: opts.uncompressedSha256,
          destDbPath: nativeCoreDbPath,
        });
        writeNativePersistedState({ coreInstalled: true, extInstalled: false });
        return this.getPackStatus();
      },

      async cancelInstall() {
        return { cancelled: true };
      },

      async removePack(opts?: { packLayer?: 'core' | 'extended' }) {
        if (opts?.packLayer === 'extended') {
          if (fs.existsSync(nativeExtDbPath)) fs.unlinkSync(nativeExtDbPath);
          const cur = readNativePersistedState();
          writeNativePersistedState({ coreInstalled: cur.coreInstalled, extInstalled: false });
        } else {
          if (fs.existsSync(nativeCoreDbPath)) fs.unlinkSync(nativeCoreDbPath);
          if (fs.existsSync(nativeExtDbPath)) fs.unlinkSync(nativeExtDbPath);
          writeNativePersistedState({ coreInstalled: false, extInstalled: false });
        }
        return { removed: true, availableBytes: 2_000_000_000 };
      },

      async verifyInstalledPack(opts?: { packLayer?: 'core' | 'extended' }) {
        const status = await this.getPackStatus();
        if (opts?.packLayer === 'extended' && !status.extendedInstalled) {
          throw new Error('Arabic Extended SQLite database is not installed.');
        }
        if (!status.installed) {
          throw new Error('Arabic Core SQLite database is not installed.');
        }
        return status;
      },

      async getMemoryMetrics() {
        return {
          javaHeapUsedBytes: 12_000_000,
          javaHeapMaxBytes: 256_000_000,
          nativeHeapAllocatedBytes: 24_000_000,
          systemAvailMemBytes: 2_000_000_000,
          systemTotalMemBytes: 4_000_000_000,
          lowMemory: false,
        };
      },

      async addListener() {
        return { remove: async () => {} };
      },
    };
  }

  try {
    await runTest('01. Native status overrides stale localStorage preference and prevents starter fallback', async () => {
      assert.strictEqual(isArabicSqliteIntegrationEnabled(), true);
      // Seed a fake preference flag claiming Arabic is installed
      localStore.set(
        'lexica_arabic_pack_status_v4',
        JSON.stringify({
          installed: true,
          dbPath: '/fake/nonexistent/lexica_arabicSQLite.db',
          acceptedEntries: 60060,
        })
      );

      arabicSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      arabicSqliteRepo._injectExtendedDbPathForTest(null);
      arabicPackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });

      const status = await arabicPackService.refreshStatus();
      assert.strictEqual(status.installed, false, 'Native getPackStatus must override fake localStorage flag');
      assert.strictEqual(status.acceptedEntries, 0);
      assert.strictEqual(arabicSqliteRepo.isPackActive(), false);

      // Search must NOT fall back to starter 69-entry corpus
      const res = await searchArabicStandardUnified('سلام');
      assert.strictEqual(res.status, 'language_not_installed');
      assert.strictEqual(res.engineSource, 'sqlite-ar');
      assert.strictEqual(res.results.length, 0);
    });

    await runTest('02. Download failure handling and retry installing Core from published Release URL', async () => {
      assert.ok(
        ARABIC_PACK_MANIFEST.downloadUrl?.includes('/releases/download/prototype-ar-core-v0.6.0/lexica_arabic_core.db.gz'),
        'Core download URL must point to prototype-ar-core-v0.6.0 release asset'
      );

      // First attempt fails (simulated network timeout)
      await assert.rejects(
        () => arabicPackService.installPack(),
        (err: unknown) => err instanceof ArabicPackInstallError && err.code === 'INSTALL_FAILED'
      );
      const failedStatus = arabicPackService.getCachedStatus();
      assert.strictEqual(failedStatus.installed, false);
      assert.ok(failedStatus.error && failedStatus.error.includes('NETWORK_TIMEOUT'));
      assert.strictEqual(arabicPackService.getCachedProgress().stage, 'error');

      // Retry succeeds using live HTTPS download from published Release URL + SHA-256 verification
      const installedStatus = await arabicPackService.installPack();
      assert.strictEqual(installedStatus.installed, true);
      assert.strictEqual(installedStatus.error, null);
      assert.strictEqual(installedStatus.acceptedEntries, 60060);
      assert.strictEqual(installedStatus.extendedInstalled, false);
      assert.strictEqual(arabicPackService.getCachedProgress().stage, 'installed');
      assert.ok(fs.existsSync(nativeCoreDbPath), 'Core DB must exist on disk after installation');
    });

    await runTest('03. Core standalone searches: vocalized, unvocalized, English reverse & no Extended required', async () => {
      assert.strictEqual(arabicSqliteRepo.isPackActive(), true);

      // Vocalized exact search
      const vocRes = await searchArabicStandardUnified('كِتَاب', { strictDiacritics: true });
      assert.strictEqual(vocRes.status, 'ok');
      assert.strictEqual(vocRes.engineSource, 'sqlite-ar');
      assert.ok(vocRes.results.some((r) => r.entry.id === 'ar-sqlite-47018'));
      assert.strictEqual(vocRes.results[0].entry.isCoreOnly, true);
      assert.strictEqual(vocRes.results[0].entry.extendedInstalled, false);

      // Unvocalized search
      const unvocRes = await searchArabicStandardUnified('كتاب', { strictDiacritics: false });
      assert.strictEqual(unvocRes.status, 'ok');
      assert.ok(unvocRes.results.some((r) => r.entry.headword === 'كِتَاب'));

      // English reverse lookup
      const revRes = await searchArabicStandardUnified('book');
      assert.strictEqual(revRes.status, 'ok');
      assert.strictEqual(revRes.engineSource, 'sqlite-ar');
      assert.ok(revRes.results.some((r) => r.entry.id === 'ar-sqlite-47018'));
      assert.ok((revRes.results[0].entry.definitionEn || revRes.results[0].entry.definition).toLowerCase().includes('book'));

      // Verify available letters work from Core DB
      const letters = await arabicSqliteRepo.getAvailableLetters();
      assert.ok(letters.includes('ا') && letters.includes('ك'));
    });

    await runTest('04. Extended pack installation from Release URL and root/inflection/example/sense lookup', async () => {
      assert.ok(
        ARABIC_PACK_MANIFEST.extendedCompanion.downloadUrl?.includes(
          '/releases/download/prototype-ar-core-v0.6.0/lexica_arabic_extended.db.gz'
        )
      );

      const extStatus = await arabicPackService.installExtendedPack();
      assert.strictEqual(extStatus.installed, true);
      assert.strictEqual(extStatus.extendedInstalled, true);
      assert.strictEqual(extStatus.totalSenses, 127456);
      assert.ok(fs.existsSync(nativeExtDbPath), 'Extended DB must exist on disk after installation');

      // Multi-sense + usage examples + root + inflected forms lookup on real entry آتَى (58 / 59)
      const ataRes = await searchArabicStandardUnified('اتى', { strictDiacritics: false, limit: 20 });
      assert.strictEqual(ataRes.status, 'ok');
      const entry59 = ataRes.results.find((r) => r.entry.id === 'ar-sqlite-59')?.entry;
      assert.ok(entry59, 'Entry ar-sqlite-59 (آتَى) must be returned by searchArabicStandardUnified');
      assert.strictEqual(entry59.extendedInstalled, true);
      assert.strictEqual(entry59.isCoreOnly, false);
      assert.ok(entry59.senses && entry59.senses.length >= 2, 'Extended must populate multiple senses');
      assert.ok(entry59.examples && entry59.examples.length >= 1, 'Extended must populate usage examples');
      assert.ok(entry59.rootWord && entry59.rootWord.trim().length > 0, 'Extended must populate Semitic root');
      assert.ok(
        entry59.morphologicalForms && entry59.morphologicalForms.length >= 1,
        'Core/Extended must populate morphological word forms'
      );

      // Root query (spaced triliteral root)
      const rootRes = await searchArabicStandardUnified('ك ت ب', { limit: 20 });
      assert.strictEqual(rootRes.status, 'ok');
      assert.ok(
        rootRes.results.some((r) => r.matchedField === 'root' || (r.entry.rootWord || '').includes('ك')),
        'Root lookup ك ت ب must match Arabic root entries from Extended DB'
      );

      // Inflected form lookup (real word_form from entry 59)
      const sampleInflection = entry59.morphologicalForms[0].form;
      const inflRes = await searchArabicStandardUnified(sampleInflection, { limit: 20 });
      assert.strictEqual(inflRes.status, 'ok');
      assert.ok(
        inflRes.results.some((r) => r.entry.id === 'ar-sqlite-59'),
        `Searching inflected form "${sampleInflection}" should find ar-sqlite-59`
      );
    });

    await runTest('05. Persistence across simulated application restart (re-opening Core + Extended cleanly)', async () => {
      // Simulate process/webview restart: close SQLite connection, inject a fresh unopened executor,
      // clear in-memory cached status, and re-initialize via refreshStatus().
      await arabicSqliteRepo.closeConnection();
      arabicSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      arabicPackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });

      const restoredStatus = await arabicPackService.refreshStatus();
      assert.strictEqual(restoredStatus.installed, true);
      assert.strictEqual(restoredStatus.extendedInstalled, true);
      assert.strictEqual(restoredStatus.acceptedEntries, 60060);
      assert.strictEqual(restoredStatus.totalSenses, 127456);

      // Ensure search automatically opens Core DB and attaches Extended DB without manual test hooks
      const postRestartRootSearch = await searchArabicStandardUnified('ك ت ب', { limit: 15 });
      assert.strictEqual(postRestartRootSearch.status, 'ok');
      assert.strictEqual(postRestartRootSearch.engineSource, 'sqlite-ar');
      assert.strictEqual(arabicSqliteRepo.isExtendedAttached(), true);
      assert.ok(postRestartRootSearch.results.some((r) => (r.entry.rootWord || '').length > 0));

      const stats = await arabicSqliteRepo.getInstalledStats();
      assert.strictEqual(stats.acceptedEntries, 60060);
      assert.strictEqual(stats.totalSenses, 127456);
      assert.strictEqual(stats.distinctRoots, 7303);
      assert.strictEqual(stats.extendedAttached, true);
    });

    await runTest('06. UI components wire Arabic SQLite services without silent starter fallback', () => {
      const libSrc = fs.readFileSync('src/components/LanguageLibraryScreen.tsx', 'utf8');
      assert.ok(libSrc.includes("from '../services/arabicPackService'"), 'LanguageLibraryScreen must import arabicPackService');
      assert.ok(libSrc.includes('arabicPackService.refreshStatus()'), 'LanguageLibraryScreen must refresh native Arabic status');
      assert.ok(libSrc.includes('handleInstallArabicExtended'), 'LanguageLibraryScreen must wire Extended pack install');

      const dictSrc = fs.readFileSync('src/components/DictionaryScreen.tsx', 'utf8');
      assert.ok(dictSrc.includes('searchArabicStandardUnified'), 'DictionaryScreen must use searchArabicStandardUnified');
      assert.ok(
        dictSrc.includes("sourceLang === 'ar' && isArabicSqliteIntegrationEnabled()) return null"),
        'DictionaryScreen must block starter fallback when Arabic SQLite integration is enabled'
      );

      const homeSrc = fs.readFileSync('src/components/HomeScreen.tsx', 'utf8');
      assert.ok(homeSrc.includes('searchArabicStandardUnified'), 'HomeScreen must use searchArabicStandardUnified');
      assert.ok(
        homeSrc.includes("sourceLang === 'ar' && isArabicSqliteIntegrationEnabled()) return null"),
        'HomeScreen must block starter fallback when Arabic SQLite integration is enabled'
      );
    });
  } finally {
    await arabicSqliteRepo.closeConnection();
    arabicSqliteRepo._injectExecutor(null);
    arabicSqliteRepo._injectExtendedDbPathForTest(null);
    arabicPackService.resetTestingOverrides();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log(`\nSUMMARY: ${passed}/${total} Arabic Assignment 032 runtime integration tests passed.\n`);
  if (passed !== total) {
    process.exit(1);
  }
}

void main();
