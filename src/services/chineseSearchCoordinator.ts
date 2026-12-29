import { StandardSearchResponse } from '../types/dictionary';
import {
  CHINESE_PACK_MANIFEST,
  isChineseSqliteIntegrationEnabled,
} from '../config/chineseDictionaryConfig';
import { dictionaryDb } from './dictionaryDatabase';
import { type StandardSearchOptions } from './standardDictionarySearch';
import { chinesePackService } from './chinesePackService';
import { chineseSqliteRepo, type ChineseSearchOptions } from './chineseSqliteRepository';

export async function searchChineseStandardUnified(
  query: string,
  options: StandardSearchOptions & ChineseSearchOptions = {}
): Promise<StandardSearchResponse> {
  const trimmedQuery = (query || '').trim();
  const limit = Math.max(1, Math.min(options.limit || 20, 100));
  const offset = Math.max(0, options.offset || 0);

  if (!isChineseSqliteIntegrationEnabled()) {
    const legacy = dictionaryDb.searchStandard(query, 'zh', options);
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
  if (chinesePackService.isNativeAndroid()) {
    try {
      const status = await chinesePackService.ensureStatusLoaded();
      if (!status.installed && status.error) {
        nativeStatusError = status.error;
      }
    } catch (err) {
      nativeStatusError =
        err instanceof Error ? err.message : 'Failed to inspect Chinese offline pack status.';
    }
  }

  if (chineseSqliteRepo.isPackActive()) {
    try {
      return await chineseSqliteRepo.searchStandard(query, {
        strictDiacritics: options.strictDiacritics,
        entryKind: options.entryKind,
        partOfSpeech: options.partOfSpeech,
        letter: options.letter,
        limit: options.limit,
        offset: options.offset,
      });
    } catch (err) {
      return {
        status: 'error',
        language: 'zh',
        query: trimmedQuery,
        results: [],
        totalCount: 0,
        hasMore: false,
        offset,
        limit,
        engineSource: 'sqlite-zh',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to query offline Chinese SQLite dictionary.',
      };
    }
  }

  // On Android native without an active Chinese pack, NEVER fall back silently to starter corpus
  if (chinesePackService.isNativeAndroid()) {
    if (nativeStatusError) {
      return {
        status: 'error',
        language: 'zh',
        query: trimmedQuery,
        results: [],
        totalCount: 0,
        hasMore: false,
        offset,
        limit,
        engineSource: 'sqlite-zh',
        message: nativeStatusError,
      };
    }
    const compressedMb = (CHINESE_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1);
    const extractedMb = (CHINESE_PACK_MANIFEST.uncompressedSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      status: 'language_not_installed',
      language: 'zh',
      query: trimmedQuery,
      results: [],
      totalCount: 0,
      hasMore: false,
      offset,
      limit,
      engineSource: 'sqlite-zh',
      message: `Chinese offline SQLite dictionary is not installed (${compressedMb} MB download · ${extractedMb} MB offline · ${CHINESE_PACK_MANIFEST.acceptedEntries.toLocaleString()} entries). Install it from Language Library.`,
    };
  }

  // Development web preview fallback (outside Android native runtime)
  const previewRes = dictionaryDb.searchStandard(query, 'zh', options);
  return {
    ...previewRes,
    totalCount: previewRes.results.length,
    hasMore: false,
    offset: 0,
    limit: previewRes.results.length,
    engineSource: 'web-preview-fallback',
  };
}
