export interface FulfuldeSourceAttribution {
  id?: number;
  code: string;
  sourceName: string;
  license: string;
  attributionText: string;
  sourceUrl: string;
  licenseUrl?: string;
  datasetVersion: string;
  shareAlikeRequired?: boolean;
  entriesIncludedCount: number;
  role?: string;
}

export interface FulfuldeExtendedManifest {
  packId: string;
  packLayer: 'extended';
  schemaVersion: number;
  packVersion: string;
  optional: boolean;
  autoDownload: boolean;
  compressedSizeBytes: number;
  compressedSha256: string;
  uncompressedSizeBytes: number;
  uncompressedSha256: string;
  downloadUrl?: string | null;
}

export interface FulfuldePackManifest {
  packId: string;
  targetLanguage: 'ff';
  format: 'sqlite-gzip';
  packLayer: 'core';
  schemaVersion: number;
  packVersion: string;
  datasetVersion: string;
  releaseTag: string;
  downloadUrl?: string | null;
  compressedSizeBytes: number;
  compressedSha256: string;
  uncompressedSizeBytes: number;
  uncompressedSha256: string;
  acceptedEntries: number;
  distinctHeadwords: number;
  distinctNormalizedLemmas: number;
  totalSenses: number;
  corePrimarySenses: number;
  totalWordForms: number;
  fulfuldeMonolingualCount: number;
  bilingualExplanationCount: number;
  englishGlossOnlyCount: number;
  frenchGlossOnlyCount: number;
  machineTranslatedCount: number;
  conflictCount: number;
  entriesWithExamples: number;
  entriesWithIpa: number;
  entriesWithAdlamVariant: number;
  wikidataDCaronNormalized: number;
  externalHumanReviewStatus: 'AWAITING_EXTERNAL_REVIEW';
  extendedCompanion: FulfuldeExtendedManifest;
  attribution: {
    sourceName: string;
    license: string;
    attributionText: string;
    sourceUrl: string;
    licenseUrl: string;
  };
  sourceAttributions: FulfuldeSourceAttribution[];
  appVsDataLicensingNote?: string;
}

export interface FulfuldeManifestValidationResult {
  valid: boolean;
  missingOrInvalidFields: string[];
  message: string;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export function validateFulfuldePackManifest(
  manifest: Partial<FulfuldePackManifest> | null | undefined
): FulfuldeManifestValidationResult {
  const missing: string[] = [];
  if (!manifest) {
    return {
      valid: false,
      missingOrInvalidFields: ['manifest'],
      message: 'INVALID_MANIFEST: Fulfulde pack manifest object is missing.',
    };
  }
  if (!manifest.packId || typeof manifest.packId !== 'string' || !manifest.packId.trim()) {
    missing.push('packId');
  }
  if (!manifest.packVersion || typeof manifest.packVersion !== 'string' || !manifest.packVersion.trim()) {
    missing.push('packVersion');
  }
  if (!manifest.datasetVersion || typeof manifest.datasetVersion !== 'string' || !manifest.datasetVersion.trim()) {
    missing.push('datasetVersion');
  }
  if (
    !manifest.downloadUrl ||
    typeof manifest.downloadUrl !== 'string' ||
    !/^https:\/\//i.test(manifest.downloadUrl.trim())
  ) {
    missing.push('downloadUrl');
  }
  if (
    typeof manifest.compressedSizeBytes !== 'number' ||
    !Number.isFinite(manifest.compressedSizeBytes) ||
    manifest.compressedSizeBytes <= 0
  ) {
    missing.push('compressedSizeBytes');
  }
  if (
    typeof manifest.uncompressedSizeBytes !== 'number' ||
    !Number.isFinite(manifest.uncompressedSizeBytes) ||
    manifest.uncompressedSizeBytes <= 0
  ) {
    missing.push('uncompressedSizeBytes');
  }
  if (
    !manifest.compressedSha256 ||
    typeof manifest.compressedSha256 !== 'string' ||
    !SHA256_HEX_REGEX.test(manifest.compressedSha256)
  ) {
    missing.push('compressedSha256');
  }
  if (
    !manifest.uncompressedSha256 ||
    typeof manifest.uncompressedSha256 !== 'string' ||
    !SHA256_HEX_REGEX.test(manifest.uncompressedSha256)
  ) {
    missing.push('uncompressedSha256');
  }

  if (missing.length > 0) {
    return {
      valid: false,
      missingOrInvalidFields: missing,
      message: `INVALID_MANIFEST: Fulfulde pack manifest cannot be installed (invalid fields: ${missing.join(', ')}).`,
    };
  }

  return {
    valid: true,
    missingOrInvalidFields: [],
    message: 'Fulfulde pack manifest validated.',
  };
}

export const FULFULDE_PACK_MANIFEST: FulfuldePackManifest = {
  packId: 'ff-lexica-schema-v4',
  targetLanguage: 'ff',
  format: 'sqlite-gzip',
  packLayer: 'core',
  schemaVersion: 4,
  packVersion: '0.8.0-ff-core',
  datasetVersion: '2026.12-fulfulde-schema-v4-v0.8.0',
  releaseTag: 'prototype-ff-core-v0.8.0',
  downloadUrl:
    'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ff-core-v0.8.0/lexica_fulfulde_core.db.gz',
  compressedSizeBytes: 856370,
  compressedSha256: '8d9474a5a813bf58997336a5f037920f23d1242e3fbf7643068a0e90d7174520',
  uncompressedSizeBytes: 2756608,
  uncompressedSha256: '4353cc325c46a3e4febe94831b2948476ab0d780afadea137063a510620657a0',
  acceptedEntries: 10059,
  distinctHeadwords: 9617,
  distinctNormalizedLemmas: 9278,
  totalSenses: 11810,
  corePrimarySenses: 10059,
  totalWordForms: 5837,
  fulfuldeMonolingualCount: 0,
  bilingualExplanationCount: 80,
  englishGlossOnlyCount: 9525,
  frenchGlossOnlyCount: 454,
  machineTranslatedCount: 0,
  conflictCount: 349,
  entriesWithExamples: 202,
  entriesWithIpa: 90,
  entriesWithAdlamVariant: 459,
  wikidataDCaronNormalized: 83,
  externalHumanReviewStatus: 'AWAITING_EXTERNAL_REVIEW',
  extendedCompanion: {
    packId: 'ff-lexica-schema-v4-extended',
    packLayer: 'extended',
    schemaVersion: 4,
    packVersion: '0.8.0-ff-extended',
    optional: true,
    autoDownload: false,
    compressedSizeBytes: 395512,
    compressedSha256: '9349e6b62fd24ce1b525974bc4100c0e0f07ff2a61e81dd4ff83cae4ab1ecde6',
    uncompressedSizeBytes: 1982464,
    uncompressedSha256: 'fea83084e9fc93395002f6aef969010118350c9055358e2b4baee0df13242c26',
    downloadUrl:
      'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ff-core-v0.8.0/lexica_fulfulde_extended.db.gz',
  },
  attribution: {
    sourceName:
      'Kaikki EN/FR Wiktionary Fula, Wikidata Q33454/Q35022, Unicode CLDR Latin & Adlam, Koelle 1854 Polyglotta, Tatoeba & LEXICA Recovery Corpus',
    license: 'CC BY-SA 4.0 & GFDL; CC0 1.0; Unicode-3.0; CC BY 4.0; CC BY 2.0 FR',
    attributionText:
      'Genuine open-licensed Fulfulde/Fula lexicography compiled from en.wiktionary & fr.wiktionary via Kaikki.org (CC BY-SA 4.0 & GFDL), Wikidata Lexemes Q33454/Q35022 (CC0 1.0), Unicode CLDR Fulfulde Latin & Adlam (Unicode-3.0), Polyglotta Africana via CLDF Lexibank (CC BY 4.0, historical 1854 dialects explicitly labelled), Tatoeba Pulaar & Nigerian Fulfulde (CC BY 2.0 FR / CC BY 4.0), and LEXICA Assignment 016–018 recovery entries (AWAITING_EXTERNAL_REVIEW).',
    sourceUrl: 'https://kaikki.org/dictionary/Fula/',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  sourceAttributions: [
    {
      id: 1,
      code: 'lexica-curated-ff',
      sourceName: 'Lexica Curated & Recovery Fulfulde Corpus (BUK CSNL / Project Research)',
      license: 'CC0 1.0 / Lexica Project License',
      shareAlikeRequired: false,
      role: 'Curated Assignment 016–018 recovery records and starter Fulfulde core vocabulary (AWAITING_EXTERNAL_REVIEW)',
      attributionText:
        'Curated Nigerian Adamawa, Sokoto/Gombe, Pulaar, Pular & Pan-Fulfulde starter and recovery entries authored for LEXICA (AWAITING_EXTERNAL_REVIEW).',
      sourceUrl: 'https://github.com/ahmad-maxai/lexica-dictionary-new',
      datasetVersion: '2026.12-fulfulde-schema-v4-v0.8.0',
      entriesIncludedCount: 77,
    },
    {
      id: 2,
      code: 'kaikki-en-wikt-ff',
      sourceName: 'English Wiktionary Fula via Kaikki.org',
      license: 'CC BY-SA 4.0 & GFDL',
      shareAlikeRequired: true,
      role: 'English glosses, IPA pronunciations, etymology notes, regional variety labels & inflected forms',
      attributionText:
        'Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract). English glosses, IPA, etymology, dialect labels & forms.',
      sourceUrl: 'https://kaikki.org/dictionary/Fula/',
      datasetVersion: '2026-12-07',
      entriesIncludedCount: 1887,
    },
    {
      id: 3,
      code: 'kaikki-fr-wikt-ff',
      sourceName: 'French Wiktionary Peul via Kaikki.org',
      license: 'CC BY-SA 4.0 & GFDL',
      shareAlikeRequired: true,
      role: 'French glosses, IPA pronunciations & Peul plural/verbal forms',
      attributionText:
        'Copyright Wikimedia Contributors (fr.wiktionary.org) & Tatu Ylönen (Kaikki.org / Wiktextract). French glosses, IPA & Peul grammatical forms.',
      sourceUrl: 'https://kaikki.org/frwiktionary/Peul/index.html',
      datasetVersion: '2026-12-07',
      entriesIncludedCount: 454,
    },
    {
      id: 4,
      code: 'wikidata-q33454',
      sourceName: 'Wikidata Lexemes (Fula Q33454 / Fulfulde Q35022)',
      license: 'CC0 1.0',
      shareAlikeRequired: false,
      role: 'Public-domain structured Fula/Fulfulde lexemes, noun classes (P5185), concept glosses & morphological forms',
      attributionText:
        'Public domain structured Fula/Fulfulde lexemes, noun classes (P5185), concept links (P5137) & forms from Wikidata contributors.',
      sourceUrl: 'https://www.wikidata.org/wiki/Wikidata:Lexicographical_data',
      datasetVersion: '2026-12-07',
      entriesIncludedCount: 6371,
    },
    {
      id: 5,
      code: 'unicode-cldr-ff',
      sourceName: 'Unicode CLDR Fulfulde Latin (ff) & Adlam (ff-Adlm)',
      license: 'Unicode-3.0',
      shareAlikeRequired: false,
      role: 'Bilingual Latin + Adlam (𞤀-𞤵) territories, currencies, languages, calendar terms & measurement units',
      attributionText:
        'Copyright Unicode, Inc. Open-licensed Fulfulde calendar terms, units, languages, currencies & territories in both Latin and Adlam scripts.',
      sourceUrl: 'https://github.com/unicode-org/cldr-json',
      datasetVersion: '46-main',
      entriesIncludedCount: 330,
    },
    {
      id: 6,
      code: 'polyglotta-koelle-1854',
      sourceName: 'Polyglotta Africana (Sigismund Koelle 1854, via CLDF Lexibank)',
      license: 'CC BY 4.0',
      shareAlikeRequired: false,
      role: 'Strictly labelled 1854 historical comparative vocabulary (Kano, Goburu, Timbo, Saalum)',
      attributionText:
        'Sigismund Wilhelm Koelle (1854), Polyglotta Africana digitized via CLDF Lexibank. Strictly labelled historical comparative data (Kano, Goburu, Timbo, Saalum).',
      sourceUrl: 'https://github.com/lexibank/polyglottaafricana',
      datasetVersion: '1854 / Lexibank CLDF',
      entriesIncludedCount: 940,
    },
    {
      id: 7,
      code: 'tatoeba-ff',
      sourceName: 'Tatoeba Fulfulde Sentence Corpus (fuc & fuv)',
      license: 'CC BY 2.0 FR / CC BY 4.0',
      shareAlikeRequired: false,
      role: 'Authentic Pulaar (fuc) and Nigerian Fulfulde (fuv) usage sentences paired in Extended companion',
      attributionText:
        'Bilingual Pulaar (fuc) and Nigerian Fulfulde (fuv) usage sentences contributed by Tatoeba Project contributors.',
      sourceUrl: 'https://tatoeba.org/',
      datasetVersion: '2026-12-07',
      entriesIncludedCount: 0,
    },
  ],
  appVsDataLicensingNote:
    'Fulfulde dictionary data is compiled from open-licensed corpora (CC BY-SA 4.0, CC0 1.0, Unicode-3.0, CC BY 4.0, CC BY 2.0 FR). Entries marked AWAITING_EXTERNAL_REVIEW have not yet been audited by external native-speaker Fulfulde linguists. The LEXICA application interface and client software are proprietary.',
};

const FULFULDE_SQLITE_FEATURE_KEY = 'lexica_feature_fulfulde_sqlite_v1';
let inMemoryFeatureEnabled = true;

export function isFulfuldeSqliteIntegrationEnabled(): boolean {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = window.localStorage.getItem(FULFULDE_SQLITE_FEATURE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage access failures
    }
  }
  return inMemoryFeatureEnabled;
}

export function setFulfuldeSqliteIntegrationEnabled(enabled: boolean): void {
  inMemoryFeatureEnabled = enabled;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(FULFULDE_SQLITE_FEATURE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage write failures
    }
  }
}
