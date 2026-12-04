import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

interface NodeSqliteStatement {
  all(...params: unknown[]): Array<Record<string, unknown>>;
  get(...params: unknown[]): Record<string, unknown> | undefined;
}

interface NodeSqliteDatabase {
  prepare(sql: string): NodeSqliteStatement;
  close(): void;
}

type NodeSqliteCtor = new (path: string, opts?: { readOnly?: boolean }) => NodeSqliteDatabase;

const require = createRequire(import.meta.url);
let DatabaseSync: NodeSqliteCtor | null = null;
try {
  const mod = require('node:sqlite') as { DatabaseSync?: NodeSqliteCtor };
  if (mod?.DatabaseSync) {
    DatabaseSync = mod.DatabaseSync;
  }
} catch {
  DatabaseSync = null;
}

function querySqlite(
  dbPath: string,
  sql: string,
  params: unknown[] = [],
  attachPath?: string | null
): Array<Record<string, unknown>> {
  if (DatabaseSync) {
    const db = new NodeSqliteDatabaseWrapper(dbPath, attachPath);
    try {
      return db.all(sql, params);
    } finally {
      db.close();
    }
  }
  const py = `
import json, sqlite3, sys
payload = json.load(sys.stdin)
conn = sqlite3.connect(f"file:{payload['dbPath']}?mode=ro", uri=True)
conn.row_factory = sqlite3.Row
if payload.get("attachPath"):
    conn.execute("ATTACH DATABASE ? AS ext;", (payload["attachPath"],))
rows = [dict(r) for r in conn.execute(payload["sql"], payload.get("params", [])).fetchall()]
conn.close()
print(json.dumps(rows))
`;
  const out = execFileSync('python3', ['-c', py], {
    input: JSON.stringify({ dbPath, attachPath, sql, params }),
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  return JSON.parse(out) as Array<Record<string, unknown>>;
}

class NodeSqliteDatabaseWrapper {
  private db: NodeSqliteDatabase;
  constructor(dbPath: string, attachPath?: string | null) {
    if (!DatabaseSync) {
      throw new Error('DatabaseSync unavailable');
    }
    this.db = new DatabaseSync(dbPath, { readOnly: true });
    if (attachPath) {
      this.db.prepare('ATTACH DATABASE ? AS ext;').all(attachPath);
    }
  }
  all(sql: string, params: unknown[] = []): Array<Record<string, unknown>> {
    return this.db.prepare(sql).all(...params);
  }
  close(): void {
    this.db.close();
  }
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const CORE_DB = path.resolve('lexica_arabic_core.db');
const EXT_DB = path.resolve('lexica_arabic_extended.db');
const CORE_GZ = path.resolve('lexica_arabic_core.db.gz');
const EXT_GZ = path.resolve('lexica_arabic_extended.db.gz');
const MANIFEST_PATH = path.resolve('arabic_pack_manifest.json');

async function main() {
  console.log('\n====================================================================');
  console.log('LEXICA — ASSIGNMENT 022 ARABIC CORPUS RECOVERY & INTEGRITY SUITE');
  console.log('====================================================================\n');

  let passed = 0;
  let total = 0;

  async function runTest(name: string, fn: () => Promise<void> | void) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`✅ PASS: ${name}`);
    } catch (err) {
      console.error(`❌ FAIL: ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  await runTest('AR22.1 Required Schema v4 artifacts & manifest exist', () => {
    assert.ok(fs.existsSync(CORE_DB), 'lexica_arabic_core.db must exist');
    assert.ok(fs.existsSync(EXT_DB), 'lexica_arabic_extended.db must exist');
    assert.ok(fs.existsSync(CORE_GZ), 'lexica_arabic_core.db.gz must exist');
    assert.ok(fs.existsSync(EXT_GZ), 'lexica_arabic_extended.db.gz must exist');
    assert.ok(fs.existsSync(MANIFEST_PATH), 'arabic_pack_manifest.json must exist');

    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    assert.strictEqual(manifest.packId, 'ar-lexica-schema-v4');
    assert.strictEqual(manifest.targetLanguage, 'ar');
    assert.strictEqual(manifest.schemaVersion, 4);
    assert.strictEqual(manifest.machineTranslatedCount, 0);
    assert.ok(manifest.acceptedEntries > 20000, `Expected substantial corpus, got ${manifest.acceptedEntries}`);
    assert.ok(manifest.extendedCompanion, 'extendedCompanion must be declared');
  });

  await runTest('AR22.2 Schema v4 tables, PRAGMA integrity_check, foreign_key_check & metadata match SQL', () => {
    const coreTables = new Set(
      querySqlite(CORE_DB, "SELECT name FROM sqlite_master WHERE type IN ('table','view');").map((r) =>
        String(r.name)
      )
    );
    for (const req of ['metadata', 'sources', 'parts_of_speech', 'entries', 'word_forms', 'entries_fts']) {
      assert.ok(coreTables.has(req), `Core DB missing Schema v4 table: ${req}`);
    }

    const extTables = new Set(
      querySqlite(EXT_DB, "SELECT name FROM sqlite_master WHERE type='table';").map((r) => String(r.name))
    );
    for (const req of ['metadata', 'senses_ext', 'entry_extensions', 'conflict_reviews']) {
      assert.ok(extTables.has(req), `Extended DB missing Schema v4 table: ${req}`);
    }

    const icCore = querySqlite(CORE_DB, 'PRAGMA integrity_check;');
    assert.strictEqual(icCore[0].integrity_check, 'ok', 'Core DB PRAGMA integrity_check failed');
    const icExt = querySqlite(EXT_DB, 'PRAGMA integrity_check;');
    assert.strictEqual(icExt[0].integrity_check, 'ok', 'Extended DB PRAGMA integrity_check failed');

    const fkCheck = querySqlite(CORE_DB, 'PRAGMA foreign_key_check;');
    assert.strictEqual(fkCheck.length, 0, `Foreign key violations found: ${fkCheck.length}`);

    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const entryCnt = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM entries;')[0].c);
    const hwCnt = Number(querySqlite(CORE_DB, 'SELECT COUNT(DISTINCT headword_lower) AS c FROM entries;')[0].c);
    const wfCnt = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM word_forms;')[0].c);
    const senseCnt = Number(querySqlite(EXT_DB, 'SELECT COUNT(*) AS c FROM senses_ext;')[0].c);
    const conflictCnt = Number(querySqlite(EXT_DB, 'SELECT COUNT(*) AS c FROM conflict_reviews;')[0].c);

    assert.strictEqual(entryCnt, manifest.acceptedEntries);
    assert.strictEqual(hwCnt, manifest.distinctHeadwords);
    assert.strictEqual(wfCnt, manifest.totalWordForms);
    assert.strictEqual(senseCnt, manifest.totalSenses);
    assert.strictEqual(conflictCnt, manifest.conflictCount);

    // Cross-DB orphan check
    const orphanSenses = Number(
      querySqlite(
        CORE_DB,
        'SELECT COUNT(*) AS c FROM ext.senses_ext s LEFT JOIN entries e ON e.id = s.entry_id WHERE e.id IS NULL;',
        [],
        EXT_DB
      )[0].c
    );
    assert.strictEqual(orphanSenses, 0, 'Found orphan senses_ext rows not linked to Core entries');
  });

  await runTest('AR22.3 Synthetic-data regression guard: zero numbered entries, boilerplate defs, fake IPA, or AI-translated sources', () => {
    // Reject numbered synthetic headwords like كلمة1, مدرسة2, كاتب3
    const numberedRows = querySqlite(
      CORE_DB,
      "SELECT id, headword FROM entries WHERE headword GLOB '*[0-9]' AND headword NOT GLOB '*[a-zA-Z]*';"
    );
    const syntheticNumbered = numberedRows.filter((r) => /[\u0600-\u06FF]\s*\d+$/.test(String(r.headword)));
    assert.strictEqual(
      syntheticNumbered.length,
      0,
      `Found synthetic numbered Arabic headwords: ${JSON.stringify(syntheticNumbered.slice(0, 5))}`
    );

    // Reject Assignment 020 synthetic boilerplate phrases
    const placeholderHits = Number(
      querySqlite(
        CORE_DB,
        `SELECT COUNT(*) AS c FROM entries
         WHERE lower(primary_definition) LIKE 'arabic lexical entry%'
            OR definition_ar LIKE 'تعريف معجمي أصلي للكلمة%'
            OR lower(primary_definition) IN ('n/a', 'tbd', 'todo', 'definition needed')
            OR trim(primary_definition) = '';`
      )[0].c
    );
    assert.strictEqual(placeholderHits, 0, `Found ${placeholderHits} placeholder/boilerplate definitions`);

    // Ensure no synthetic definition dominates (> 200 rows sharing exact same definition_ar)
    const topRepeatedAr = querySqlite(
      CORE_DB,
      `SELECT definition_ar, COUNT(*) AS c FROM entries
       WHERE definition_ar IS NOT NULL
       GROUP BY definition_ar ORDER BY c DESC LIMIT 5;`
    );
    for (const row of topRepeatedAr) {
      assert.ok(
        Number(row.c) < 200,
        `Suspicious boilerplate repetition in definition_ar (${row.c} rows): ${String(row.definition_ar).slice(0, 80)}`
      );
    }

    // Ensure no placeholder IPA (like Assignment 020 "[ka.li.ma]") repeats anomalously (> 300 rows)
    const topIpa = querySqlite(
      CORE_DB,
      `SELECT primary_ipa, COUNT(*) AS c FROM entries
       WHERE primary_ipa IS NOT NULL
       GROUP BY primary_ipa ORDER BY c DESC LIMIT 3;`
    );
    for (const row of topIpa) {
      assert.ok(
        Number(row.c) < 300,
        `Suspicious placeholder IPA repeated across ${row.c} distinct entries: ${row.primary_ipa}`
      );
    }

    // Zero machine_translated records in Core or Extended
    const mtCore = Number(
      querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE definition_type = 'machine_translated';")[0].c
    );
    const mtExt = Number(
      querySqlite(EXT_DB, "SELECT COUNT(*) AS c FROM senses_ext WHERE definition_type = 'machine_translated';")[0].c
    );
    assert.strictEqual(mtCore, 0, 'Core DB must have zero machine_translated rows');
    assert.strictEqual(mtExt, 0, 'Extended DB must have zero machine_translated rows');

    // Verify only clean open-licensed human/community sources are registered
    const srcs = querySqlite(CORE_DB, 'SELECT code, license FROM sources;');
    const badCodes = srcs.filter((s) =>
      ['awn4', 'arabic-wordnet-v4', 'qabas', 'quranic-corpus', 'arramooz'].includes(String(s.code).toLowerCase())
    );
    assert.strictEqual(badCodes.length, 0, `Excluded source present: ${JSON.stringify(badCodes)}`);
  });

  await runTest('AR22.4 Populated FTS5 search: vocalized, unvocalized, hamza/tāʾ-marbūṭa/alif-maqṣūra, root & English lookup', () => {
    const ftsCount = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM entries_fts;')[0].c);
    const entryCount = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM entries;')[0].c);
    assert.strictEqual(ftsCount, entryCount, `entries_fts count (${ftsCount}) must equal entries (${entryCount})`);

    // Unvocalized Arabic query matching vocalized entry (كِتَاب / كتاب)
    const kitabRows = querySqlite(
      CORE_DB,
      `SELECT e.id, e.headword, e.definition_en, e.definition_ar
       FROM entries_fts f JOIN entries e ON e.id = f.rowid
       WHERE entries_fts MATCH 'كتاب' LIMIT 15;`
    );
    assert.ok(kitabRows.length > 0, "FTS5 MATCH 'كتاب' must return real entries");

    // Vocalized query also resolves cleanly via FTS5
    const kitabVocRows = querySqlite(
      CORE_DB,
      `SELECT e.id, e.headword FROM entries_fts f JOIN entries e ON e.id = f.rowid
       WHERE entries_fts MATCH 'كِتَاب' LIMIT 10;`
    );
    assert.ok(kitabVocRows.length > 0, "FTS5 MATCH 'كِتَاب' must match");

    // Hamza-stripped lookup ("اكل" -> "أَكَلَ" / "أكل"; "اسلام" -> "إِسْلَام" / "إسلام")
    const akalaRows = querySqlite(
      CORE_DB,
      `SELECT e.headword FROM entries_fts f JOIN entries e ON e.id = f.rowid
       WHERE entries_fts MATCH 'اكل' LIMIT 10;`
    );
    assert.ok(akalaRows.length > 0, "Normalized hamza query 'اكل' must match");

    // Tāʾ marbūṭa -> hāʾ normalization ("مكتبه" -> "مَكْتَبَة")
    const maktabaRows = querySqlite(
      CORE_DB,
      `SELECT e.headword FROM entries_fts f JOIN entries e ON e.id = f.rowid
       WHERE entries_fts MATCH 'مكتبه' LIMIT 10;`
    );
    assert.ok(maktabaRows.length > 0, "Normalized tāʾ marbūṭa query 'مكتبه' must match");

    // Alif maqṣūra -> yāʾ normalization ("حتي" -> "حَتَّى" / "حتى")
    const hattaRows = querySqlite(
      CORE_DB,
      `SELECT e.headword FROM entries_fts f JOIN entries e ON e.id = f.rowid
       WHERE entries_fts MATCH 'حتي' LIMIT 10;`
    );
    assert.ok(hattaRows.length > 0, "Normalized alif maqṣūra query 'حتي' must match");

    // Conjugated / inflected form lookup via word_forms joining back to genuine parent lemma
    const inflRows = querySqlite(
      CORE_DB,
      `SELECT e.id, e.headword, wf.form, s.code
       FROM word_forms wf
       JOIN entries e ON e.id = wf.entry_id
       JOIN sources s ON s.id = e.source_id
       WHERE wf.form_norm = 'يكتب' OR wf.form = 'يَكْتُبُ' LIMIT 10;`
    );
    assert.ok(inflRows.length > 0, "Inflected form lookup ('يكتب') must resolve to parent verb lemma");

    // Root-based lookup via word_forms & entry_extensions
    const rootRows = querySqlite(
      CORE_DB,
      `SELECT e.id, e.headword, ext.root
       FROM entry_extensions ext JOIN entries e ON e.id = ext.entry_id
       WHERE ext.root = 'ك ت ب' LIMIT 10;`,
      [],
      EXT_DB
    );
    assert.ok(rootRows.length >= 2, "Root lookup for 'ك ت ب' must return multiple related entries");

    // English reverse gloss lookup via FTS5
    const bookRows = querySqlite(
      CORE_DB,
      `SELECT e.id, e.headword, e.definition_en
       FROM entries_fts f JOIN entries e ON e.id = f.rowid
       WHERE entries_fts MATCH 'book' LIMIT 15;`
    );
    assert.ok(bookRows.some((r) => String(r.headword).includes('كتاب') || String(r.headword).includes('كِتَاب')),
      "English reverse FTS5 search 'book' must retrieve Arabic 'كتاب' / 'كِتَاب'");
  });

  await runTest('AR22.5 Unicode NFC integrity, wikitext cleanliness, dialect tagging & conflict preservation', () => {
    const dirtyMarkup = Number(
      querySqlite(
        CORE_DB,
        `SELECT COUNT(*) AS c FROM entries
         WHERE headword LIKE '%{{%' OR headword LIKE '%[[%'
            OR definition_ar LIKE '%{{%' OR definition_ar LIKE '%[[%'
            OR headword GLOB '*[A-Za-z]*'
            OR headword LIKE '%\uFFFD%' OR primary_definition LIKE '%\uFFFD%';`
      )[0].c
    );
    assert.strictEqual(dirtyMarkup, 0, 'Zero raw template markup, Latin noise, or U+FFFD replacement chars permitted');

    const noisyWordForms = Number(
      querySqlite(
        CORE_DB,
        `SELECT COUNT(*) AS c FROM word_forms
         WHERE (form GLOB '*[A-Za-z]*' AND form NOT LIKE 'root:%')
            OR form LIKE '#%' OR form LIKE ':%';`
      )[0].c
    );
    assert.strictEqual(noisyWordForms, 0, 'Zero English form-tag strings permitted in word_forms');

    const selfEchoing = Number(
      querySqlite(
        CORE_DB,
        'SELECT COUNT(*) AS c FROM entries WHERE definition_ar IS NOT NULL AND trim(definition_ar) = trim(headword);'
      )[0].c
    );
    assert.strictEqual(selfEchoing, 0, 'Zero self-echoing stub definitions permitted');

    const dialects = querySqlite(CORE_DB, 'SELECT dialect, COUNT(*) AS c FROM entries GROUP BY dialect;');
    const dialectSet = new Set(dialects.map((d) => String(d.dialect)));
    assert.ok(dialectSet.has('Modern Standard Arabic (MSA)'), 'MSA variety must be represented');
    assert.ok(
      dialectSet.has('Classical Arabic') || dialectSet.has('Egyptian Arabic'),
      'Classical or regional dialectal categories must be preserved separately from MSA'
    );

    const conflicts = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM entries WHERE has_conflict = 1;')[0].c);
    assert.ok(conflicts > 0, 'Cross-source differences must be surfaced in has_conflict / conflict_reviews');

    // Genuine Arabic monolingual definitions contain real Arabic script (not English labels)
    const arDefs = querySqlite(
      CORE_DB,
      `SELECT headword, definition_ar FROM entries
       WHERE definition_ar IS NOT NULL LIMIT 200;`
    );
    assert.ok(arDefs.length >= 100, 'Expected substantial genuine Arabic definitions');
    for (const r of arDefs) {
      const def = String(r.definition_ar);
      const arChars = (def.match(/[\u0600-\u06FF]/g) || []).length;
      const latinChars = (def.match(/[A-Za-z]/g) || []).length;
      assert.ok(arChars >= 4 && arChars > latinChars, `Invalid definition_ar on ${r.headword}: ${def}`);
    }
  });

  await runTest('AR22.6 GZIP decompression & SHA-256 verification matches manifest identically', () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

    assert.strictEqual(sha256File(CORE_DB), manifest.uncompressedSha256, 'Core DB SHA-256 mismatch');
    assert.strictEqual(sha256File(CORE_GZ), manifest.compressedSha256, 'Core GZ SHA-256 mismatch');
    assert.strictEqual(fs.statSync(CORE_DB).size, manifest.uncompressedSizeBytes);
    assert.strictEqual(fs.statSync(CORE_GZ).size, manifest.compressedSizeBytes);

    const extM = manifest.extendedCompanion;
    assert.strictEqual(sha256File(EXT_DB), extM.uncompressedSha256, 'Extended DB SHA-256 mismatch');
    assert.strictEqual(sha256File(EXT_GZ), extM.compressedSha256, 'Extended GZ SHA-256 mismatch');
    assert.strictEqual(fs.statSync(EXT_DB).size, extM.uncompressedSizeBytes);
    assert.strictEqual(fs.statSync(EXT_GZ).size, extM.compressedSizeBytes);

    // Actually stream-decompress both .db.gz files and verify decompressed SHA-256 equals DB SHA-256
    const coreDecomp = zlib.gunzipSync(fs.readFileSync(CORE_GZ));
    assert.strictEqual(coreDecomp.length, manifest.uncompressedSizeBytes);
    assert.strictEqual(sha256Buffer(coreDecomp), manifest.uncompressedSha256);

    const extDecomp = zlib.gunzipSync(fs.readFileSync(EXT_GZ));
    assert.strictEqual(extDecomp.length, extM.uncompressedSizeBytes);
    assert.strictEqual(sha256Buffer(extDecomp), extM.uncompressedSha256);
  });

  console.log('\n====================================================================');
  console.log(`ARABIC CORPUS RECOVERY RESULTS: ${passed} / ${total} TESTS PASSED`);
  console.log('====================================================================\n');
  if (passed !== total) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
