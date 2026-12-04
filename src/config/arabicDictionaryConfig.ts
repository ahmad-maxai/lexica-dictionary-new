export interface ArabicSourceAttribution {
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

export interface ArabicExtendedManifest {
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

export interface ArabicPackManifest {
  packId: string;
  targetLanguage: 'ar';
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
  distinctRoots: number;
  arabicMonolingualCount: number;
  bilingualExplanationCount: number;
  englishGlossOnlyCount: number;
  machineTranslatedCount: number;
  conflictCount: number;
  extendedCompanion: ArabicExtendedManifest;
  attribution: {
    sourceName: string;
    license: string;
    attributionText: string;
    sourceUrl: string;
    licenseUrl: string;
  };
  sourceAttributions: ArabicSourceAttribution[];
  appVsDataLicensingNote?: string;
}

export interface ManifestValidationResult {
  valid: boolean;
  missingOrInvalidFields: string[];
  message: string;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export function validateArabicPackManifest(
  manifest: Partial<ArabicPackManifest> | null | undefined
): ManifestValidationResult {
  const missing: string[] = [];
  if (!manifest) {
    return {
      valid: false,
      missingOrInvalidFields: ['manifest'],
      message: 'INVALID_MANIFEST: Pack manifest object is missing.',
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
      message: `INVALID_MANIFEST: Arabic pack manifest cannot be installed (invalid fields: ${missing.join(', ')}).`,
    };
  }

  return {
    valid: true,
    missingOrInvalidFields: [],
    message: 'Arabic pack manifest validated.',
  };
}

export const ARABIC_PACK_MANIFEST: ArabicPackManifest = {
  "packId": "ar-lexica-schema-v4",
  "targetLanguage": "ar",
  "format": "sqlite-gzip",
  "packLayer": "core",
  "schemaVersion": 4,
  "packVersion": "0.6.0-ar-core",
  "datasetVersion": "2026.11-arabic-schema-v4-v0.6.0",
  "releaseTag": "prototype-ar-core-v0.6.0",
  "compressedSizeBytes": 30700603,
  "compressedSha256": "e8784f24ef0aea0b64806896bd5956d306a088125b57d25fcaa09b3d4b9eaed6",
  "uncompressedSizeBytes": 106500096,
  "uncompressedSha256": "b2cc2f1d9a715840fc82f73afae6ad4be495cb78912748952ed903fcbba6f9d0",
  "acceptedEntries": 60060,
  "distinctHeadwords": 55954,
  "totalSenses": 127456,
  "totalWordForms": 725247,
  "arabicMonolingualCount": 15384,
  "bilingualExplanationCount": 3555,
  "englishGlossOnlyCount": 41121,
  "machineTranslatedCount": 0,
  "conflictCount": 4221,
  "extendedCompanion": {
    "packId": "ar-lexica-schema-v4-extended",
    "packLayer": "extended",
    "schemaVersion": 4,
    "packVersion": "0.6.0-ar-extended",
    "optional": true,
    "autoDownload": false,
    "compressedSizeBytes": 10418819,
    "compressedSha256": "6e6d403e5926966fe825d8af01f9b593e847b3d9a4afc5e4d1b8c4ee80d43a46",
    "uncompressedSizeBytes": 44883968,
    "uncompressedSha256": "843a57b51e5ce9969e35ecdd39a0900d6c24eb7af228be21d9298aa73fc7397a",
    "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ar-core-v0.6.0/lexica_arabic_extended.db.gz"
  },
  "attribution": {
    "sourceName": "Arabic Wiktionary, Kaikki EN-Wiktionary Arabic, Wikidata Q13955, OMW Arabic v2 & Tatoeba",
    "license": "CC BY-SA 4.0 & GFDL; CC BY-SA 3.0; CC BY 2.0 FR; CC0 1.0; WordNet 3.0",
    "attributionText": "Genuine open-licensed Arabic lexicography compiled from ar.wiktionary.org (CC BY-SA 4.0 & GFDL), Kaikki.org EN-Wiktionary Arabic (CC BY-SA 4.0 & GFDL), Wikidata Lexemes Q13955 (CC0 1.0), Open Multilingual WordNet Arabic v2 + Princeton WordNet 3.0 (CC BY-SA 3.0; WordNet 3.0), and Tatoeba Project (CC BY 2.0 FR).",
    "sourceUrl": "https://ar.wiktionary.org/",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/"
  },
  "sourceAttributions": [
    {
      "id": 1,
      "code": "arwiktionary",
      "sourceName": "Arabic Wiktionary (ar.wiktionary.org)",
      "license": "CC BY-SA 4.0 & GFDL",
      "attributionText": "Copyright Wikimedia Contributors (ar.wiktionary.org). Genuine native Arabic monolingual definitions, roots, and examples.",
      "sourceUrl": "https://dumps.wikimedia.org/arwiktionary/latest/",
      "datasetVersion": "2026-11-01",
      "entriesIncludedCount": 9187
    },
    {
      "id": 2,
      "code": "kaikki-en-wikt-ar",
      "sourceName": "English Wiktionary Arabic via Kaikki.org",
      "license": "CC BY-SA 4.0 & GFDL",
      "attributionText": "Copyright Wikimedia Contributors & Tatu Ylönen (Kaikki.org / Wiktextract). Licensed under CC BY-SA 4.0 & GFDL.",
      "sourceUrl": "https://kaikki.org/dictionary/Arabic/index.html",
      "datasetVersion": "2026-10-30",
      "entriesIncludedCount": 24116
    },
    {
      "id": 3,
      "code": "wikidata-q13955",
      "sourceName": "Wikidata Lexemes (Arabic Q13955)",
      "license": "CC0 1.0",
      "attributionText": "Public domain structured Arabic lexeme, sense, and P5920 root data from Wikidata contributors (CC0 1.0).",
      "sourceUrl": "https://www.wikidata.org/",
      "datasetVersion": "2026-11-25",
      "entriesIncludedCount": 10104
    },
    {
      "id": 4,
      "code": "omw-arb",
      "sourceName": "Open Multilingual WordNet Arabic v2 (with Princeton WN 3.0 Glosses)",
      "license": "CC BY-SA 3.0; WordNet 3.0",
      "attributionText": "Arabic WordNet v2 (Abouenour, Bouzoubaa, Rosso 2015; Alkhalifa, Elkateb 2007, CC BY-SA 3.0) linked with Princeton WordNet 3.0 glosses.",
      "sourceUrl": "https://github.com/omwn/omw-data/tree/main/wns/arb",
      "datasetVersion": "2015-v2 / PWN-3.0",
      "entriesIncludedCount": 16653
    },
    {
      "id": 5,
      "code": "tatoeba-ara",
      "sourceName": "Tatoeba Arabic Sentence Corpus",
      "license": "CC BY 2.0 FR",
      "attributionText": "Arabic usage sentences and English translations contributed by Tatoeba Project contributors (CC BY 2.0 FR).",
      "sourceUrl": "https://tatoeba.org/",
      "datasetVersion": "2026-11-21",
      "entriesIncludedCount": 0
    }
  ],
  "corePrimarySenses": 60060,
  "distinctNormalizedLemmas": 36464,
  "distinctRoots": 7303,
  "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ar-core-v0.6.0/lexica_arabic_core.db.gz",
  "appVsDataLicensingNote": "Arabic dictionary data is compiled from open-licensed open-source corpora (CC BY-SA 4.0, CC0 1.0, WordNet 3.0). The LEXICA application interface and client software are proprietary."
};

const ARABIC_SQLITE_FEATURE_KEY = 'lexica_feature_arabic_sqlite_v1';
let inMemoryFeatureEnabled = true;

export function isArabicSqliteIntegrationEnabled(): boolean {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = window.localStorage.getItem(ARABIC_SQLITE_FEATURE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage access failures
    }
  }
  return inMemoryFeatureEnabled;
}

export function setArabicSqliteIntegrationEnabled(enabled: boolean): void {
  inMemoryFeatureEnabled = enabled;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(ARABIC_SQLITE_FEATURE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage write failures
    }
  }
}
