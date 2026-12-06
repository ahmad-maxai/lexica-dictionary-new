import { StandardSearchResponse } from '../types/dictionary';
import {
  ARABIC_PACK_MANIFEST,
  isArabicSqliteIntegrationEnabled,
} from '../config/arabicDictionaryConfig';
import { dictionaryDb } from './dictionaryDatabase';
import { type StandardSearchOptions } from './standardDictionarySearch';
import { arabicPackService } from './arabicPackService';
import { arabicSqliteRepo, type ArabicSearchOptions } from './arabicSqliteRepository';

export async function searchArabicStandardUnified(
  query: string,
  options: StandardSearchOptions & ArabicSearchOptions = {}
): Promise<StandardSearchResponse> {
  if (!isArabicSqliteIntegrationEnabled()) {
    const legacy = dictionaryDb.searchStandard(query, 'ar', options);
    return {
      ...legacy,
      totalCount: legacy.results.length,
      hasMore: false,
      offset: 0,
      limit: legacy.results.length,
      engineSource: 'starter-corpus',
    };
  }

  // Ensure Android pack status is loaded before checking active pack
  if (arabicPackService.isNativeAndroid()) {
    await arabicPackService.ensureStatusLoaded();
  }

  // Use native Android SQLite pack (or injected test SQLite executor) when active
  if (arabicSqliteRepo.isPackActive()) {
    return arabicSqliteRepo.searchStandard(query, {
      strictDiacritics: options.strictDiacritics,
      definitionType: options.definitionType,
      partOfSpeech: options.partOfSpeech,
      letter: options.letter,
      limit: options.limit,
      offset: options.offset,
    });
  }

  // On Android native without installed pack, NEVER fall back to starter 69-entry corpus
  if (arabicPackService.isNativeAndroid()) {
    const compressedMb = (ARABIC_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1);
    const extractedMb = (ARABIC_PACK_MANIFEST.uncompressedSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      status: 'language_not_installed',
      language: 'ar',
      query: (query || '').trim(),
      results: [],
      totalCount: 0,
      hasMore: false,
      offset: 0,
      limit: options.limit || 20,
      engineSource: 'sqlite-ar',
      message: `Arabic offline SQLite dictionary is not installed (${compressedMb} MB download · ${extractedMb} MB offline · ${ARABIC_PACK_MANIFEST.acceptedEntries.toLocaleString()} entries). Install it from Language Library.`,
    };
  }

  // Development web preview fallback (outside Android native runtime)
  const previewRes = dictionaryDb.searchStandard(query, 'ar', options);
  return {
    ...previewRes,
    totalCount: previewRes.results.length,
    hasMore: false,
    offset: 0,
    limit: previewRes.results.length,
    engineSource: 'web-preview-fallback',
  };
}
