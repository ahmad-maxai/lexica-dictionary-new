export interface ChineseSourceAttribution {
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

export interface ChineseExtendedManifest {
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

export interface ChinesePackManifest {
  packId: string;
  targetLanguage: 'zh';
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
  distinctTraditional: number;
  distinctNormalizedLemmas: number;
  totalSenses: number;
  corePrimarySenses: number;
  totalWordForms: number;
  charactersCount: number;
  characterEntriesCount: number;
  wordEntriesCount: number;
  expressionEntriesCount: number;
  measureWordEntriesCount: number;
  entriesWithExamples: number;
  entriesWithIpa: number;
  entriesWithEtymology: number;
  kaikkiEnrichedCount: number;
  englishGlossOnlyCount: number;
  machineTranslatedCount: number;
  conflictCount: number;
  cedictDate: string;
  extendedCompanion: ChineseExtendedManifest;
  attribution: {
    sourceName: string;
    license: string;
    attributionText: string;
    sourceUrl: string;
    licenseUrl: string;
  };
  sourceAttributions: ChineseSourceAttribution[];
  appVsDataLicensingNote?: string;
}

export interface ChineseManifestValidationResult {
  valid: boolean;
  missingOrInvalidFields: string[];
  message: string;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export function validateChinesePackManifest(
  manifest: Partial<ChinesePackManifest> | null | undefined
): ChineseManifestValidationResult {
  const missing: string[] = [];
  if (!manifest) {
    return {
      valid: false,
      missingOrInvalidFields: ['manifest'],
      message: 'INVALID_MANIFEST: Chinese pack manifest object is missing.',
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
      message: `INVALID_MANIFEST: Chinese pack manifest cannot be installed (invalid fields: ${missing.join(', ')}).`,
    };
  }

  return {
    valid: true,
    missingOrInvalidFields: [],
    message: 'Chinese pack manifest validated.',
  };
}

export const CHINESE_PACK_MANIFEST: ChinesePackManifest = {
  packId: 'zh-lexica-schema-v4',
  targetLanguage: 'zh',
  format: 'sqlite-gzip',
  packLayer: 'core',
  schemaVersion: 4,
  packVersion: '0.9.0-zh-core',
  datasetVersion: '2026.12-chinese-schema-v4-v0.9.0',
  releaseTag: 'prototype-zh-core-v0.9.0',
  downloadUrl:
    'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-zh-core-v0.9.0/lexica_chinese_core.db.gz',
  compressedSizeBytes: 32384882,
  compressedSha256: 'f20cd65a17863ee149d34391120b34e0ebe15765374f6beb2d4435aeb4967fce',
  uncompressedSizeBytes: 85393408,
  uncompressedSha256: '877e6dcc40bf1c23ba560f3819623be80aafbf76b9d7480ab21d15dd61d6e662',
  acceptedEntries: 125680,
  distinctHeadwords: 121902,
  distinctTraditional: 123100,
  distinctNormalizedLemmas: 86968,
  totalSenses: 198402,
  corePrimarySenses: 125680,
  totalWordForms: 332361,
  charactersCount: 9574,
  characterEntriesCount: 13492,
  wordEntriesCount: 101401,
  expressionEntriesCount: 10787,
  measureWordEntriesCount: 1243,
  entriesWithExamples: 14758,
  entriesWithIpa: 81230,
  entriesWithEtymology: 14243,
  kaikkiEnrichedCount: 80870,
  englishGlossOnlyCount: 125680,
  machineTranslatedCount: 0,
  conflictCount: 5000,
  cedictDate: '2026-12-29T05:38:59Z',
  extendedCompanion: {
    packId: 'zh-lexica-schema-v4-extended',
    packLayer: 'extended',
    schemaVersion: 4,
    packVersion: '0.9.0-zh-extended',
    optional: true,
    autoDownload: false,
    compressedSizeBytes: 24703339,
    compressedSha256: '9e7aabb56fbf1f252826b6e0224b7843196f4fcae383045a247f605397bf4c59',
    uncompressedSizeBytes: 153591808,
    uncompressedSha256: 'a6da8d318e4a1c77b6f3d873776655f0e7e2b35bfc06dcb3eaf4e67e2b0f8657',
    downloadUrl:
      'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-zh-core-v0.9.0/lexica_chinese_extended.db.gz',
  },
  attribution: {
    sourceName: 'CC-CEDICT, Kaikki EN Wiktionary Chinese & Make Me a Hanzi',
    license: 'CC BY-SA 4.0 & GFDL; LGPL-3.0-or-later',
    attributionText:
      'Genuine open-licensed Chinese (Mandarin) lexicography compiled from CC-CEDICT (MDBG / Paul Andrew Denisowski, CC BY-SA 4.0), English Wiktionary Chinese via Kaikki.org (CC BY-SA 4.0 & GFDL), and Make Me a Hanzi character decomposition & radical metadata (Unihan + CJKlib, LGPL-3.0-or-later).',
    sourceUrl: 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  sourceAttributions: [
    {
      id: 1,
      code: 'cc-cedict',
      sourceName: 'CC-CEDICT (MDBG Chinese-English Dictionary)',
      license: 'CC BY-SA 4.0',
      shareAlikeRequired: true,
      role: 'Traditional & Simplified headwords, Pinyin, measure words (CL:), character variants, idioms & English senses',
      attributionText:
        'Copyright MDBG & CC-CEDICT Contributors; based on CEDICT Copyright (C) 1997, 1998 Paul Andrew Denisowski.',
      sourceUrl: 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict',
      datasetVersion: '1.0 (2026-12-29)',
      entriesIncludedCount: 125680,
    },
    {
      id: 2,
      code: 'kaikki-en-wikt-zh',
      sourceName: 'English Wiktionary Chinese via Kaikki.org',
      license: 'CC BY-SA 4.0 & GFDL',
      shareAlikeRequired: true,
      role: 'POS tags, Mandarin IPA, Bopomofo/Zhuyin, etymologies, bilingual usage examples, synonyms, antonyms & compounds',
      attributionText:
        'Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract).',
      sourceUrl: 'https://kaikki.org/dictionary/Chinese/',
      datasetVersion: '2026-12-29',
      entriesIncludedCount: 80870,
    },
    {
      id: 3,
      code: 'makemeahanzi',
      sourceName: 'Make Me a Hanzi (Unihan + CJKlib Character Data)',
      license: 'LGPL-3.0-or-later',
      shareAlikeRequired: false,
      role: 'Character radicals, IDS decomposition & structural etymology hints (segregated in characters table)',
      attributionText:
        'Derived from Unicode Unihan & CJKlib via Make Me a Hanzi (Shaunak Kishore).',
      sourceUrl: 'https://github.com/skishore/makemeahanzi',
      datasetVersion: 'master (dictionary.txt)',
      entriesIncludedCount: 9574,
    },
  ],
  appVsDataLicensingNote:
    'Chinese dictionary data is compiled exclusively from open-licensed corpora (CC BY-SA 4.0, GFDL, LGPL-3.0-or-later) with zero fabricated or machine-translated definitions. The LEXICA application client remains proprietary.',
};

const CHINESE_SQLITE_FEATURE_KEY = 'lexica_feature_chinese_sqlite_v1';
let inMemoryFeatureEnabled = true;

export function isChineseSqliteIntegrationEnabled(): boolean {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = window.localStorage.getItem(CHINESE_SQLITE_FEATURE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage access failures
    }
  }
  return inMemoryFeatureEnabled;
}

export function setChineseSqliteIntegrationEnabled(enabled: boolean): void {
  inMemoryFeatureEnabled = enabled;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CHINESE_SQLITE_FEATURE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage write failures
    }
  }
}
