import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  FRENCH_PACK_MANIFEST,
  isFrenchSqliteIntegrationEnabled,
  setFrenchSqliteIntegrationEnabled,
  validateFrenchPackManifest,
} from '../src/config/frenchDictionaryConfig';
import {
  frenchPackService,
  FrenchPackInstallError,
} from '../src/services/frenchPackService';
import { frenchSqliteRepo } from '../src/services/frenchSqliteRepository';
import { searchFrenchStandardUnified } from '../src/services/frenchSearchCoordinator';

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
      throw new Error('French SQLite connection is not open.');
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
  console.log('LEXICA ASSIGNMENT 033 FRENCH RUNTIME INTEGRATION TEST SUITE');
  console.log('================================================================\n');

  setFrenchSqliteIntegrationEnabled(true);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lexica-fr-033-'));
  const nativeFilesDir = path.join(tempRoot, 'android_files');
  const nativeCoreDbPath = path.join(nativeFilesDir, 'lexica_frenchSQLite.db');
  const nativeExtDbPath = path.join(nativeFilesDir, 'lexica_french_extended.db');
  const nativeStateFile = path.join(nativeFilesDir, 'native_fr_pack_state.json');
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
            throw new Error('French Core SQLite quick_check failed');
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
          datasetVersion: FRENCH_PACK_MANIFEST.datasetVersion,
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
        assert.strictEqual(opts.lang, 'fr');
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
          throw new Error('NETWORK_TIMEOUT: Simulated connection drop downloading French Core');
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
          throw new Error('French Extended SQLite database is not installed.');
        }
        if (!status.installed) {
          throw new Error('French Core SQLite database is not installed.');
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
      const validation = validateFrenchPackManifest(FRENCH_PACK_MANIFEST);
      assert.strictEqual(validation.valid, true, validation.message);
      assert.strictEqual(isFrenchSqliteIntegrationEnabled(), true);
      assert.strictEqual(FRENCH_PACK_MANIFEST.machineTranslatedCount, 0);

      localStore.set(
        'lexica_french_pack_status_v4',
        JSON.stringify({
          installed: true,
          dbPath: '/fake/nonexistent/lexica_frenchSQLite.db',
          acceptedEntries: 151421,
        })
      );

      frenchSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      frenchSqliteRepo._injectExtendedDbPathForTest(null);
      frenchPackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });

      const status = await frenchPackService.refreshStatus();
      assert.strictEqual(status.installed, false, 'Native getPackStatus must override stale localStorage flag');
      assert.strictEqual(status.acceptedEntries, 0);
      assert.strictEqual(frenchSqliteRepo.isPackActive(), false);

      const res = await searchFrenchStandardUnified('bonjour');
      assert.strictEqual(res.status, 'language_not_installed');
      assert.strictEqual(res.engineSource, 'sqlite-fr');
      assert.strictEqual(res.results.length, 0);
    });

    await runTest('02. Download failure handling and retry installing Core from published Release URL', async () => {
      assert.ok(
        FRENCH_PACK_MANIFEST.downloadUrl?.includes(
          '/releases/download/prototype-fr-core-v0.7.0/lexica_french_core.db.gz'
        ),
        'Core download URL must point to prototype-fr-core-v0.7.0 release asset'
      );

      await assert.rejects(
        () => frenchPackService.installPack(),
        (err: unknown) => err instanceof FrenchPackInstallError && err.code === 'INSTALL_FAILED'
      );
      const failedStatus = frenchPackService.getCachedStatus();
      assert.strictEqual(failedStatus.installed, false);
      assert.ok(failedStatus.error && failedStatus.error.includes('NETWORK_TIMEOUT'));
      assert.strictEqual(frenchPackService.getCachedProgress().stage, 'error');

      const installedStatus = await frenchPackService.installPack();
      assert.strictEqual(installedStatus.installed, true);
      assert.strictEqual(installedStatus.error, null);
      assert.strictEqual(installedStatus.acceptedEntries, 151421);
      assert.strictEqual(installedStatus.distinctHeadwords, 135654);
      assert.strictEqual(installedStatus.totalWordForms, 857203);
      assert.strictEqual(installedStatus.extendedInstalled, false);
      assert.strictEqual(frenchPackService.getCachedProgress().stage, 'installed');
      assert.ok(fs.existsSync(nativeCoreDbPath), 'French Core DB must exist on disk after installation');
    });

    await runTest('03. Core standalone searches: accents, ligatures, apostrophes, inflections, conjugations & EN reverse', async () => {
      assert.strictEqual(frenchSqliteRepo.isPackActive(), true);

      // Exact accented lookup
      const cafeRes = await searchFrenchStandardUnified('café', { strictDiacritics: true });
      assert.strictEqual(cafeRes.status, 'ok');
      assert.strictEqual(cafeRes.engineSource, 'sqlite-fr');
      const cafeNoun = cafeRes.results.find((r) => r.entry.id === 'fr-sqlite-23521')?.entry;
      assert.ok(cafeNoun, 'café noun (fr-sqlite-23521) must be found');
      assert.strictEqual(cafeNoun.isCoreOnly, true);
      assert.strictEqual(cafeNoun.extendedInstalled, false);
      assert.ok(cafeNoun.definitionFr && cafeNoun.definitionEn, 'Must preserve split FR and EN definitions');

      // Flexible diacritic lookup: ete -> été
      const eteRes = await searchFrenchStandardUnified('ete', { strictDiacritics: false });
      assert.strictEqual(eteRes.status, 'ok');
      assert.ok(eteRes.results.some((r) => r.entry.headword === 'été'));

      // Ligature lookup: coeur -> cœur
      const coeurRes = await searchFrenchStandardUnified('coeur', { strictDiacritics: false });
      assert.strictEqual(coeurRes.status, 'ok');
      assert.ok(coeurRes.results.some((r) => r.entry.id === 'fr-sqlite-31705' && r.entry.headword === 'cœur'));

      // Apostrophe-flexible lookup: aujourdhui -> aujourd'hui
      const aujRes = await searchFrenchStandardUnified('aujourdhui', { strictDiacritics: false });
      assert.strictEqual(aujRes.status, 'ok');
      assert.ok(aujRes.results.some((r) => r.entry.headword === "aujourd'hui"));

      // Irregular plural & feminine inflections
      const chevauxRes = await searchFrenchStandardUnified('chevaux', { limit: 15 });
      assert.strictEqual(chevauxRes.status, 'ok');
      assert.ok(chevauxRes.results.some((r) => r.entry.id === 'fr-sqlite-28783' && r.entry.headword === 'cheval'));

      const bellesRes = await searchFrenchStandardUnified('belles', { limit: 15 });
      assert.strictEqual(bellesRes.status, 'ok');
      assert.ok(bellesRes.results.some((r) => r.entry.id === 'fr-sqlite-17378' && r.entry.headword === 'beau'));

      // Conjugated verb forms
      const suisRes = await searchFrenchStandardUnified('suis', { limit: 20 });
      assert.strictEqual(suisRes.status, 'ok');
      assert.ok(suisRes.results.some((r) => r.entry.id === 'fr-sqlite-55458' && r.entry.headword === 'être'));
      assert.ok(suisRes.results.some((r) => r.entry.id === 'fr-sqlite-135877' && r.entry.headword === 'suivre'));

      const mangeonsRes = await searchFrenchStandardUnified('mangeons', { limit: 15 });
      assert.strictEqual(mangeonsRes.status, 'ok');
      assert.ok(mangeonsRes.results.some((r) => r.entry.id === 'fr-sqlite-85126' && r.entry.headword === 'manger'));

      // English reverse lookup
      const bookRes = await searchFrenchStandardUnified('book', { limit: 20 });
      assert.strictEqual(bookRes.status, 'ok');
      assert.strictEqual(bookRes.engineSource, 'sqlite-fr');
      assert.ok(bookRes.results.some((r) => r.entry.id === 'fr-sqlite-82233' && r.entry.headword === 'livre'));

      // Alphabet letters
      const letters = await frenchSqliteRepo.getAvailableLetters();
      assert.strictEqual(letters.length, 26);
      assert.ok(letters.includes('A') && letters.includes('É') === false);
    });

    await runTest('04. Extended pack installation: senses, examples, conjugations, etymology, derived words & conflict queue', async () => {
      assert.ok(
        FRENCH_PACK_MANIFEST.extendedCompanion.downloadUrl?.includes(
          '/releases/download/prototype-fr-core-v0.7.0/lexica_french_extended.db.gz'
        )
      );

      const extStatus = await frenchPackService.installExtendedPack();
      assert.strictEqual(extStatus.installed, true);
      assert.strictEqual(extStatus.extendedInstalled, true);
      assert.strictEqual(extStatus.totalSenses, 403747);
      assert.ok(fs.existsSync(nativeExtDbPath), 'French Extended DB must exist on disk after installation');

      const etreRes = await searchFrenchStandardUnified('être', { strictDiacritics: true, limit: 15 });
      assert.strictEqual(etreRes.status, 'ok');
      const etreVerb = etreRes.results.find((r) => r.entry.id === 'fr-sqlite-55458')?.entry;
      assert.ok(etreVerb, 'Verb être (fr-sqlite-55458) must be returned');
      assert.strictEqual(etreVerb.extendedInstalled, true);
      assert.strictEqual(etreVerb.isCoreOnly, false);
      assert.strictEqual(etreVerb.verbGroup, '3e groupe');
      assert.ok(etreVerb.senses && etreVerb.senses.length >= 10, 'Extended must populate rich multi-senses');
      assert.ok(etreVerb.examples && etreVerb.examples.length >= 1, 'Extended must populate usage examples');
      assert.ok(etreVerb.etymology && etreVerb.etymology.length > 10, 'Extended must populate etymology');
      assert.ok(etreVerb.conjugations && etreVerb.conjugations.length >= 1, 'Extended must populate conjugations');
      assert.ok(etreVerb.derivedWords && etreVerb.derivedWords.length >= 1, 'Extended must populate derivedWords');

      const queue = await frenchSqliteRepo.getConflictReviewQueue(10, 0);
      assert.strictEqual(queue.totalCount, 25746);
      assert.strictEqual(queue.items.length, 10);
      assert.ok(queue.items[0].conflictingVersions.length >= 2, 'Conflict entry must preserve competing versions');
    });

    await runTest('05. Persistence across simulated app restart and Extended/Core removal & cleanup', async () => {
      await frenchSqliteRepo.closeConnection();
      frenchSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      frenchPackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });

      const restoredStatus = await frenchPackService.refreshStatus();
      assert.strictEqual(restoredStatus.installed, true);
      assert.strictEqual(restoredStatus.extendedInstalled, true);
      assert.strictEqual(restoredStatus.acceptedEntries, 151421);
      assert.strictEqual(restoredStatus.totalSenses, 403747);

      const postRestartRes = await searchFrenchStandardUnified('manger', { limit: 10 });
      assert.strictEqual(postRestartRes.status, 'ok');
      assert.strictEqual(frenchSqliteRepo.isExtendedAttached(), true);
      const mangerVerb = postRestartRes.results.find((r) => r.entry.id === 'fr-sqlite-85126')?.entry;
      assert.ok(mangerVerb && mangerVerb.verbGroup === '1er groupe' && (mangerVerb.conjugations?.length || 0) > 0);

      const stats = await frenchSqliteRepo.getInstalledStats();
      assert.strictEqual(stats.acceptedEntries, 151421);
      assert.strictEqual(stats.totalSenses, 403747);
      assert.strictEqual(stats.machineTranslatedCount, 0);
      assert.strictEqual(stats.extendedAttached, true);

      // Remove Extended only -> Core still searches cleanly
      const afterExtRemove = await frenchPackService.removeExtendedPack();
      assert.strictEqual(afterExtRemove.installed, true);
      assert.strictEqual(afterExtRemove.extendedInstalled, false);

      const coreOnlyCheck = await searchFrenchStandardUnified('café', { limit: 5 });
      assert.strictEqual(coreOnlyCheck.status, 'ok');
      assert.strictEqual(coreOnlyCheck.results[0].entry.isCoreOnly, true);

      // Remove Core -> search reports language_not_installed without fallback
      const afterCoreRemove = await frenchPackService.removePack();
      assert.strictEqual(afterCoreRemove.installed, false);
      const res = await searchFrenchStandardUnified('café', { strictDiacritics: true });
      assert.strictEqual(res.status, 'language_not_installed');
      assert.strictEqual(res.results.length, 0);
    });

    await runTest('03b. Target words (Savoir + 8 words), nonexistent query & rapid concurrent search coalescing', async () => {
      // Re-install Core & verify searches with Core installed
      await frenchPackService.installPack();
      await frenchSqliteRepo.closeConnection();

      // Track open() calls on a wrapped executor to prove concurrent keystrokes coalesce into 1 open()
      let openCallCount = 0;
      const baseExec = new DiskBackedNodeSqliteExecutor();
      const countingExec = {
        isOpen: () => baseExec.isOpen(),
        getDbPath: () => baseExec.getDbPath(),
        async open(dbPath: string) {
          openCallCount += 1;
          await new Promise((r) => setTimeout(r, 25));
          return baseExec.open(dbPath);
        },
        close: () => baseExec.close(),
        query: <T = Record<string, unknown>>(sql: string, vals?: unknown[]) => baseExec.query<T>(sql, vals),
      };
      frenchSqliteRepo._injectExecutor(countingExec);

      // Simulate typing "S" -> "Sa" -> "Sav" -> "Savo" -> "Savoi" -> "Savoir" rapidly before DB is opened
      const rapid = await Promise.all([
        searchFrenchStandardUnified('S', { limit: 20 }),
        searchFrenchStandardUnified('Sa', { limit: 20 }),
        searchFrenchStandardUnified('Sav', { limit: 20 }),
        searchFrenchStandardUnified('Savo', { limit: 20 }),
        searchFrenchStandardUnified('Savoi', { limit: 20 }),
        searchFrenchStandardUnified('Savoir', { limit: 20 }),
      ]);
      assert.strictEqual(openCallCount, 1, `Concurrent searches must coalesce into 1 open(), got ${openCallCount}`);
      const savoirRes = rapid[rapid.length - 1];
      assert.strictEqual(savoirRes.status, 'ok');
      assert.strictEqual(savoirRes.engineSource, 'sqlite-fr');
      assert.ok(savoirRes.results.some((r) => r.entry.headword.toLowerCase() === 'savoir'), 'Savoir must match');

      // Test all required words + accented/unaccented variants
      const requiredWords: Array<{ query: string; expectedHeadword: string; strict?: boolean }> = [
        { query: 'Savoir', expectedHeadword: 'savoir' },
        { query: 'savoir', expectedHeadword: 'savoir' },
        { query: 'maison', expectedHeadword: 'maison' },
        { query: 'école', expectedHeadword: 'école', strict: true },
        { query: 'ecole', expectedHeadword: 'école', strict: false },
        { query: 'livre', expectedHeadword: 'livre' },
        { query: 'être', expectedHeadword: 'être', strict: true },
        { query: 'etre', expectedHeadword: 'être', strict: false },
        { query: 'avoir', expectedHeadword: 'avoir' },
        { query: 'forêt', expectedHeadword: 'forêt', strict: true },
        { query: 'foret', expectedHeadword: 'forêt', strict: false },
        { query: 'cœur', expectedHeadword: 'cœur', strict: true },
        { query: 'coeur', expectedHeadword: 'cœur', strict: false },
        { query: 'développement', expectedHeadword: 'développement', strict: true },
        { query: 'developpement', expectedHeadword: 'développement', strict: false },
      ];
      for (const item of requiredWords) {
        const res = await searchFrenchStandardUnified(item.query, {
          strictDiacritics: Boolean(item.strict),
          limit: 15,
        });
        assert.strictEqual(res.status, 'ok', `Query "${item.query}" must return ok`);
        assert.ok(
          res.results.some((r) => r.entry.headword.toLowerCase() === item.expectedHeadword),
          `Query "${item.query}" must include headword "${item.expectedHeadword}"`
        );
      }

      // Nonexistent word must terminate cleanly with not_found (0 results, never hang or throw)
      const missingRes = await searchFrenchStandardUnified('xyznotaword999');
      assert.strictEqual(missingRes.status, 'not_found');
      assert.strictEqual(missingRes.results.length, 0);
      assert.strictEqual(missingRes.engineSource, 'sqlite-fr');

      // Simulated SQLite query error -> coordinator returns visible explicit error status (no silent fallback)
      frenchSqliteRepo._injectExecutor({
        isOpen: () => true,
        getDbPath: () => nativeCoreDbPath,
        open: async () => {},
        close: async () => {},
        query: async () => {
          throw new Error('SQLITE_CANTOPEN: Simulated native query failure');
        },
      });
      const errRes = await searchFrenchStandardUnified('Savoir');
      assert.strictEqual(errRes.status, 'error');
      assert.strictEqual(errRes.engineSource, 'sqlite-fr');
      assert.ok(errRes.message && errRes.message.includes('SQLITE_CANTOPEN'));

      // Simulated native getPackStatus failure -> coordinator returns visible explicit error status
      await frenchSqliteRepo.closeConnection();
      frenchSqliteRepo._injectExecutor(new DiskBackedNodeSqliteExecutor());
      const failingBridge = createNativeBridge();
      failingBridge.getPackStatus = async () => {
        throw new Error('NATIVE_STATUS_FAILURE: Simulated bridge error');
      };
      frenchPackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: failingBridge,
      });
      const statusErrRes = await searchFrenchStandardUnified('Savoir');
      assert.strictEqual(statusErrRes.status, 'error');
      assert.ok(statusErrRes.message && statusErrRes.message.includes('NATIVE_STATUS_FAILURE'));

      // Clean up Core state before suite finishes
      frenchPackService.setTestingOverrides({
        platform: 'android',
        nativeBridge: createNativeBridge(),
      });
      await frenchPackService.removePack();
    });

    await runTest('06. UI components and native Android plugin wire French SQLite cleanly', () => {
      const libSrc = fs.readFileSync('src/components/LanguageLibraryScreen.tsx', 'utf8');
      assert.ok(libSrc.includes("from '../services/frenchPackService'"));
      assert.ok(libSrc.includes('frenchPackService.refreshStatus()'));
      assert.ok(libSrc.includes('handleInstallFrenchExtended'));

      const dictSrc = fs.readFileSync('src/components/DictionaryScreen.tsx', 'utf8');
      assert.ok(dictSrc.includes('searchFrenchStandardUnified'));
      assert.ok(dictSrc.includes("sourceLang === 'fr' && isFrenchSqliteIntegrationEnabled()) return null"));
      assert.ok(dictSrc.includes('frenchRequestIdRef'));
      assert.ok(dictSrc.includes('finally'));

      const homeSrc = fs.readFileSync('src/components/HomeScreen.tsx', 'utf8');
      assert.ok(homeSrc.includes('searchFrenchStandardUnified'));
      assert.ok(homeSrc.includes("sourceLang === 'fr' && isFrenchSqliteIntegrationEnabled()) return null"));
      assert.ok(homeSrc.includes('frenchRequestIdRef'));
      assert.ok(homeSrc.includes('finally'));
      assert.ok(homeSrc.includes('Try Again'));

      const modalSrc = fs.readFileSync('src/components/WordDetailModal.tsx', 'utf8');
      assert.ok(modalSrc.includes('word.conjugations'));
      assert.ok(modalSrc.includes('word.verbGroup'));

      const attrSrc = fs.readFileSync('src/components/HausaAttributionAndReviewModal.tsx', 'utf8');
      assert.ok(attrSrc.includes('FRENCH_PACK_MANIFEST'));
      assert.ok(attrSrc.includes('frenchSqliteRepo.getConflictReviewQueue'));

      const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
      assert.ok(appSrc.includes('frenchPackService'));
      assert.ok(appSrc.includes('^fr-sqlite-\\d+$'));

      const javaSrc = fs.readFileSync(
        'android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java',
        'utf8'
      );
      assert.ok(javaSrc.includes('lexica_frenchSQLite.db'));
      assert.ok(javaSrc.includes('lexica_french_extended.db'));
      assert.ok(javaSrc.includes('statusExecutor'));
      assert.ok(javaSrc.includes('validateStagingDatabaseFast'));
    });
  } finally {
    await frenchSqliteRepo.closeConnection();
    frenchSqliteRepo._injectExecutor(null);
    frenchSqliteRepo._injectExtendedDbPathForTest(null);
    frenchPackService.resetTestingOverrides();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log(`\nSUMMARY: ${passed}/${total} French Assignment 033 runtime integration tests passed.\n`);
  if (passed !== total) {
    process.exit(1);
  }
}

void main();
