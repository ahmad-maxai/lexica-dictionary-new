export interface FrenchSourceAttribution {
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

export interface FrenchExtendedManifest {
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

export interface FrenchPackManifest {
  packId: string;
  targetLanguage: 'fr';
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
  frenchMonolingualCount: number;
  bilingualExplanationCount: number;
  englishGlossOnlyCount: number;
  machineTranslatedCount: number;
  conflictCount: number;
  extendedCompanion: FrenchExtendedManifest;
  attribution: {
    sourceName: string;
    license: string;
    attributionText: string;
    sourceUrl: string;
    licenseUrl: string;
  };
  sourceAttributions: FrenchSourceAttribution[];
  appVsDataLicensingNote?: string;
}

export interface FrenchManifestValidationResult {
  valid: boolean;
  missingOrInvalidFields: string[];
  message: string;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export function validateFrenchPackManifest(
  manifest: Partial<FrenchPackManifest> | null | undefined
): FrenchManifestValidationResult {
  const missing: string[] = [];
  if (!manifest) {
    return {
      valid: false,
      missingOrInvalidFields: ['manifest'],
      message: 'INVALID_MANIFEST: French pack manifest object is missing.',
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
      message: `INVALID_MANIFEST: French pack manifest cannot be installed (invalid fields: ${missing.join(', ')}).`,
    };
  }

  return {
    valid: true,
    missingOrInvalidFields: [],
    message: 'French pack manifest validated.',
  };
}

export const FRENCH_PACK_MANIFEST: FrenchPackManifest = {
  packId: 'fr-lexica-schema-v4',
  targetLanguage: 'fr',
  format: 'sqlite-gzip',
  packLayer: 'core',
  schemaVersion: 4,
  packVersion: '0.7.0-fr-core',
  datasetVersion: '2026.12-french-schema-v4-v0.7.0',
  releaseTag: 'prototype-fr-core-v0.7.0',
  downloadUrl:
    'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-fr-core-v0.7.0/lexica_french_core.db.gz',
  compressedSizeBytes: 48344705,
  compressedSha256: '664946f85c079aef9227515abaabb106048a5cc76b3a2db95a1f103304611c96',
  uncompressedSizeBytes: 164405248,
  uncompressedSha256: '1d86ffe5ded4b0d780723fc11ad0e81aa3b1f04bd2ef1c38b55d09e91916eb51',
  acceptedEntries: 151421,
  distinctHeadwords: 135654,
  distinctNormalizedLemmas: 133548,
  totalSenses: 403747,
  corePrimarySenses: 151421,
  totalWordForms: 857203,
  frenchMonolingualCount: 19568,
  bilingualExplanationCount: 86185,
  englishGlossOnlyCount: 45668,
  machineTranslatedCount: 0,
  conflictCount: 25746,
  extendedCompanion: {
    packId: 'fr-lexica-schema-v4-extended',
    packLayer: 'extended',
    schemaVersion: 4,
    packVersion: '0.7.0-fr-extended',
    optional: true,
    autoDownload: false,
    compressedSizeBytes: 62777081,
    compressedSha256: '971228e8447218f7f82b61d6e4ad326cf529a7413b2f609b76f0b39699aed604',
    uncompressedSizeBytes: 403832832,
    uncompressedSha256: '99d76f0cd2ff56f4571d610a390a57bd25e410dda9bfb49cf15ad498e28792fd',
    downloadUrl:
      'https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-fr-core-v0.7.0/lexica_french_extended.db.gz',
  },
  attribution: {
    sourceName: 'French Wiktionary, Kaikki EN-Wiktionary French, Wikidata Q150, WOLF/OMW French & Tatoeba',
    license: 'CC BY-SA 4.0 & GFDL; CC0 1.0; CeCILL-C; WordNet 3.0; CC BY 2.0 FR',
    attributionText:
      'Genuine open-licensed French lexicography compiled from fr.wiktionary.org via Kaikki.org (CC BY-SA 4.0 & GFDL), en.wiktionary.org French via Kaikki.org (CC BY-SA 4.0 & GFDL), Wikidata Lexemes Q150 (CC0 1.0), Open Multilingual WordNet French — WOLF + Princeton WordNet 3.0 (CeCILL-C; WordNet 3.0), and Tatoeba Project (CC BY 2.0 FR).',
    sourceUrl: 'https://fr.wiktionary.org/',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  sourceAttributions: [
    {
      id: 1,
      code: 'frwiktionary',
      sourceName: 'French Wiktionary (fr.wiktionary.org via Kaikki.org)',
      license: 'CC BY-SA 4.0 & GFDL',
      shareAlikeRequired: true,
      role: 'Primary French-native monolingual definitions, verb groups, conjugations, gender, IPA & etymology',
      attributionText:
        'Copyright Wikimedia Contributors (fr.wiktionary.org) & Tatu Ylonen (Kaikki.org / Wiktextract). Genuine French-native definitions, verb groups, conjugations, gender, IPA, etymology & literary examples.',
      sourceUrl: 'https://kaikki.org/frwiktionary/Fran%C3%A7ais/index.html',
      datasetVersion: '2026-11-02',
      entriesIncludedCount: 105250,
    },
    {
      id: 2,
      code: 'kaikki-en-wikt-fr',
      sourceName: 'English Wiktionary French via Kaikki.org',
      license: 'CC BY-SA 4.0 & GFDL',
      shareAlikeRequired: true,
      role: 'Bilingual English glosses, conjugation tables, Wikimedia/Lingua Libre audio & usage examples',
      attributionText:
        'Copyright Wikimedia Contributors & Tatu Ylonen (Kaikki.org / Wiktextract). Licensed under CC BY-SA 4.0 & GFDL. English glosses, conjugation tables, Wikimedia/Lingua Libre audio & bilingual examples.',
      sourceUrl: 'https://kaikki.org/dictionary/French/index.html',
      datasetVersion: '2026-10-30',
      entriesIncludedCount: 16397,
    },
    {
      id: 3,
      code: 'wikidata-q150',
      sourceName: 'Wikidata Lexemes (French Q150)',
      license: 'CC0 1.0',
      shareAlikeRequired: false,
      role: 'Structured public-domain French lexemes, grammatical gender (P5185) & inflected forms',
      attributionText:
        'Public domain structured French lexeme senses and P5185 grammatical gender from Wikidata contributors (CC0 1.0).',
      sourceUrl: 'https://www.wikidata.org/',
      datasetVersion: '2026-12-05',
      entriesIncludedCount: 978,
    },
    {
      id: 4,
      code: 'omw-fra',
      sourceName: 'Open Multilingual WordNet French — WOLF (with Princeton WN 3.0 Glosses)',
      license: 'CeCILL-C; WordNet 3.0',
      shareAlikeRequired: false,
      role: 'Synset-aligned French lexical entries and Princeton WordNet 3.0 English glosses',
      attributionText:
        'WOLF (Wordnet Libre du Francais, Sagot & Fiser, INRIA, CeCILL-C) linked with Princeton WordNet 3.0 English synsets & glosses.',
      sourceUrl: 'https://github.com/omwn/omw-data/tree/main/wns/fra',
      datasetVersion: '2014-wolf-1.0b4 / PWN-3.0',
      entriesIncludedCount: 28796,
    },
    {
      id: 5,
      code: 'tatoeba-fra',
      sourceName: 'Tatoeba French-English Sentence Corpus',
      license: 'CC BY 2.0 FR',
      shareAlikeRequired: false,
      role: 'Natural bilingual French-English usage sentences paired with senses in Extended companion',
      attributionText:
        'French usage sentences and human English translations contributed by Tatoeba Project contributors (CC BY 2.0 FR).',
      sourceUrl: 'https://tatoeba.org/',
      datasetVersion: '2026-12-05',
      entriesIncludedCount: 0,
    },
  ],
  appVsDataLicensingNote:
    'French dictionary data is compiled from open-licensed corpora (CC BY-SA 4.0, CC0 1.0, CeCILL-C, WordNet 3.0, CC BY 2.0 FR). The LEXICA application interface and client software are proprietary.',
};

const FRENCH_SQLITE_FEATURE_KEY = 'lexica_feature_french_sqlite_v1';
let inMemoryFeatureEnabled = true;

export function isFrenchSqliteIntegrationEnabled(): boolean {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = window.localStorage.getItem(FRENCH_SQLITE_FEATURE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage access failures
    }
  }
  return inMemoryFeatureEnabled;
}

export function setFrenchSqliteIntegrationEnabled(enabled: boolean): void {
  inMemoryFeatureEnabled = enabled;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(FRENCH_SQLITE_FEATURE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage write failures
    }
  }
}
