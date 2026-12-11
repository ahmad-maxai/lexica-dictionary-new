import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  FULFULDE_PACK_MANIFEST,
  isFulfuldeSqliteIntegrationEnabled,
  setFulfuldeSqliteIntegrationEnabled,
  validateFulfuldePackManifest,
} from '../src/config/fulfuldeDictionaryConfig';
import { FULFULDE_RECOVERY_CORPUS } from '../src/data/fulfuldeRecoveryCorpus';
import {
  fulfuldePackService,
  FulfuldePackInstallError,
} from '../src/services/fulfuldePackService';
import { fulfuldeSqliteRepo } from '../src/services/fulfuldeSqliteRepository';
import { searchFulfuldeStandardUnified } from '../src/services/fulfuldeSearchCoordinator';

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
      throw new Error('Fulfulde SQLite connection is not open.');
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

async function resolveAndVerifyGzipPack(params: {
  url: string;
  localGzFile: string;
  compressedSizeBytes: number;
  compressedSha256: string;
  uncompressedSizeBytes: number;
  uncompressedSha256: string;
  destDbPath: string;
}): Promise<Buffer> {
  let gzBuf: Buffer;
  if (fs.existsSync(params.localGzFile)) {
    gzBuf = fs.readFileSync(params.localGzFile);
  } else {
    const res = await fetch(params.url, { redirect: 'follow' });
    assert.strictEqual(res.status, 200, `Expected HTTP 200 from ${params.url}, got ${res.status}`);
    gzBuf = Buffer.from(await res.arrayBuffer());
  }

  assert.strictEqual(
    gzBuf.length,
    params.compressedSizeBytes,
    `Compressed size mismatch for ${params.localGzFile}: got ${gzBuf.length}, expected ${params.compressedSizeBytes}`
  );
  assert.strictEqual(
    sha256Buffer(gzBuf),
    params.compressedSha256,
    `Compressed SHA-256 mismatch for ${params.localGzFile}`
  );

  const rawBuf = zlib.gunzipSync(gzBuf);
  assert.strictEqual(
    rawBuf.length,
    params.uncompressedSizeBytes,
    `Uncompressed size mismatch for ${params.localGzFile}: got ${rawBuf.length}, expected ${params.uncompressedSizeBytes}`
  );
  assert.strictEqual(
    sha256Buffer(rawBuf),
    params.uncompressedSha256,
    `Uncompressed SHA-256 mismatch for ${params.localGzFile}`
  );

  fs.mkdirSync(path.dirname(params.destDbPath), { recursive: true });
  fs.writeFileSync(params.destDbPath, rawBuf);
  return rawBuf;
}

async function main() {
  console.log('\n================================================================');
  console.log('LEXICA ASSIGNMENT 034 FULFULDE RUNTIME INTEGRATION TEST SUITE');
  console.log('================================================================\n');

  setFulfuldeSqliteIntegrationEnabled(true);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lexica-ff-034-'));
  const nativeFilesDir = path.join(tempRoot, 'android_files');
  const nativeCoreDbPath = path.join(nativeFilesDir, 'lexica_fulfuldeSQLite.db');
  const nativeExtDbPath = path.join(nativeFilesDir, 'lexica_fulfulde_extended.db');
  const nativeStateFile = path.join(nativeFilesDir, 'native_ff_pack_state.json');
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
            throw new Error('Fulfulde Core SQLite quick_check failed');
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
          datasetVersion: FULFULDE_PACK_MANIFEST.datasetVersion,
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
        assert.strictEqual(opts.lang, 'ff');
        if (opts.packLayer === 'extended') {
          await resolveAndVerifyGzipPack({
            url: opts.url,
            localGzFile: path.resolve('lexica_fulfulde_extended.db.gz'),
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
          throw new Error('NETWORK_TIMEOUT: Simulated connection drop downloading Fulfulde Core');
        }

        await resolveAndVerifyGzipPack({
          url: opts.url,
          localGzFile: path.resolve('lexica_fulfulde_core.db.gz'),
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
          throw new Error('Fulfulde Extended SQLite database is not installed.');
        }
        if (!status.installed) {
          throw new Error('Fulfulde Core SQLite database is not installed.');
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
    await runTest('01. Manifest validation, native status override & zero starter fallback', async () => {
      const validation = validateFulfuldePackManifest(FULFULDE_PACK_MANIFEST);
      assert.strictEqual(validation.valid, true, validation.message);
      assert.strictEqual(isFulfuldeSqliteIntegrationEnabled(), true);
      assert.strictEqual(FULFULDE_PACK_MANIFEST.machineTranslatedCount, 0);
      assert.strictEqual(FULFULDE_PACK_MANIFEST.externalHumanReviewStatus, 'AWAITING_EXTERNAL_REVIEW');
      assert.ok(FULFULDE_PACK_MANIFEST.acceptedEntries >= 10000);

      localStore.set(
        'lexica_fulfulde_pack_status_v4',
        JSON.stringify({
          installed: true,
          dbPath: '/fake/nonexistent/lexica_fulfuldeSQLite.db',
          acceptedEntries: FULFULDE_PACK_MANIFEST.acceptedEntries,
        })
      );

      fulfuldeSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      fulfuldeSqliteRepo._injectExtendedDbPathForTest(null);
      fulfuldePackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });

      const status = await fulfuldePackService.refreshStatus();
      assert.strictEqual(status.installed, false, 'Native getPackStatus must override stale localStorage flag');
      assert.strictEqual(status.acceptedEntries, 0);
      assert.strictEqual(fulfuldeSqliteRepo.isPackActive(), false);

      const res = await searchFulfuldeStandardUnified('ndiyam');
      assert.strictEqual(res.status, 'language_not_installed');
      assert.strictEqual(res.engineSource, 'sqlite-ff');
      assert.strictEqual(res.results.length, 0);
    });

    await runTest('02. Download failure handling & verified Core pack decompression + SHA-256 install', async () => {
      assert.ok(
        FULFULDE_PACK_MANIFEST.downloadUrl?.includes(
          '/releases/download/prototype-ff-core-v0.8.0/lexica_fulfulde_core.db.gz'
        ),
        'Core download URL must point to prototype-ff-core-v0.8.0 release asset'
      );

      await assert.rejects(
        () => fulfuldePackService.installPack(),
        (err: unknown) => err instanceof FulfuldePackInstallError && err.code === 'INSTALL_FAILED'
      );
      const failedStatus = fulfuldePackService.getCachedStatus();
      assert.strictEqual(failedStatus.installed, false);
      assert.ok(failedStatus.error && failedStatus.error.includes('NETWORK_TIMEOUT'));
      assert.strictEqual(fulfuldePackService.getCachedProgress().stage, 'error');

      const installedStatus = await fulfuldePackService.installPack();
      assert.strictEqual(installedStatus.installed, true);
      assert.strictEqual(installedStatus.error, null);
      assert.strictEqual(installedStatus.acceptedEntries, FULFULDE_PACK_MANIFEST.acceptedEntries);
      assert.strictEqual(installedStatus.distinctHeadwords, FULFULDE_PACK_MANIFEST.distinctHeadwords);
      assert.strictEqual(installedStatus.totalWordForms, FULFULDE_PACK_MANIFEST.totalWordForms);
      assert.strictEqual(installedStatus.extendedInstalled, false);
      assert.strictEqual(fulfuldePackService.getCachedProgress().stage, 'installed');
      assert.ok(fs.existsSync(nativeCoreDbPath), 'Fulfulde Core DB must exist on disk after installation');
    });

    await runTest('03. Core standalone searches: hooked letters, ASCII folding, Adlam script, variants, EN/FR reverse & Koelle 1854', async () => {
      assert.strictEqual(fulfuldeSqliteRepo.isPackActive(), true);

      // Exact hooked letters with strictDiacritics: true
      const biddoRes = await searchFulfuldeStandardUnified('ɓiɗɗo', { strictDiacritics: true, limit: 15 });
      assert.strictEqual(biddoRes.status, 'ok');
      assert.strictEqual(biddoRes.engineSource, 'sqlite-ff');
      assert.ok(biddoRes.results.some((r) => r.entry.headword.toLowerCase() === 'ɓiɗɗo'));

      const munalRes = await searchFulfuldeStandardUnified('muñal', { strictDiacritics: true, limit: 10 });
      assert.strictEqual(munalRes.status, 'ok');
      const munalEntry = munalRes.results.find((r) => r.entry.headword === 'Muñal')?.entry;
      assert.ok(munalEntry, 'Exact Muñal entry must be returned');
      assert.strictEqual(munalEntry.isCoreOnly, true);
      assert.strictEqual(munalEntry.extendedInstalled, false);
      assert.strictEqual(munalEntry.headwordScriptVariant?.label, 'Adlam script');
      assert.strictEqual(munalEntry.headwordScriptVariant?.text, '𞤃𞤵𞤻𞤢𞤤');

      // Flexible ASCII folding: munyal -> Muñal, hakkillo -> Hakkillo, yimbe -> Yimɓe, nagge -> Nagge
      const munyalRes = await searchFulfuldeStandardUnified('munyal', { strictDiacritics: false, limit: 15 });
      assert.strictEqual(munyalRes.status, 'ok');
      assert.ok(munyalRes.results.some((r) => r.entry.headword === 'Muñal'));

      const yimbeRes = await searchFulfuldeStandardUnified('yimbe', { strictDiacritics: false, limit: 15 });
      assert.strictEqual(yimbeRes.status, 'ok');
      assert.ok(yimbeRes.results.some((r) => r.entry.headword === 'Yimɓe'));

      // Orthographic variant Naggge -> Nagge
      const nagggeRes = await searchFulfuldeStandardUnified('naggge', { limit: 10 });
      assert.strictEqual(nagggeRes.status, 'ok');
      assert.ok(nagggeRes.results.some((r) => r.entry.headword === 'Nagge'));

      // Adlam script lookup directly
      const adlamRes = await searchFulfuldeStandardUnified('𞤃𞤵𞤻𞤢𞤤', { limit: 10 });
      assert.strictEqual(adlamRes.status, 'ok');
      assert.ok(adlamRes.results.some((r) => r.entry.headword === 'Muñal'));

      // French gloss reverse lookup (merci -> adjarama)
      const merciRes = await searchFulfuldeStandardUnified('merci', { limit: 15 });
      assert.strictEqual(merciRes.status, 'ok');
      assert.ok(merciRes.results.some((r) => r.entry.headword === 'adjarama' && r.entry.definitionFr === 'Merci.'));

      // English reverse lookup (sun -> Naage, water -> ilam & Koelle 1854 ndíyām)
      const sunRes = await searchFulfuldeStandardUnified('sun', { limit: 15 });
      assert.strictEqual(sunRes.status, 'ok');
      assert.ok(sunRes.results.some((r) => r.entry.definitionEn?.toLowerCase() === 'sun'));

      const waterRes = await searchFulfuldeStandardUnified('water', { limit: 50 });
      assert.strictEqual(waterRes.status, 'ok');
      assert.ok(
        waterRes.results.some((r) => (r.entry.definitionEn || '').toLowerCase().includes('water'))
      );

      // Koelle 1854 historical comparative dialect label
      const koelleEntry = waterRes.results.find((r) => (r.entry.dialect || '').includes('1854'))?.entry;
      assert.ok(koelleEntry, 'Koelle 1854 comparative entry must retain Historical 1854 dialect label');

      // Fulfulde alphabet bar includes hooked letters
      const letters = await fulfuldeSqliteRepo.getAvailableLetters();
      assert.ok(letters.includes('Ɓ') && letters.includes('Ɗ') && letters.includes('Ƴ') && letters.includes('Ŋ'));
    });

    await runTest('04. All 20 FULFULDE_RECOVERY_CORPUS headwords + Extended companion hydration & conflict queue', async () => {
      assert.ok(
        FULFULDE_PACK_MANIFEST.extendedCompanion.downloadUrl?.includes(
          '/releases/download/prototype-ff-core-v0.8.0/lexica_fulfulde_extended.db.gz'
        )
      );

      const extStatus = await fulfuldePackService.installExtendedPack();
      assert.strictEqual(extStatus.installed, true);
      assert.strictEqual(extStatus.extendedInstalled, true);
      assert.strictEqual(extStatus.totalSenses, FULFULDE_PACK_MANIFEST.totalSenses);
      assert.ok(fs.existsSync(nativeExtDbPath), 'Fulfulde Extended DB must exist on disk after installation');

      // Verify every single one of the 20 recovered records is searchable and present
      assert.strictEqual(FULFULDE_RECOVERY_CORPUS.length, 20);
      for (const rec of FULFULDE_RECOVERY_CORPUS) {
        const query = rec.headword === 'Naggge' ? 'Nagge' : rec.headword;
        const r = await searchFulfuldeStandardUnified(query, { limit: 20 });
        assert.strictEqual(r.status, 'ok', `Recovery headword "${rec.headword}" must return ok`);
        assert.ok(r.results.length > 0, `Recovery headword "${rec.headword}" must yield results`);
      }

      // Extended enrichment checks on Hakkillo (id=24) & Ndiyam (id=52)
      const hakRes = await searchFulfuldeStandardUnified('Hakkillo', { strictDiacritics: true, limit: 10 });
      const hakkillo = hakRes.results.find((r) => r.entry.id === 'ff-sqlite-24')?.entry;
      assert.ok(hakkillo, 'Hakkillo (ff-sqlite-24) must be hydrated');
      assert.strictEqual(hakkillo.extendedInstalled, true);
      assert.strictEqual(hakkillo.isCoreOnly, false);
      assert.ok(hakkillo.definitionFf && hakkillo.definitionEn, 'Must preserve split FF + EN definitions');
      assert.ok((hakkillo.examples?.length || 0) >= 1, 'Extended must populate usage examples');

      // Conflict review queue must include ff-rec-004 (A jaaraama) & ff-rec-005 (Ndiyam)
      const queue = await fulfuldeSqliteRepo.getConflictReviewQueue(25, 0);
      assert.strictEqual(queue.totalCount, FULFULDE_PACK_MANIFEST.conflictCount);
      assert.strictEqual(queue.items.length, 25);
      const fullQueue = await fulfuldeSqliteRepo.getConflictReviewQueue(400, 0);
      assert.ok(fullQueue.items.length >= 300);
      assert.ok(fullQueue.items.some((q) => q.headword === 'A jaaraama'));
      assert.ok(fullQueue.items.some((q) => q.headword === 'Ndiyam'));
      const jaaraamaConflict = fullQueue.items.find((q) => q.headword === 'A jaaraama');
      assert.ok(jaaraamaConflict && jaaraamaConflict.conflictingVersions.length >= 2);
      assert.ok(jaaraamaConflict.disagreementNature.includes('AWAITING_EXTERNAL_REVIEW'));
    });

    await runTest('05. Restart persistence, Core/Extended removal, error surfacing & concurrent coalescing', async () => {
      // Restart simulation
      await fulfuldeSqliteRepo.closeConnection();
      fulfuldeSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      fulfuldePackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });

      const restoredStatus = await fulfuldePackService.refreshStatus();
      assert.strictEqual(restoredStatus.installed, true);
      assert.strictEqual(restoredStatus.extendedInstalled, true);
      assert.strictEqual(restoredStatus.acceptedEntries, FULFULDE_PACK_MANIFEST.acceptedEntries);

      const postRestartRes = await searchFulfuldeStandardUnified('Ndiyam', { limit: 10 });
      assert.strictEqual(postRestartRes.status, 'ok');
      assert.strictEqual(fulfuldeSqliteRepo.isExtendedAttached(), true);

      const stats = await fulfuldeSqliteRepo.getInstalledStats();
      assert.strictEqual(stats.acceptedEntries, FULFULDE_PACK_MANIFEST.acceptedEntries);
      assert.strictEqual(stats.totalSenses, FULFULDE_PACK_MANIFEST.totalSenses);
      assert.strictEqual(stats.machineTranslatedCount, 0);
      assert.strictEqual(stats.extendedAttached, true);

      // Concurrent keystrokes coalesce into 1 open() call
      await fulfuldeSqliteRepo.closeConnection();
      let openCount = 0;
      const baseExec = new DiskBackedNodeSqliteExecutor();
      const countingExec = {
        isOpen: () => baseExec.isOpen(),
        getDbPath: () => baseExec.getDbPath(),
        async open(dbPath: string) {
          openCount += 1;
          await new Promise((r) => setTimeout(r, 20));
          return baseExec.open(dbPath);
        },
        close: () => baseExec.close(),
        query: <T = Record<string, unknown>>(sql: string, vals?: unknown[]) => baseExec.query<T>(sql, vals),
      };
      fulfuldeSqliteRepo._injectExecutor(countingExec);

      const rapid = await Promise.all([
        searchFulfuldeStandardUnified('H', { limit: 10 }),
        searchFulfuldeStandardUnified('Ha', { limit: 10 }),
        searchFulfuldeStandardUnified('Hak', { limit: 10 }),
        searchFulfuldeStandardUnified('Hakkillo', { limit: 10 }),
      ]);
      assert.strictEqual(openCount, 1, `Concurrent searches must coalesce into 1 open(), got ${openCount}`);
      assert.strictEqual(rapid[rapid.length - 1].status, 'ok');

      // Missing query terminates cleanly with not_found
      const missingRes = await searchFulfuldeStandardUnified('xyzfulfuldenotaword999');
      assert.strictEqual(missingRes.status, 'not_found');
      assert.strictEqual(missingRes.results.length, 0);
      assert.strictEqual(missingRes.engineSource, 'sqlite-ff');

      // SQLite failure surfaces explicit error status (no silent fallback)
      fulfuldeSqliteRepo._injectExecutor({
        isOpen: () => true,
        getDbPath: () => nativeCoreDbPath,
        open: async () => {},
        close: async () => {},
        query: async () => {
          throw new Error('SQLITE_CANTOPEN: Simulated Fulfulde native query failure');
        },
      });
      const errRes = await searchFulfuldeStandardUnified('Hakkillo');
      assert.strictEqual(errRes.status, 'error');
      assert.strictEqual(errRes.engineSource, 'sqlite-ff');
      assert.ok(errRes.message && errRes.message.includes('SQLITE_CANTOPEN'));

      // Restore executor & remove Extended -> Core still works
      await fulfuldeSqliteRepo.closeConnection();
      fulfuldeSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      const afterExtRemove = await fulfuldePackService.removeExtendedPack();
      assert.strictEqual(afterExtRemove.installed, true);
      assert.strictEqual(afterExtRemove.extendedInstalled, false);

      const coreOnlyCheck = await searchFulfuldeStandardUnified('Muñal', { limit: 5 });
      assert.strictEqual(coreOnlyCheck.status, 'ok');
      assert.strictEqual(coreOnlyCheck.results[0].entry.isCoreOnly, true);

      // Remove Core -> search returns language_not_installed
      const afterCoreRemove = await fulfuldePackService.removePack();
      assert.strictEqual(afterCoreRemove.installed, false);
      const uninstalledCheck = await searchFulfuldeStandardUnified('Muñal');
      assert.strictEqual(uninstalledCheck.status, 'language_not_installed');
      assert.strictEqual(uninstalledCheck.results.length, 0);
    });

    await runTest('06. UI components and native Android plugin wire Fulfulde SQLite cleanly', () => {
      const libSrc = fs.readFileSync('src/components/LanguageLibraryScreen.tsx', 'utf8');
      assert.ok(libSrc.includes("from '../services/fulfuldePackService'"));
      assert.ok(libSrc.includes('fulfuldePackService.refreshStatus()'));
      assert.ok(libSrc.includes('handleInstallFulfuldeExtended'));
      assert.ok(!libSrc.includes('ff-lexica-schema-v4-proto'), 'Prototype manifest must never return to LanguageLibraryScreen');

      const dictSrc = fs.readFileSync('src/components/DictionaryScreen.tsx', 'utf8');
      assert.ok(dictSrc.includes('searchFulfuldeStandardUnified'));
      assert.ok(dictSrc.includes("sourceLang === 'ff' && isFulfuldeSqliteIntegrationEnabled()) return null"));
      assert.ok(dictSrc.includes('fulfuldeRequestIdRef'));
      assert.ok(dictSrc.includes('strictFulfuldeOrthography'));

      const homeSrc = fs.readFileSync('src/components/HomeScreen.tsx', 'utf8');
      assert.ok(homeSrc.includes('searchFulfuldeStandardUnified'));
      assert.ok(homeSrc.includes("sourceLang === 'ff' && isFulfuldeSqliteIntegrationEnabled()) return null"));
      assert.ok(homeSrc.includes('fulfuldeRequestIdRef'));
      assert.ok(homeSrc.includes('Searching Fulfulde dictionary...'));

      const modalSrc = fs.readFileSync('src/components/WordDetailModal.tsx', 'utf8');
      assert.ok(modalSrc.includes('definitionFf'));
      assert.ok(modalSrc.includes('AWAITING_EXTERNAL_REVIEW'));

      const attrSrc = fs.readFileSync('src/components/HausaAttributionAndReviewModal.tsx', 'utf8');
      assert.ok(attrSrc.includes('FULFULDE_PACK_MANIFEST'));
      assert.ok(attrSrc.includes('fulfuldeSqliteRepo.getConflictReviewQueue'));

      const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
      assert.ok(appSrc.includes('fulfuldePackService'));
      assert.ok(appSrc.includes('^ff-sqlite-\\d+$'));

      const javaSrc = fs.readFileSync(
        'android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java',
        'utf8'
      );
      assert.ok(javaSrc.includes('isFulfulde(call)'));
      assert.ok(javaSrc.includes('lexica_fulfuldeSQLite.db'));
      assert.ok(javaSrc.includes('lexica_fulfulde_extended.db'));
    });
  } finally {
    await fulfuldeSqliteRepo.closeConnection();
    fulfuldeSqliteRepo._injectExecutor(null);
    fulfuldeSqliteRepo._injectExtendedDbPathForTest(null);
    fulfuldePackService.resetTestingOverrides();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log(`\nSUMMARY: ${passed}/${total} Fulfulde Assignment 034 runtime integration tests passed.\n`);
  if (passed !== total) {
    process.exit(1);
  }
}

void main();
