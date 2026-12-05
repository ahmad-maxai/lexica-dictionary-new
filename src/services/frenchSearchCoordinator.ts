import { StandardSearchResponse } from '../types/dictionary';
import {
  FRENCH_PACK_MANIFEST,
  isFrenchSqliteIntegrationEnabled,
} from '../config/frenchDictionaryConfig';
import { dictionaryDb } from './dictionaryDatabase';
import { type StandardSearchOptions } from './standardDictionarySearch';
import { frenchPackService } from './frenchPackService';
import { frenchSqliteRepo, type FrenchSearchOptions } from './frenchSqliteRepository';

export async function searchFrenchStandardUnified(
  query: string,
  options: StandardSearchOptions & FrenchSearchOptions = {}
): Promise<StandardSearchResponse> {
  if (!isFrenchSqliteIntegrationEnabled()) {
    const legacy = dictionaryDb.searchStandard(query, 'fr', options);
    return {
      ...legacy,
      totalCount: legacy.results.length,
      hasMore: false,
      offset: 0,
      limit: legacy.results.length,
      engineSource: 'starter-corpus',
    };
  }

  if (frenchPackService.isNativeAndroid()) {
    await frenchPackService.ensureStatusLoaded();
  }

  if (frenchSqliteRepo.isPackActive()) {
    return frenchSqliteRepo.searchStandard(query, {
      strictDiacritics: options.strictDiacritics,
      definitionType: options.definitionType,
      partOfSpeech: options.partOfSpeech,
      letter: options.letter,
      limit: options.limit,
      offset: options.offset,
    });
  }

  // On Android native without installed French pack, NEVER fall back silently to starter corpus
  if (frenchPackService.isNativeAndroid()) {
    const compressedMb = (FRENCH_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1);
    const extractedMb = (FRENCH_PACK_MANIFEST.uncompressedSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      status: 'language_not_installed',
      language: 'fr',
      query: (query || '').trim(),
      results: [],
      totalCount: 0,
      hasMore: false,
      offset: 0,
      limit: options.limit || 20,
      engineSource: 'sqlite-fr',
      message: `French offline SQLite dictionary is not installed (${compressedMb} MB download · ${extractedMb} MB offline · ${FRENCH_PACK_MANIFEST.acceptedEntries.toLocaleString()} entries). Install it from Language Library.`,
    };
  }

  // Development web preview fallback (outside Android native runtime)
  const previewRes = dictionaryDb.searchStandard(query, 'fr', options);
  return {
    ...previewRes,
    totalCount: previewRes.results.length,
    hasMore: false,
    offset: 0,
    limit: previewRes.results.length,
    engineSource: 'web-preview-fallback',
  };
}
