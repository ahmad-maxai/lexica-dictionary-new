import { StandardSearchResponse } from '../types/dictionary';
import {
  FULFULDE_PACK_MANIFEST,
  isFulfuldeSqliteIntegrationEnabled,
} from '../config/fulfuldeDictionaryConfig';
import { dictionaryDb } from './dictionaryDatabase';
import { type StandardSearchOptions } from './standardDictionarySearch';
import { fulfuldePackService } from './fulfuldePackService';
import { fulfuldeSqliteRepo, type FulfuldeSearchOptions } from './fulfuldeSqliteRepository';

export async function searchFulfuldeStandardUnified(
  query: string,
  options: StandardSearchOptions & FulfuldeSearchOptions = {}
): Promise<StandardSearchResponse> {
  const trimmedQuery = (query || '').trim();
  const limit = Math.max(1, Math.min(options.limit || 20, 100));
  const offset = Math.max(0, options.offset || 0);

  if (!isFulfuldeSqliteIntegrationEnabled()) {
    const legacy = dictionaryDb.searchStandard(query, 'ff', options);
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
  if (fulfuldePackService.isNativeAndroid()) {
    try {
      const status = await fulfuldePackService.ensureStatusLoaded();
      if (!status.installed && status.error) {
        nativeStatusError = status.error;
      }
    } catch (err) {
      nativeStatusError =
        err instanceof Error ? err.message : 'Failed to inspect Fulfulde offline pack status.';
    }
  }

  if (fulfuldeSqliteRepo.isPackActive()) {
    try {
      return await fulfuldeSqliteRepo.searchStandard(query, {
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
        language: 'ff',
        query: trimmedQuery,
        results: [],
        totalCount: 0,
        hasMore: false,
        offset,
        limit,
        engineSource: 'sqlite-ff',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to query offline Fulfulde SQLite dictionary.',
      };
    }
  }

  // On Android native without an active Fulfulde pack, NEVER fall back silently to starter corpus
  if (fulfuldePackService.isNativeAndroid()) {
    if (nativeStatusError) {
      return {
        status: 'error',
        language: 'ff',
        query: trimmedQuery,
        results: [],
        totalCount: 0,
        hasMore: false,
        offset,
        limit,
        engineSource: 'sqlite-ff',
        message: nativeStatusError,
      };
    }
    const compressedMb = (FULFULDE_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
    const extractedMb = (FULFULDE_PACK_MANIFEST.uncompressedSizeBytes / (1024 * 1024)).toFixed(2);
    return {
      status: 'language_not_installed',
      language: 'ff',
      query: trimmedQuery,
      results: [],
      totalCount: 0,
      hasMore: false,
      offset,
      limit,
      engineSource: 'sqlite-ff',
      message: `Fulfulde offline SQLite dictionary is not installed (${compressedMb} MB download · ${extractedMb} MB offline · ${FULFULDE_PACK_MANIFEST.acceptedEntries.toLocaleString()} entries). Install it from Language Library.`,
    };
  }

  // Development web preview fallback (outside Android native runtime)
  const previewRes = dictionaryDb.searchStandard(query, 'ff', options);
  return {
    ...previewRes,
    totalCount: previewRes.results.length,
    hasMore: false,
    offset: 0,
    limit: previewRes.results.length,
    engineSource: 'web-preview-fallback',
  };
}
