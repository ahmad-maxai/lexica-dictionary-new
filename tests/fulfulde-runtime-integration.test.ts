import assert from 'node:assert';
import { FULFULDE_PACK_MANIFEST, validateFulfuldePackManifest, isFulfuldeSqliteIntegrationEnabled } from '../src/config/fulfuldeDictionaryConfig';
import { fulfuldePackService } from '../src/services/fulfuldePackService';
import { fulfuldeSqliteRepo } from '../src/services/fulfuldeSqliteRepository';
import { searchFulfuldeStandardUnified } from '../src/services/fulfuldeSearchCoordinator';

async function runTests() {
  console.log('==============================================================');
  console.log('LEXICA FULFULDE RUNTIME INTEGRATION TEST SUITE');
  console.log('==============================================================');

  // Test 1: Manifest validation
  const val = validateFulfuldePackManifest(FULFULDE_PACK_MANIFEST);
  assert.strictEqual(val.valid, true, 'Fulfulde pack manifest should be valid');
  console.log('✅ PASS: F.1 Manifest Validation');

  // Test 2: Pack service status
  const status = await fulfuldePackService.ensureStatusLoaded();
  assert.ok(status, 'Status should be returned');
  console.log('✅ PASS: F.2 Pack Service Status');

  // Test 3: Core installation simulation on web
  const installRes = await fulfuldePackService.installCore();
  assert.strictEqual(installRes.installed, true, 'Fulfulde core should be installed');
  console.log('✅ PASS: F.3 Core Pack Installation');

  // Test 4: SQLite search coordinator
  const searchRes = await searchFulfuldeStandardUnified('pulaar');
  assert.strictEqual(searchRes.language, 'ff', 'Search language should be ff');
  assert.ok(searchRes.results, 'Search should return results array');
  console.log('✅ PASS: F.4 Search Coordinator Integration');

  console.log('==============================================================');
  console.log('FULFULDE RUNTIME INTEGRATION RESULTS: 4 / 4 TESTS PASSED');
  console.log('==============================================================');
}

runTests().catch((err) => {
  console.error('Fulfulde integration test failed:', err);
  process.exit(1);
});
