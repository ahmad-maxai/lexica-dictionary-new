export interface FulfuldePackManifest {
  packId: string;
  targetLanguage: 'ff';
  primaryOrthography: string;
  schemaVersion: number;
  packVersion: string;
  datasetVersion: string;
  releaseTag: string;
  downloadUrl: string;
  core: {
    filename: string;
    compressedSizeBytes: number;
    compressedSha256: string;
    uncompressedSizeBytes: number;
    uncompressedSha256: string;
    sqliteQuickCheck: string;
  };
  extended: {
    filename: string;
    compressedSizeBytes: number;
    compressedSha256: string;
    uncompressedSizeBytes: number;
    uncompressedSha256: string;
    sqliteQuickCheck: string;
  };
  statistics: {
    acceptedEntries: number;
    distinctHeadwords: number;
    totalSenses: number;
    totalWordForms: number;
    entriesWithExamples: number;
    definitionTypes: Record<string, number>;
    byVariety: Record<string, number>;
    byVerificationStatus: Record<string, number>;
  };
}

export const FULFULDE_PACK_MANIFEST: FulfuldePackManifest = {
  packId: 'ff-lexica-schema-v4-recovery',
  targetLanguage: 'ff',
  primaryOrthography: 'UNESCO Bamako (1966) / NERDC Nigerian Fulfulde Latin (ɓ, ɗ, ƴ, ŋ, ɲ)',
  schemaVersion: 4,
  packVersion: '0.6.0-ff-recovery-core',
  datasetVersion: '2026.11-fulfulde-recovery-schema-v4',
  releaseTag: 'prototype-ff-recovery-v0.6.0',
  downloadUrl: 'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ff-recovery-v0.6.0/lexica_fulfulde_core.db.gz',
  core: {
    filename: 'lexica_fulfulde_core.db.gz',
    compressedSizeBytes: 7522,
    compressedSha256: '678c127b32fe3ce7a248c45945a786fb9e91ae1496c6631b274ff5cf48c94269',
    uncompressedSizeBytes: 81920,
    uncompressedSha256: 'f039121c7ed20e68aa6643829c88b7bbfae46615b87f3fce8744391f83d0d785',
    sqliteQuickCheck: 'ok',
  },
  extended: {
    filename: 'lexica_fulfulde_extended.db.gz',
    compressedSizeBytes: 4943,
    compressedSha256: '723a850a52ff32b086c2ad34993fff247a7b9c1b17725e7e6000b4d4203813dc',
    uncompressedSizeBytes: 32768,
    uncompressedSha256: '541a287f8941ae0392ce60994f7be7727ec73820d69396ecdd7a43fa9b683df2',
    sqliteQuickCheck: 'ok',
  },
  statistics: {
    acceptedEntries: 20,
    distinctHeadwords: 20,
    totalSenses: 20,
    totalWordForms: 23,
    entriesWithExamples: 20,
    definitionTypes: {
      bilingual_explanation: 20,
    },
    byVariety: {
      nigerian_adamawa: 16,
      pan_fulfulde: 3,
      pulaar_futa_tooro: 1,
    },
    byVerificationStatus: {
      academic_verified: 19,
      community_reviewed: 1,
    },
  },
};

export function validateFulfuldePackManifest(manifest: Partial<FulfuldePackManifest> | null | undefined) {
  if (!manifest || !manifest.packId || !manifest.downloadUrl) {
    return { valid: false, missingOrInvalidFields: ['packId', 'downloadUrl'], message: 'Invalid manifest' };
  }
  return { valid: true, missingOrInvalidFields: [], message: 'Valid Fulfulde pack manifest' };
}

const FULFULDE_FEATURE_FLAG_KEY = 'lexica_enable_fulfulde_sqlite';
let runtimeFulfuldeOverride: boolean | null = null;

export function isFulfuldeSqliteIntegrationEnabled(): boolean {
  if (runtimeFulfuldeOverride !== null) {
    return runtimeFulfuldeOverride;
  }
  if (typeof window !== 'undefined') {
    try {
      const override = window.localStorage.getItem(FULFULDE_FEATURE_FLAG_KEY);
      if (override === 'false') return false;
      if (override === 'true') return true;
    } catch {
      // Ignore
    }
  }
  return true;
}

export function setFulfuldeSqliteIntegrationEnabled(enabled: boolean | null): void {
  runtimeFulfuldeOverride = enabled;
  if (typeof window !== 'undefined') {
    try {
      if (enabled === null) {
        window.localStorage.removeItem(FULFULDE_FEATURE_FLAG_KEY);
      } else {
        window.localStorage.setItem(FULFULDE_FEATURE_FLAG_KEY, String(enabled));
      }
    } catch {
      // Ignore
    }
  }
}
