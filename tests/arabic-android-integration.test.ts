import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  ARABIC_PACK_MANIFEST,
  validateArabicPackManifest,
  isArabicSqliteIntegrationEnabled,
  setArabicSqliteIntegrationEnabled,
} from '../src/config/arabicDictionaryConfig';
import {
  arabicPackService,
  ArabicPackInstallError,
} from '../src/services/arabicPackService';
import {
  arabicSqliteRepo,
  ArabicSqliteRepository,
} from '../src/services/arabicSqliteRepository';
import { searchArabicStandardUnified } from '../src/services/arabicSearchCoordinator';
import { TextNormalization } from '../src/services/textNormalization';

const require = createRequire(import.meta.url);
let NodeDatabaseSync: (new (path: string, opts?: { readOnly?: boolean }) => {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown };
  close(): void;
}) | null = null;
try {
  const mod = require('node:sqlite') as { DatabaseSync?: typeof NodeDatabaseSync };
  if (mod?.DatabaseSync) NodeDatabaseSync = mod.DatabaseSync;
} catch {
  NodeDatabaseSync = null;
}

const REMEDIATED_CORE_DB = '/tmp/remediation_arabic/lexica_arabic_core.db';
const REMEDIATED_EXT_DB = '/tmp/remediation_arabic/lexica_arabic_extended.db';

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
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

class NodeSqliteExecutor {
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
    if (!this.isOpen() || !this.dbPath) throw new Error('Database not open.');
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

async function main() {
  fs.mkdirSync('/tmp/remediation_arabic', { recursive: true });
  if (!fs.existsSync(REMEDIATED_CORE_DB)) {
    const coreGz = fs.readFileSync('lexica_arabic_core.db.gz');
    fs.writeFileSync(REMEDIATED_CORE_DB, zlib.gunzipSync(coreGz));
  }
  if (!fs.existsSync(REMEDIATED_EXT_DB)) {
    const extGz = fs.readFileSync('lexica_arabic_extended.db.gz');
    fs.writeFileSync(REMEDIATED_EXT_DB, zlib.gunzipSync(extGz));
  }

  console.log('\n================================================================');
  console.log('LEXICA ARABIC ASSIGNMENT 026 ANDROID INTEGRATION TEST SUITE');
  console.log('================================================================\n');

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

  await runTest('AR.1 Remediated Arabic Manifest & Checksum Verification', () => {
    const validation = validateArabicPackManifest(ARABIC_PACK_MANIFEST);
    assert.strictEqual(validation.valid, true, validation.message);
    assert.strictEqual(isArabicSqliteIntegrationEnabled(), true);

    const diskManifest = JSON.parse(fs.readFileSync('arabic_pack_manifest.json', 'utf8')) as {
      compressedSha256: string;
      uncompressedSha256: string;
      compressedSizeBytes: number;
      uncompressedSizeBytes: number;
      acceptedEntries: number;
      distinctHeadwords: number;
      distinctRoots: number;
      extendedCompanion: {
        compressedSha256: string;
        uncompressedSha256: string;
        compressedSizeBytes: number;
        uncompressedSizeBytes: number;
      };
    };

    assert.strictEqual(diskManifest.compressedSha256, ARABIC_PACK_MANIFEST.compressedSha256);
    assert.strictEqual(diskManifest.uncompressedSha256, ARABIC_PACK_MANIFEST.uncompressedSha256);
    assert.strictEqual(diskManifest.acceptedEntries, 60060);
    assert.strictEqual(diskManifest.distinctHeadwords, 55954);
    assert.strictEqual(diskManifest.distinctRoots, 7303);

    assert.strictEqual(sha256File('lexica_arabic_core.db.gz'), ARABIC_PACK_MANIFEST.compressedSha256);
    assert.strictEqual(fs.statSync('lexica_arabic_core.db.gz').size, ARABIC_PACK_MANIFEST.compressedSizeBytes);
    assert.strictEqual(
      sha256File('lexica_arabic_extended.db.gz'),
      ARABIC_PACK_MANIFEST.extendedCompanion.compressedSha256
    );
    assert.strictEqual(
      fs.statSync('lexica_arabic_extended.db.gz').size,
      ARABIC_PACK_MANIFEST.extendedCompanion.compressedSizeBytes
    );

    const baselineCompressed = '7d5aea43cca2585ccdb6138344747416f91aa87d4b4925ef885b09bb64d4ca75';
    assert.notStrictEqual(
      baselineCompressed,
      ARABIC_PACK_MANIFEST.compressedSha256,
      'Remediated checksums must differ from untouched baseline recovery checksums'
    );
  });

  await runTest('AR.2 Native Java EnglishPackInstallerPlugin Arabic Wiring Verification', () => {
    const javaSrc = fs.readFileSync(
      'android/app/src/main/java/com/lexica/dictionary/EnglishPackInstallerPlugin.java',
      'utf8'
    );
    assert.ok(javaSrc.includes('isArabic(PluginCall call)'), 'Missing isArabic helper in Java plugin');
    assert.ok(javaSrc.includes('lexica_arabicSQLite.db'), 'Missing lexica_arabicSQLite.db filename');
    assert.ok(javaSrc.includes('lexica_arabic_extended.db'), 'Missing lexica_arabic_extended.db filename');
    assert.ok(javaSrc.includes('dbPath.contains("arabic")'), 'Missing Arabic summary check in populateLayerSummary');
    assert.ok(javaSrc.includes('"Arabic"'), 'Missing Arabic display label');
  });

  await runTest('AR.3 Core Standalone Mode, Extended Attachment & Exact Corpus Counts', async () => {
    assert.ok(fs.existsSync(REMEDIATED_CORE_DB), `Missing remediated Core DB at ${REMEDIATED_CORE_DB}`);
    assert.ok(fs.existsSync(REMEDIATED_EXT_DB), `Missing remediated Extended DB at ${REMEDIATED_EXT_DB}`);
    assert.strictEqual(sha256File(REMEDIATED_CORE_DB), ARABIC_PACK_MANIFEST.uncompressedSha256);
    assert.strictEqual(
      sha256File(REMEDIATED_EXT_DB),
      ARABIC_PACK_MANIFEST.extendedCompanion.uncompressedSha256
    );

    const repo = new ArabicSqliteRepository(
      new NodeSqliteExecutor() as unknown as import('../src/services/englishSqliteRepository').SqlQueryExecutor
    );
    const nodeExec = repo['executor'] as unknown as NodeSqliteExecutor;
    await nodeExec.open(REMEDIATED_CORE_DB);

    const coreStats = await repo.getInstalledStats();
    assert.strictEqual(coreStats.acceptedEntries, 60060);
    assert.strictEqual(coreStats.distinctHeadwords, 55954);
    assert.strictEqual(coreStats.arabicMonolingualCount, 15384);
    assert.strictEqual(coreStats.bilingualExplanationCount, 3555);
    assert.strictEqual(coreStats.englishGlossOnlyCount, 41121);
    assert.strictEqual(coreStats.machineTranslatedCount, 0);
    assert.strictEqual(coreStats.wordFormsCount, 725247);
    assert.strictEqual(coreStats.extendedAttached, false);
    assert.strictEqual(coreStats.distinctRoots, 0);

    const coreBook = await repo.searchStandard('كِتَاب', { strictDiacritics: true });
    assert.strictEqual(coreBook.status, 'ok');
    assert.strictEqual(coreBook.engineSource, 'sqlite-ar');
    assert.ok(coreBook.results.length >= 1);
    const coreBookEntry = await repo.getEntryById('ar-sqlite-47018');
    assert.ok(coreBookEntry);
    assert.strictEqual(coreBookEntry.headword, 'كِتَاب');
    assert.strictEqual(coreBookEntry.isCoreOnly, true);
    assert.strictEqual(coreBookEntry.extendedInstalled, false);

    const attached = await repo.attachExtendedCompanion(REMEDIATED_EXT_DB);
    assert.strictEqual(attached, true);

    const extStats = await repo.getInstalledStats();
    assert.strictEqual(extStats.acceptedEntries, 60060);
    assert.strictEqual(extStats.totalSenses, 127456);
    assert.strictEqual(extStats.distinctRoots, 7303);
    assert.strictEqual(extStats.conflictCount, 4221);
    assert.strictEqual(extStats.extendedAttached, true);

    const extBookEntry = await repo.getEntryById('ar-sqlite-47018');
    assert.ok(extBookEntry);
    assert.strictEqual(extBookEntry.extendedInstalled, true);
    assert.strictEqual(extBookEntry.isCoreOnly, false);
    assert.ok(extBookEntry.senses && extBookEntry.senses.length >= 1);

    const queue = await repo.getConflictReviewQueue(20, 0);
    assert.strictEqual(queue.totalCount, 4221);
    assert.strictEqual(queue.items.length, 20);
    assert.ok(queue.items[0].conflictingVersions.length >= 1);

    await repo.close();
  });

  await runTest('AR.4 Arabic Search, Root Lookup, Inflections, Filters, Pagination & Entry 877 Fix', async () => {
    const exec = new NodeSqliteExecutor();
    await exec.open(REMEDIATED_CORE_DB);
    arabicSqliteRepo._injectExecutor(exec);
    arabicSqliteRepo._injectExtendedDbPathForTest(REMEDIATED_EXT_DB);

    const exactRes = await arabicSqliteRepo.searchStandard('كِتَاب', { strictDiacritics: true });
    assert.strictEqual(exactRes.status, 'ok');
    assert.ok(exactRes.results.some((r) => r.entry.id === 'ar-sqlite-47018'));

    const flexRes = await arabicSqliteRepo.searchStandard('كتاب', { strictDiacritics: false });
    assert.strictEqual(flexRes.status, 'ok');
    assert.ok(flexRes.results.some((r) => r.entry.id === 'ar-sqlite-47018'));

    assert.strictEqual(TextNormalization.normalizeArabic('أَكَلَ'), 'اكل');
    assert.strictEqual(TextNormalization.normalizeArabic('مَكْتَبَة'), 'مكتبه');
    assert.strictEqual(TextNormalization.normalizeArabic('حَتَّى'), 'حتي');

    const hamzaRes = await arabicSqliteRepo.searchStandard('اكل', { limit: 15 });
    assert.strictEqual(hamzaRes.status, 'ok');
    assert.ok(hamzaRes.results.length >= 1);

    const rootJoined = await arabicSqliteRepo.searchStandard('كتب', { limit: 20 });
    assert.strictEqual(rootJoined.status, 'ok');
    assert.ok(rootJoined.results.length >= 1);

    const rootSpaced = await arabicSqliteRepo.searchStandard('ك ت ب', { limit: 20 });
    assert.strictEqual(rootSpaced.status, 'ok');
    assert.ok(
      rootSpaced.results.some((r) => r.matchedField === 'root' || (r.entry.rootWord || '').includes('ك')),
      'Spaced root query ك ت ب should match Arabic root records'
    );

    const enBook = await arabicSqliteRepo.searchStandard('book', { limit: 10 });
    assert.strictEqual(enBook.status, 'ok');
    assert.ok(enBook.results.length >= 1);
    assert.strictEqual(enBook.results[0].entry.id, 'ar-sqlite-47018');

    const monoRes = await arabicSqliteRepo.searchStandard('', {
      definitionType: 'arabic_monolingual_definition',
      limit: 10,
    });
    assert.strictEqual(monoRes.status, 'ok');
    assert.strictEqual(monoRes.results.length, 10);
    assert.ok(monoRes.results.every((r) => r.entry.definitionType === 'arabic_monolingual_definition'));

    const biRes = await arabicSqliteRepo.searchStandard('', {
      definitionType: 'bilingual_explanation',
      limit: 10,
    });
    assert.strictEqual(biRes.status, 'ok');
    assert.ok(biRes.results.every((r) => r.entry.definitionType === 'bilingual_explanation'));

    const glossRes = await arabicSqliteRepo.searchStandard('', {
      definitionType: 'english_gloss',
      limit: 10,
    });
    assert.strictEqual(glossRes.status, 'ok');
    assert.ok(glossRes.results.every((r) => r.entry.definitionType === 'english_gloss'));

    const page1 = await arabicSqliteRepo.searchStandard('', { letter: 'ك', partOfSpeech: 'noun', limit: 5, offset: 0 });
    const page2 = await arabicSqliteRepo.searchStandard('', { letter: 'ك', partOfSpeech: 'noun', limit: 5, offset: 5 });
    assert.strictEqual(page1.results.length, 5);
    assert.strictEqual(page1.hasMore, true);
    assert.strictEqual(page2.results.length, 5);
    assert.notStrictEqual(page1.results[0].entry.id, page2.results[0].entry.id);

    const entry877 = await arabicSqliteRepo.getEntryById('ar-sqlite-877');
    assert.ok(entry877);
    assert.ok(
      !(entry877.definitionEn || '').includes(']]') &&
        !(entry877.definitionAr || '').includes(']]'),
      'Entry 877 must not contain trailing ]] wikitext artifacts'
    );

    const sampleForm = querySqlitePython<{ form_norm: string }>(
      REMEDIATED_CORE_DB,
      `SELECT wf.form_norm
       FROM word_forms wf
       JOIN entries e ON e.id = wf.entry_id
       WHERE wf.form_norm <> e.headword_norm AND LENGTH(wf.form_norm) >= 3
       LIMIT 1;`
    )[0];
    assert.ok(sampleForm?.form_norm);
    const formSearch = await arabicSqliteRepo.searchStandard(sampleForm.form_norm, { limit: 15 });
    assert.strictEqual(formSearch.status, 'ok');
    assert.ok(formSearch.results.length >= 1);

    const letters = await arabicSqliteRepo.getAvailableLetters();
    assert.ok(letters.includes('ا') && letters.includes('ك') && letters.length >= 20);

    const bench = await arabicSqliteRepo.runBenchmark();
    assert.strictEqual(bench.totalEntriesVerified, 60060);

    await arabicSqliteRepo.closeConnection();
    arabicSqliteRepo._injectExecutor(null);
    arabicSqliteRepo._injectExtendedDbPathForTest(null);
  });

  await runTest('AR.5 Native Android Non-Fallback, Failure Recovery, Persistence & Extended Toggle', async () => {
    arabicPackService.resetTestingOverrides();
    arabicSqliteRepo._injectExecutor(null);
    arabicSqliteRepo._injectExtendedDbPathForTest(null);

    const store = new Map<string, string>();
    (globalThis as unknown as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };

    arabicPackService.setTestingOverrides({
      platform: 'android',
      nativeBridge: {
        async getPackStatus() {
          return {
            installed: true,
            dbPath: '/data/user/0/com.lexica.dictionary/files/lexica_arabicSQLite.db',
            acceptedEntries: 0,
            distinctHeadwords: 0,
            totalSenses: 0,
          };
        },
        async installPack() {
          throw new Error('CORRUPT_CHECKSUM: SHA-256 verification failed');
        },
        async cancelInstall() {
          return { cancelled: true };
        },
        async removePack() {
          return { removed: true, availableBytes: 1_500_000_000 };
        },
        async verifyInstalledPack() {
          return { installed: false, acceptedEntries: 0 };
        },
        async getMemoryMetrics() {
          return {
            javaHeapUsedBytes: 0,
            javaHeapMaxBytes: 0,
            nativeHeapAllocatedBytes: 0,
            systemAvailMemBytes: 0,
            systemTotalMemBytes: 0,
            lowMemory: false,
          };
        },
        async addListener() {
          return { remove: async () => {} };
        },
      },
    });

    const rejected = await arabicPackService.refreshStatus();
    assert.strictEqual(rejected.installed, false);
    assert.strictEqual(rejected.acceptedEntries, 0);

    const notInstalledRes = await searchArabicStandardUnified('كتاب');
    assert.strictEqual(notInstalledRes.status, 'language_not_installed');
    assert.strictEqual(notInstalledRes.engineSource, 'sqlite-ar');
    assert.strictEqual(notInstalledRes.results.length, 0);

    await assert.rejects(
      async () => arabicPackService.installPack(),
      (err: unknown) => err instanceof ArabicPackInstallError
    );
    assert.strictEqual(arabicPackService.getCachedStatus().installed, false);

    let coreInstalled = false;
    let extInstalled = false;
    arabicPackService.setTestingOverrides({
      platform: 'android',
      nativeBridge: {
        async getPackStatus() {
          return {
            installed: coreInstalled,
            dbPath: coreInstalled ? REMEDIATED_CORE_DB : '',
            dbSizeBytes: coreInstalled ? ARABIC_PACK_MANIFEST.uncompressedSizeBytes : 0,
            partialBytes: 0,
            availableBytes: 2_000_000_000,
            inProgress: false,
            datasetVersion: ARABIC_PACK_MANIFEST.packVersion,
            schemaVersion: 4,
            packLayer: 'core',
            acceptedEntries: coreInstalled ? ARABIC_PACK_MANIFEST.acceptedEntries : 0,
            distinctHeadwords: coreInstalled ? ARABIC_PACK_MANIFEST.distinctHeadwords : 0,
            totalSenses: coreInstalled
              ? extInstalled
                ? ARABIC_PACK_MANIFEST.totalSenses
                : ARABIC_PACK_MANIFEST.corePrimarySenses
              : 0,
            corePrimarySenses: coreInstalled ? ARABIC_PACK_MANIFEST.corePrimarySenses : 0,
            totalWordForms: coreInstalled ? ARABIC_PACK_MANIFEST.totalWordForms : 0,
            extendedInstalled: extInstalled,
            extendedDbPath: extInstalled ? REMEDIATED_EXT_DB : '',
            extendedDbSizeBytes: extInstalled
              ? ARABIC_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes
              : 0,
          };
        },
        async installPack(opts) {
          assert.strictEqual(opts.lang, 'ar');
          if (opts.packLayer === 'extended') {
            assert.strictEqual(
              opts.compressedSha256,
              ARABIC_PACK_MANIFEST.extendedCompanion.compressedSha256
            );
            extInstalled = true;
            return this.getPackStatus();
          }
          assert.strictEqual(opts.compressedSha256, ARABIC_PACK_MANIFEST.compressedSha256);
          coreInstalled = true;
          return this.getPackStatus();
        },
        async cancelInstall() {
          return { cancelled: true };
        },
        async removePack(opts) {
          if (opts?.packLayer === 'extended') {
            extInstalled = false;
          } else {
            coreInstalled = false;
            extInstalled = false;
          }
          return { removed: true, availableBytes: 2_000_000_000 };
        },
        async verifyInstalledPack() {
          return this.getPackStatus();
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
      },
    });

    const installedCore = await arabicPackService.installPack();
    assert.strictEqual(installedCore.installed, true);
    assert.strictEqual(installedCore.extendedInstalled, false);
    assert.ok(store.get('lexica_arabic_pack_status_v4'));

    const exec = new NodeSqliteExecutor();
    await exec.open(REMEDIATED_CORE_DB);
    arabicSqliteRepo._injectExecutor(exec);
    const liveSearch = await searchArabicStandardUnified('كتاب');
    assert.strictEqual(liveSearch.status, 'ok');
    assert.strictEqual(liveSearch.engineSource, 'sqlite-ar');
    assert.ok(liveSearch.results.length >= 1);

    const installedExt = await arabicPackService.installExtendedPack();
    assert.strictEqual(installedExt.extendedInstalled, true);
    assert.strictEqual(installedExt.totalSenses, 127456);

    const reloaded = await arabicPackService.refreshStatus();
    assert.strictEqual(reloaded.installed, true);
    assert.strictEqual(reloaded.extendedInstalled, true);

    const afterExtRemove = await arabicPackService.removeExtendedPack();
    assert.strictEqual(afterExtRemove.installed, true);
    assert.strictEqual(afterExtRemove.extendedInstalled, false);

    await arabicPackService.removePack();
    assert.strictEqual(arabicPackService.getCachedStatus().installed, false);

    await arabicSqliteRepo.closeConnection();
    arabicSqliteRepo._injectExecutor(null);
    arabicPackService.resetTestingOverrides();
    setArabicSqliteIntegrationEnabled(true);
  });

  console.log(`\nSUMMARY: ${passed}/${total} Arabic Assignment 026 integration tests passed.\n`);
  if (passed !== total) {
    process.exit(1);
  }
}

void main();
