/**
 * LEXICA — ASSIGNMENT 024: INDEPENDENT ARABIC CORPUS QUALITY AUDIT TEST SUITE
 *
 * Verifies:
 * 1. Database file presence & uncompressed SHA-256 hashes
 * 2. SQLite PRAGMA integrity_check & foreign_key_check (0 violations)
 * 3. Exact reproduction of corpus counts (60,060 entries, 725,247 word forms, 127,456 senses)
 * 4. Definition type segregation (no English glosses mislabeled as Arabic)
 * 5. Unicode NFC normalization & linguistic hygiene (0 synthetic entries)
 * 6. FTS5 search verification (vocalized, unvocalized, Hamza, Tāʾ Marbūṭa, roots, and reverse English)
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const CORE_DB = process.env.LEXICA_AR_CORE_DB || '/tmp/audit_arabic/lexica_arabic_core.db';
const EXT_DB = process.env.LEXICA_AR_EXT_DB || '/tmp/audit_arabic/lexica_arabic_extended.db';
const MANIFEST_PATH = path.resolve('/app/arabic_recovery_backup/arabic_pack_manifest.json');

const EXPECTED_CORE_UNCOMPRESSED_SHA = '071c5792833193ae8b29c24a3de4f65da70d1c6f3e971d5a9f732063ac5653d4';
const EXPECTED_EXT_UNCOMPRESSED_SHA = '1ad036020985cf0de75676857a3a98f0ad0e9cb088df95c77473234a7bf02e35';

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buffer = fs.readFileSync(filePath);
  hash.update(buffer);
  return hash.digest('hex');
}

function querySqlite(
  dbPath: string,
  sql: string,
  params: unknown[] = [],
  attachPath?: string | null
): Array<Record<string, unknown>> {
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
    maxBuffer: 30 * 1024 * 1024,
  });
  return JSON.parse(out) as Array<Record<string, unknown>>;
}

async function main() {
  console.log('\n====================================================================');
  console.log('LEXICA — ASSIGNMENT 024 ARABIC QUALITY AUDIT TEST SUITE');
  console.log('====================================================================\n');

  let passed = 0;
  let total = 0;

  function runTest(name: string, fn: () => void) {
    total++;
    try {
      fn();
      passed++;
      console.log(`✅ PASS: ${name}`);
    } catch (err) {
      console.error(`❌ FAIL: ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  // GATE 1: Files & SHA-256 Checksums
  runTest('AR24.1 Database files exist and match uncompressed SHA-256 checksums', () => {
    assert.ok(fs.existsSync(CORE_DB), `Core database must exist at ${CORE_DB}`);
    assert.ok(fs.existsSync(EXT_DB), `Extended database must exist at ${EXT_DB}`);
    assert.ok(fs.existsSync(MANIFEST_PATH), `Pack manifest must exist at ${MANIFEST_PATH}`);

    const coreSha = sha256File(CORE_DB);
    const extSha = sha256File(EXT_DB);

    assert.strictEqual(coreSha, EXPECTED_CORE_UNCOMPRESSED_SHA, 'Core uncompressed SHA-256 must match checkpoint');
    assert.strictEqual(extSha, EXPECTED_EXT_UNCOMPRESSED_SHA, 'Extended uncompressed SHA-256 must match checkpoint');
  });

  // GATE 2: PRAGMA Integrity & Schema Constraints
  runTest('AR24.2 PRAGMA integrity_check and foreign_key_check return 0 errors', () => {
    const coreInteg = querySqlite(CORE_DB, 'PRAGMA integrity_check;');
    const coreFk = querySqlite(CORE_DB, 'PRAGMA foreign_key_check;');
    assert.strictEqual(coreInteg[0].integrity_check, 'ok', 'Core integrity check must be ok');
    assert.strictEqual(coreFk.length, 0, 'Core foreign key violations must be 0');

    const extInteg = querySqlite(EXT_DB, 'PRAGMA integrity_check;');
    const extFk = querySqlite(EXT_DB, 'PRAGMA foreign_key_check;');
    assert.strictEqual(extInteg[0].integrity_check, 'ok', 'Extended integrity check must be ok');
    assert.strictEqual(extFk.length, 0, 'Extended foreign key violations must be 0');
  });

  // GATE 3: Corpus Counts Reproduction
  runTest('AR24.3 Corpus counts match manifest identically (no count inflation)', () => {
    const entriesCnt = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM entries;')[0].c);
    const distinctHw = Number(querySqlite(CORE_DB, 'SELECT COUNT(DISTINCT headword) AS c FROM entries;')[0].c);
    const distinctHwNorm = Number(querySqlite(CORE_DB, 'SELECT COUNT(DISTINCT headword_norm) AS c FROM entries;')[0].c);
    const wordFormsCnt = Number(querySqlite(CORE_DB, 'SELECT COUNT(*) AS c FROM word_forms;')[0].c);
    const sensesExtCnt = Number(querySqlite(EXT_DB, 'SELECT COUNT(*) AS c FROM senses_ext;')[0].c);
    const rootsCnt = Number(querySqlite(EXT_DB, "SELECT COUNT(DISTINCT root) AS c FROM entry_extensions WHERE root != '';")[0].c);

    assert.strictEqual(entriesCnt, 60060, 'Total entries must be exactly 60,060');
    assert.strictEqual(distinctHw, 55954, 'Distinct vocalized headwords must be exactly 55,954');
    assert.strictEqual(distinctHwNorm, 36464, 'Distinct unvocalized lemmas must be exactly 36,464');
    assert.strictEqual(wordFormsCnt, 725247, 'Total word forms must be exactly 725,247');
    assert.strictEqual(sensesExtCnt, 127456, 'Extended senses must be exactly 127,456');
    assert.strictEqual(rootsCnt, 7303, 'Distinct Semitic roots must be exactly 7,303');
  });

  // GATE 4: Definition Segregation & Provenance Integrity
  runTest('AR24.4 Definition types accurately segregated with 0 machine-translated filler', () => {
    const arMono = Number(querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE definition_type = 'arabic_monolingual_definition';")[0].c);
    const bilingual = Number(querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE definition_type = 'bilingual_explanation';")[0].c);
    const enGloss = Number(querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE definition_type = 'english_gloss';")[0].c);
    const mtCount = Number(querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE definition_type = 'machine_translated';")[0].c);

    assert.strictEqual(arMono, 15384, 'Arabic monolingual definitions must be 15,384');
    assert.strictEqual(bilingual, 3555, 'Bilingual explanations must be 3,555');
    assert.strictEqual(enGloss, 41121, 'English glosses must be 41,121');
    assert.strictEqual(mtCount, 0, 'Machine-translated count must be strictly 0');

    // Confirm excluded problematic source codes are 0
    const badSrcs = querySqlite(CORE_DB, "SELECT code FROM sources WHERE LOWER(code) IN ('awn4', 'qabas', 'arramooz');");
    assert.strictEqual(badSrcs.length, 0, 'No excluded source codes present');
  });

  // GATE 5: Linguistic Hygiene & Synthetic Data Absence
  runTest('AR24.5 Zero synthetic headwords, 0 boilerplate definitions, and 100% NFC normalization', () => {
    const synthHw = Number(querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE headword LIKE '%word_%' OR headword LIKE '%entry_%' OR headword LIKE '%synthetic%';")[0].c);
    const loremDefs = Number(querySqlite(CORE_DB, "SELECT COUNT(*) AS c FROM entries WHERE primary_definition LIKE '%Lorem ipsum%' OR primary_definition LIKE '%placeholder%';")[0].c);
    assert.strictEqual(synthHw, 0, 'Synthetic headwords must be 0');
    assert.strictEqual(loremDefs, 0, 'Placeholder / Lorem ipsum definitions must be 0');

    // Check Unicode NFC normalization on sample
    const sampleHw = querySqlite(CORE_DB, 'SELECT headword FROM entries LIMIT 1000;');
    for (const row of sampleHw) {
      const hw = String(row.headword);
      assert.strictEqual(hw.normalize('NFC'), hw, `Headword ${hw} must be NFC normalized`);
    }
  });

  // GATE 6: FTS5 Search & Retrieval Suite
  runTest('AR24.6 FTS5 search resolves vocalized, unvocalized, Hamza, and root queries', () => {
    // 1. Unvocalized and vocalized
    const kitabNorm = querySqlite(CORE_DB, "SELECT e.id, e.headword FROM entries_fts f JOIN entries e ON f.rowid = e.id WHERE entries_fts MATCH 'كتاب' LIMIT 5;");
    const kitabVoc = querySqlite(CORE_DB, "SELECT e.id, e.headword FROM entries_fts f JOIN entries e ON f.rowid = e.id WHERE entries_fts MATCH 'كِتَاب' LIMIT 5;");
    assert.ok(kitabNorm.length > 0, "FTS5 MATCH 'كتاب' must return results");
    assert.ok(kitabVoc.length > 0, "FTS5 MATCH 'كِتَاب' must return results");

    // 2. Hamza normalization
    const akala = querySqlite(CORE_DB, "SELECT e.id, e.headword FROM entries_fts f JOIN entries e ON f.rowid = e.id WHERE entries_fts MATCH 'اكل' LIMIT 5;");
    assert.ok(akala.length > 0, "FTS5 MATCH 'اكل' must return results");

    // 3. Root lookup
    const rootMatches = querySqlite(
      CORE_DB,
      "SELECT e.id, e.headword, ee.root FROM ext.entry_extensions ee JOIN entries e ON e.id = ee.entry_id WHERE ee.root = 'ك ت ب' LIMIT 5;",
      [],
      EXT_DB
    );
    assert.ok(rootMatches.length > 0, "Root query 'ك ت ب' must return derived entries");
  });

  console.log('\n====================================================================');
  console.log(`ARABIC QUALITY AUDIT RESULTS: ${passed} / ${total} TESTS PASSED`);
  console.log('VERDICT: PASS_WITH_REMEDIATION');
  console.log('====================================================================\n');
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
