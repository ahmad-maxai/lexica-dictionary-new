import { StandardSearchResponse } from '../types/dictionary';
import { FULFULDE_PACK_MANIFEST, isFulfuldeSqliteIntegrationEnabled } from '../config/fulfuldeDictionaryConfig';
import { dictionaryDb } from './dictionaryDatabase';
import { type StandardSearchOptions } from './standardDictionarySearch';
import { fulfuldePackService } from './fulfuldePackService';
import { fulfuldeSqliteRepo, type FulfuldeSearchOptions } from './fulfuldeSqliteRepository';

export async function searchFulfuldeStandardUnified(
  query: string,
  options: StandardSearchOptions & FulfuldeSearchOptions = {}
): Promise<StandardSearchResponse> {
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

  if (fulfuldePackService.isNativeAndroid()) {
    await fulfuldePackService.ensureStatusLoaded();
  }

  if (fulfuldeSqliteRepo.isPackActive()) {
    return fulfuldeSqliteRepo.searchStandard(query, {
      partOfSpeech: options.partOfSpeech,
      letter: options.letter,
      limit: options.limit,
      offset: options.offset,
    });
  }

  if (fulfuldePackService.isNativeAndroid()) {
    const compressedKb = (FULFULDE_PACK_MANIFEST.core.compressedSizeBytes / 1024).toFixed(0);
    const extractedKb = (FULFULDE_PACK_MANIFEST.core.uncompressedSizeBytes / 1024).toFixed(0);
    return {
      status: 'language_not_installed',
      language: 'ff',
      query: (query || '').trim(),
      results: [],
      totalCount: 0,
      hasMore: false,
      offset: 0,
      limit: options.limit || 20,
      engineSource: 'sqlite-ff',
      message: `Fulfulde offline SQLite dictionary is not installed (${compressedKb} KB download · ${extractedKb} KB offline · ${FULFULDE_PACK_MANIFEST.statistics.acceptedEntries} entries). Install it from Language Library.`,
    };
  }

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
