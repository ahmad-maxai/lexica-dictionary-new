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
  const trimmedQuery = (query || '').trim();
  const limit = Math.max(1, Math.min(options.limit || 20, 100));
  const offset = Math.max(0, options.offset || 0);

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

  let nativeStatusError: string | null = null;
  if (frenchPackService.isNativeAndroid()) {
    try {
      const status = await frenchPackService.ensureStatusLoaded();
      if (!status.installed && status.error) {
        nativeStatusError = status.error;
      }
    } catch (err) {
      nativeStatusError =
        err instanceof Error ? err.message : 'Failed to inspect French offline pack status.';
    }
  }

  if (frenchSqliteRepo.isPackActive()) {
    try {
      return await frenchSqliteRepo.searchStandard(query, {
        strictDiacritics: options.strictDiacritics,
        definitionType: options.definitionType,
        partOfSpeech: options.partOfSpeech,
        letter: options.letter,
        limit: options.limit,
        offset: options.offset,
      });
    } catch (err) {
      return {
        status: 'error',
        language: 'fr',
        query: trimmedQuery,
        results: [],
        totalCount: 0,
        hasMore: false,
        offset,
        limit,
        engineSource: 'sqlite-fr',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to query offline French SQLite dictionary.',
      };
    }
  }

  // On Android native without an active French pack, NEVER fall back silently to starter corpus
  if (frenchPackService.isNativeAndroid()) {
    if (nativeStatusError) {
      return {
        status: 'error',
        language: 'fr',
        query: trimmedQuery,
        results: [],
        totalCount: 0,
        hasMore: false,
        offset,
        limit,
        engineSource: 'sqlite-fr',
        message: nativeStatusError,
      };
    }
    const compressedMb = (FRENCH_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1);
    const extractedMb = (FRENCH_PACK_MANIFEST.uncompressedSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      status: 'language_not_installed',
      language: 'fr',
      query: trimmedQuery,
      results: [],
      totalCount: 0,
      hasMore: false,
      offset,
      limit,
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
