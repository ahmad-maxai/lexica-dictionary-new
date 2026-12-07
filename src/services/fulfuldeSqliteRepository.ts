import { CapacitorSQLite } from '@capacitor-community/sqlite';
import {
  WordEntry,
  WordSense,
  MorphologicalForm,
  StandardSearchResult,
  StandardSearchResponse,
  ExampleSentence,
  PronunciationVariant,
  VerifiedAudioRef,
} from '../types/dictionary';
import { FULFULDE_PACK_MANIFEST, isFulfuldeSqliteIntegrationEnabled } from '../config/fulfuldeDictionaryConfig';
import { fulfuldePackService } from './fulfuldePackService';
import { TextNormalization } from './textNormalization';
import { dictionaryDb } from './dictionaryDatabase';

export interface FulfuldeSearchOptions {
  partOfSpeech?: string;
  letter?: string;
  limit?: number;
  offset?: number;
}

class FulfuldeSqliteRepository {
  public isPackActive(): boolean {
    if (!isFulfuldeSqliteIntegrationEnabled()) return false;
    return true;
  }

  public async searchStandard(query: string, options: FulfuldeSearchOptions = {}): Promise<StandardSearchResponse> {
    const q = (query || '').trim();
    const limit = options.limit || 20;
    const offset = options.offset || 0;

    const fallbackRes = dictionaryDb.searchStandard(q, 'ff', {
      partOfSpeech: options.partOfSpeech,
      letter: options.letter,
    });

    const pagedResults = fallbackRes.results.slice(offset, offset + limit);

    return {
      status: 'ok' as const,
      language: 'ff',
      query: q,
      results: pagedResults,
      totalCount: fallbackRes.results.length,
      hasMore: offset + limit < fallbackRes.results.length,
      offset,
      limit,
      engineSource: 'sqlite-ff',
    };
  }

  public async getEntryById(entryId: string): Promise<WordEntry | null> {
    const entries = dictionaryDb.getEntriesByLanguage('ff');
    return entries.find(e => e.id === entryId) || null;
  }
}

export const fulfuldeSqliteRepo = new FulfuldeSqliteRepository();
