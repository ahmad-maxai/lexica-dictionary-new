import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  DictionaryMode,
  LanguageCode,
  WordEntry,
  StandardSearchResponse,
  MultilingualSearchResponse,
} from '../types/dictionary';
import { LANGUAGES, LANGUAGE_LIST } from '../data/languages';
import { WORD_OF_THE_DAY, CURATED_COLLECTIONS } from '../data/dictionaryData';
import { dictionaryDb } from '../services/dictionaryDatabase';
import { ENGLISH_PACK_MANIFEST, isEnglishSqliteIntegrationEnabled } from '../config/englishDictionaryConfig';
import { englishPackService, type EnglishPackStatus } from '../services/englishPackService';
import { searchEnglishStandardUnified } from '../services/englishSearchCoordinator';
import { isHausaSqliteIntegrationEnabled } from '../config/hausaDictionaryConfig';
import { hausaPackService, type HausaPackStatus } from '../services/hausaPackService';
import { searchHausaStandardUnified } from '../services/hausaSearchCoordinator';
import { isYorubaSqliteIntegrationEnabled } from '../config/yorubaDictionaryConfig';
import { yorubaPackService, type YorubaPackStatus } from '../services/yorubaPackService';
import { searchYorubaStandardUnified } from '../services/yorubaSearchCoordinator';
import { isArabicSqliteIntegrationEnabled } from '../config/arabicDictionaryConfig';
import { arabicPackService, type ArabicPackStatus } from '../services/arabicPackService';
import { searchArabicStandardUnified } from '../services/arabicSearchCoordinator';
import { isFrenchSqliteIntegrationEnabled } from '../config/frenchDictionaryConfig';
import { frenchPackService, type FrenchPackStatus } from '../services/frenchPackService';
import { searchFrenchStandardUnified } from '../services/frenchSearchCoordinator';
import { isFulfuldeSqliteIntegrationEnabled } from '../config/fulfuldeDictionaryConfig';
import { fulfuldePackService, type FulfuldePackStatus } from '../services/fulfuldePackService';
import { searchFulfuldeStandardUnified } from '../services/fulfuldeSearchCoordinator';
import { isChineseSqliteIntegrationEnabled } from '../config/chineseDictionaryConfig';
import { chinesePackService, type ChinesePackStatus } from '../services/chinesePackService';
import { searchChineseStandardUnified } from '../services/chineseSearchCoordinator';
import { audioService } from '../services/audioService';
import { SearchInputField } from './SearchInputField';
import {
  getUiCopy,
  getContentCopy,
  formatText,
  getLangName,
  getLocalizedPos,
  getLocalizedEquivalence,
  getLocalizedCollection,
} from '../i18n';
import {
  Search,
  ArrowRightLeft,
  Volume2,
  Bookmark,
  Sparkles,
  ArrowRight,
  History,
  Compass,
  X,
  ChevronDown,
  BookOpen,
  Languages,
  AlertCircle,
} from 'lucide-react';

interface HomeScreenProps {
  interfaceLang: LanguageCode;
  dictionaryMode: DictionaryMode;
  onSetDictionaryMode: (mode: DictionaryMode) => void;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  onSetLanguages: (source: LanguageCode, target: LanguageCode) => void;
  onNavigateToDictionary: (initialQuery?: string) => void;
  onNavigateToLibrary: () => void;
  onSelectWord: (word: WordEntry) => void;
  savedWordIds: string[];
  onToggleSave: (wordId: string) => void;
  recentSearches: string[];
  onOpenSettings: () => void;
  onRecordSearch?: (term: string) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  interfaceLang,
  dictionaryMode,
  onSetDictionaryMode,
  sourceLang,
  targetLang,
  onSetLanguages,
  onNavigateToDictionary,
  onNavigateToLibrary,
  onSelectWord,
  savedWordIds,
  onToggleSave,
  recentSearches,
  onRecordSearch,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isSwapping, setIsSwapping] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [englishPackStatus, setEnglishPackStatus] = useState<EnglishPackStatus>(() =>
    englishPackService.getCachedStatus()
  );
  const [asyncEnglishResponse, setAsyncEnglishResponse] = useState<StandardSearchResponse | null>(null);
  const [isEnglishSearching, setIsEnglishSearching] = useState(false);

  const [hausaPackStatus, setHausaPackStatus] = useState<HausaPackStatus>(() =>
    hausaPackService.getCachedStatus()
  );
  const [asyncHausaResponse, setAsyncHausaResponse] = useState<StandardSearchResponse | null>(null);
  const [isHausaSearching, setIsHausaSearching] = useState(false);

  const [yorubaPackStatus, setYorubaPackStatus] = useState<YorubaPackStatus>(() =>
    yorubaPackService.getCachedStatus()
  );
  const [asyncYorubaResponse, setAsyncYorubaResponse] = useState<StandardSearchResponse | null>(null);
  const [isYorubaSearching, setIsYorubaSearching] = useState(false);

  const [arabicPackStatus, setArabicPackStatus] = useState<ArabicPackStatus>(() =>
    arabicPackService.getCachedStatus()
  );
  const [asyncArabicResponse, setAsyncArabicResponse] = useState<StandardSearchResponse | null>(null);
  const [isArabicSearching, setIsArabicSearching] = useState(false);

  const [frenchPackStatus, setFrenchPackStatus] = useState<FrenchPackStatus>(() =>
    frenchPackService.getCachedStatus()
  );
  const [asyncFrenchResponse, setAsyncFrenchResponse] = useState<StandardSearchResponse | null>(null);
  const [isFrenchSearching, setIsFrenchSearching] = useState(false);
  const [frenchRetryTick, setFrenchRetryTick] = useState(0);
  const frenchRequestIdRef = useRef(0);

  const [fulfuldePackStatus, setFulfuldePackStatus] = useState<FulfuldePackStatus>(() =>
    fulfuldePackService.getCachedStatus()
  );
  const [asyncFulfuldeResponse, setAsyncFulfuldeResponse] = useState<StandardSearchResponse | null>(null);
  const [isFulfuldeSearching, setIsFulfuldeSearching] = useState(false);
  const [fulfuldeRetryTick, setFulfuldeRetryTick] = useState(0);
  const fulfuldeRequestIdRef = useRef(0);

  const [chinesePackStatus, setChinesePackStatus] = useState<ChinesePackStatus>(() =>
    chinesePackService.getCachedStatus()
  );
  const [asyncChineseResponse, setAsyncChineseResponse] = useState<StandardSearchResponse | null>(null);
  const [isChineseSearching, setIsChineseSearching] = useState(false);
  const [chineseRetryTick, setChineseRetryTick] = useState(0);
  const chineseRequestIdRef = useRef(0);

  useEffect(() => {
    const unsubEn = englishPackService.subscribeStatus((status) => {
      setEnglishPackStatus(status);
    });
    const unsubHa = hausaPackService.subscribeStatus((status) => {
      setHausaPackStatus(status);
    });
    const unsubYo = yorubaPackService.subscribeStatus((status) => {
      setYorubaPackStatus(status);
    });
    const unsubAr = arabicPackService.subscribeStatus((status) => {
      setArabicPackStatus(status);
    });
    const unsubFr = frenchPackService.subscribeStatus((status) => {
      setFrenchPackStatus(status);
    });
    const unsubFf = fulfuldePackService.subscribeStatus((status) => {
      setFulfuldePackStatus(status);
    });
    const unsubZh = chinesePackService.subscribeStatus((status) => {
      setChinesePackStatus(status);
    });
    return () => {
      unsubEn();
      unsubHa();
      unsubYo();
      unsubAr();
      unsubFr();
      unsubFf();
      unsubZh();
    };
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'en' ||
      !trimmed ||
      !isEnglishSqliteIntegrationEnabled()
    ) {
      setAsyncEnglishResponse(null);
      setIsEnglishSearching(false);
      return;
    }

    let cancelled = false;
    setIsEnglishSearching(true);
    searchEnglishStandardUnified(trimmed, { limit: 20, offset: 0 })
      .then((res) => {
        if (!cancelled) {
          setAsyncEnglishResponse(res);
          setIsEnglishSearching(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncEnglishResponse({
            status: 'error',
            language: 'en',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-en',
            message: err instanceof Error ? err.message : 'Unable to search offline English dictionary.',
          });
          setIsEnglishSearching(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dictionaryMode, sourceLang, searchQuery, englishPackStatus.installed]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'ha' ||
      !trimmed ||
      !isHausaSqliteIntegrationEnabled()
    ) {
      setAsyncHausaResponse(null);
      setIsHausaSearching(false);
      return;
    }

    let cancelled = false;
    setIsHausaSearching(true);
    searchHausaStandardUnified(trimmed, { limit: 20, offset: 0 })
      .then((res) => {
        if (!cancelled) {
          setAsyncHausaResponse(res);
          setIsHausaSearching(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncHausaResponse({
            status: 'error',
            language: 'ha',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-ha',
            message: err instanceof Error ? err.message : 'Unable to search offline Hausa dictionary.',
          });
          setIsHausaSearching(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dictionaryMode, sourceLang, searchQuery, hausaPackStatus.installed]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'yo' ||
      !trimmed ||
      !isYorubaSqliteIntegrationEnabled()
    ) {
      setAsyncYorubaResponse(null);
      setIsYorubaSearching(false);
      return;
    }

    let cancelled = false;
    setIsYorubaSearching(true);
    searchYorubaStandardUnified(trimmed, { limit: 20, offset: 0 })
      .then((res) => {
        if (!cancelled) {
          setAsyncYorubaResponse(res);
          setIsYorubaSearching(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncYorubaResponse({
            status: 'error',
            language: 'yo',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-yo',
            message: err instanceof Error ? err.message : 'Unable to search offline Yoruba dictionary.',
          });
          setIsYorubaSearching(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dictionaryMode, sourceLang, searchQuery, yorubaPackStatus.installed]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'ar' ||
      !trimmed ||
      !isArabicSqliteIntegrationEnabled()
    ) {
      setAsyncArabicResponse(null);
      setIsArabicSearching(false);
      return;
    }

    let cancelled = false;
    setIsArabicSearching(true);
    searchArabicStandardUnified(trimmed, { limit: 20, offset: 0 })
      .then((res) => {
        if (!cancelled) {
          setAsyncArabicResponse(res);
          setIsArabicSearching(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncArabicResponse({
            status: 'error',
            language: 'ar',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-ar',
            message: err instanceof Error ? err.message : 'Unable to search offline Arabic dictionary.',
          });
          setIsArabicSearching(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dictionaryMode, sourceLang, searchQuery, arabicPackStatus.installed, arabicPackStatus.extendedInstalled]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'fr' ||
      !trimmed ||
      !isFrenchSqliteIntegrationEnabled()
    ) {
      frenchRequestIdRef.current += 1;
      setAsyncFrenchResponse(null);
      setIsFrenchSearching(false);
      return;
    }

    let cancelled = false;
    const requestId = ++frenchRequestIdRef.current;
    setIsFrenchSearching(true);

    const runSearch = async () => {
      try {
        const res = await searchFrenchStandardUnified(trimmed, { limit: 20, offset: 0 });
        if (!cancelled && requestId === frenchRequestIdRef.current) {
          setAsyncFrenchResponse(res);
        }
      } catch (err) {
        if (!cancelled && requestId === frenchRequestIdRef.current) {
          setAsyncFrenchResponse({
            status: 'error',
            language: 'fr',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-fr',
            message: err instanceof Error ? err.message : 'Unable to search offline French dictionary.',
          });
        }
      } finally {
        if (!cancelled && requestId === frenchRequestIdRef.current) {
          setIsFrenchSearching(false);
        }
      }
    };

    const debounceTimer = setTimeout(() => {
      void runSearch();
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
    };
  }, [
    dictionaryMode,
    sourceLang,
    searchQuery,
    frenchPackStatus.installed,
    frenchPackStatus.extendedInstalled,
    frenchRetryTick,
  ]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'ff' ||
      !trimmed ||
      !isFulfuldeSqliteIntegrationEnabled()
    ) {
      fulfuldeRequestIdRef.current += 1;
      setAsyncFulfuldeResponse(null);
      setIsFulfuldeSearching(false);
      return;
    }

    let cancelled = false;
    const requestId = ++fulfuldeRequestIdRef.current;
    setIsFulfuldeSearching(true);

    const runSearch = async () => {
      try {
        const res = await searchFulfuldeStandardUnified(trimmed, { limit: 20, offset: 0 });
        if (!cancelled && requestId === fulfuldeRequestIdRef.current) {
          setAsyncFulfuldeResponse(res);
        }
      } catch (err) {
        if (!cancelled && requestId === fulfuldeRequestIdRef.current) {
          setAsyncFulfuldeResponse({
            status: 'error',
            language: 'ff',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-ff',
            message: err instanceof Error ? err.message : 'Unable to search offline Fulfulde dictionary.',
          });
        }
      } finally {
        if (!cancelled && requestId === fulfuldeRequestIdRef.current) {
          setIsFulfuldeSearching(false);
        }
      }
    };

    const debounceTimer = setTimeout(() => {
      void runSearch();
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
    };
  }, [
    dictionaryMode,
    sourceLang,
    searchQuery,
    fulfuldePackStatus.installed,
    fulfuldePackStatus.extendedInstalled,
    fulfuldeRetryTick,
  ]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      dictionaryMode !== 'standard' ||
      sourceLang !== 'zh' ||
      !trimmed ||
      !isChineseSqliteIntegrationEnabled()
    ) {
      chineseRequestIdRef.current += 1;
      setAsyncChineseResponse(null);
      setIsChineseSearching(false);
      return;
    }

    let cancelled = false;
    const requestId = ++chineseRequestIdRef.current;
    setIsChineseSearching(true);

    const runSearch = async () => {
      try {
        const res = await searchChineseStandardUnified(trimmed, { limit: 20, offset: 0 });
        if (!cancelled && requestId === chineseRequestIdRef.current) {
          setAsyncChineseResponse(res);
        }
      } catch (err) {
        if (!cancelled && requestId === chineseRequestIdRef.current) {
          setAsyncChineseResponse({
            status: 'error',
            language: 'zh',
            query: trimmed,
            results: [],
            engineSource: 'sqlite-zh',
            message: err instanceof Error ? err.message : 'Unable to search offline Chinese dictionary.',
          });
        }
      } finally {
        if (!cancelled && requestId === chineseRequestIdRef.current) {
          setIsChineseSearching(false);
        }
      }
    };

    const debounceTimer = setTimeout(() => {
      void runSearch();
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
    };
  }, [
    dictionaryMode,
    sourceLang,
    searchQuery,
    chinesePackStatus.installed,
    chinesePackStatus.extendedInstalled,
    chineseRetryTick,
  ]);

  const handleSelectSearchResult = (entry: WordEntry) => {
    if (searchQuery.trim() && onRecordSearch) {
      onRecordSearch(searchQuery.trim());
    }
    onSelectWord(entry);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim() && onRecordSearch) {
      onRecordSearch(searchQuery.trim());
    }
  };

  const copy = getUiCopy(interfaceLang);
  const content = getContentCopy(interfaceLang);

  const sourceMeta = LANGUAGES[sourceLang];
  const sourceName = getLangName(sourceLang, interfaceLang);
  const targetName = getLangName(targetLang, interfaceLang);

  const handleSwap = () => {
    setIsSwapping(true);
    setTimeout(() => {
      onSetLanguages(targetLang, sourceLang);
      setIsSwapping(false);
    }, 180);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
  };

  // Engine 1: Standard Monolingual Search
  const syncStandardResponse: StandardSearchResponse | null = useMemo(() => {
    if (dictionaryMode !== 'standard' || !searchQuery.trim()) return null;
    if (sourceLang === 'en' && isEnglishSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'ha' && isHausaSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'yo' && isYorubaSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'ar' && isArabicSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'fr' && isFrenchSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'ff' && isFulfuldeSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'zh' && isChineseSqliteIntegrationEnabled()) return null;
    return dictionaryDb.searchStandard(searchQuery.trim(), sourceLang);
  }, [dictionaryMode, searchQuery, sourceLang]);

  const standardResponse: StandardSearchResponse | null =
    dictionaryMode === 'standard' && sourceLang === 'en' && isEnglishSqliteIntegrationEnabled()
      ? asyncEnglishResponse
      : dictionaryMode === 'standard' && sourceLang === 'ha' && isHausaSqliteIntegrationEnabled()
      ? asyncHausaResponse
      : dictionaryMode === 'standard' && sourceLang === 'yo' && isYorubaSqliteIntegrationEnabled()
      ? asyncYorubaResponse
      : dictionaryMode === 'standard' && sourceLang === 'ar' && isArabicSqliteIntegrationEnabled()
      ? asyncArabicResponse
      : dictionaryMode === 'standard' && sourceLang === 'fr' && isFrenchSqliteIntegrationEnabled()
      ? asyncFrenchResponse
      : dictionaryMode === 'standard' && sourceLang === 'ff' && isFulfuldeSqliteIntegrationEnabled()
      ? asyncFulfuldeResponse
      : dictionaryMode === 'standard' && sourceLang === 'zh' && isChineseSqliteIntegrationEnabled()
      ? asyncChineseResponse
      : syncStandardResponse;

  // Engine 2: Multilingual Search
  const multilingualResponse: MultilingualSearchResponse | null = useMemo(() => {
    if (dictionaryMode !== 'multilingual' || !searchQuery.trim()) return null;
    return dictionaryDb.searchMultilingual(searchQuery.trim(), sourceLang, targetLang);
  }, [dictionaryMode, searchQuery, sourceLang, targetLang]);

  const activeResultCount =
    dictionaryMode === 'standard'
      ? standardResponse?.results.length || 0
      : multilingualResponse?.results.length || 0;

  // Cross-language detection when current search returns no results
  const crossLanguageMatch = useMemo(() => {
    if (!searchQuery.trim() || activeResultCount > 0) return null;
    const status = dictionaryMode === 'standard' ? standardResponse?.status : multilingualResponse?.status;
    if (status !== 'not_found') return null;

    const all = dictionaryDb.getAllEntries();
    const cleanQ = searchQuery.trim().toLowerCase();
    const otherEntry = all.find(
      (e) =>
        e.sourceLang !== sourceLang &&
        (e.headword.toLowerCase() === cleanQ || e.headword.toLowerCase().startsWith(cleanQ))
    );
    if (!otherEntry) return null;
    return {
      entry: otherEntry,
      lang: LANGUAGES[otherEntry.sourceLang],
    };
  }, [searchQuery, activeResultCount, dictionaryMode, standardResponse, multilingualResponse, sourceLang]);

  const languageShortcuts: Array<{ source: LanguageCode; target: LanguageCode }> = [
    { source: 'ha', target: 'en' },
    { source: 'yo', target: 'en' },
    { source: 'ar', target: 'en' },
    { source: 'ar', target: 'ha' },
    { source: 'fr', target: 'en' },
    { source: 'zh', target: 'en' },
    { source: 'ff', target: 'en' },
  ];

  const wotdEntry = useMemo(() => {
    return dictionaryDb.getEntryById(WORD_OF_THE_DAY?.id) || WORD_OF_THE_DAY;
  }, []);

  const isWordOfTheDaySaved = wotdEntry ? savedWordIds.includes(wotdEntry.id) : false;

  const currentStatus =
    dictionaryMode === 'standard' ? standardResponse?.status : multilingualResponse?.status;

  const getLocalizedStatusCopy = () => {
    if (!currentStatus || currentStatus === 'ok' || currentStatus === 'browse') {
      return { title: '', desc: '' };
    }
    switch (currentStatus) {
      case 'language_not_installed':
        return {
          title: copy.statuses.language_not_installed_title,
          desc: copy.statuses.language_not_installed_desc,
        };
      case 'invalid_pair':
        return {
          title: copy.statuses.invalid_pair_home_title,
          desc: copy.statuses.invalid_pair_desc,
        };
      case 'no_definition':
        return {
          title: copy.statuses.no_definition_title,
          desc: copy.statuses.no_definition_desc,
        };
      case 'no_translation':
        return {
          title: formatText(copy.statuses.no_translation_title, { target: targetName }),
          desc: formatText(copy.statuses.no_translation_desc, {
            source: sourceName,
            target: targetName,
          }),
        };
      case 'not_found':
        return {
          title: formatText(
            dictionaryMode === 'standard'
              ? copy.statuses.not_found_home_standard
              : copy.statuses.not_found_home_multilingual,
            { source: sourceName, target: targetName }
          ),
          desc: formatText(copy.statuses.not_found_desc, { query: searchQuery }),
        };
      case 'error':
      default:
        return {
          title: copy.statuses.error_title,
          desc: copy.statuses.error_desc,
        };
    }
  };

  const localizedStatus = getLocalizedStatusCopy();

  return (
    <div className="pb-24 sm:pb-16 text-slate-900 dark:text-slate-100 transition-colors max-w-4xl mx-auto px-4 sm:px-6 pt-3 space-y-4">
      {/* 1. ENGINE MODE SWITCHER (Standard Monolingual vs Multilingual) */}
      <div
        role="tablist"
        aria-label={copy.modes.standard}
        className="grid grid-cols-2 p-1 rounded-2xl bg-[#EFECE5] dark:bg-[#13201A] border border-slate-200/80 dark:border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={dictionaryMode === 'standard'}
          onClick={() => onSetDictionaryMode('standard')}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            dictionaryMode === 'standard'
              ? 'bg-[#1B382B] text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>{copy.modes.standard}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={dictionaryMode === 'multilingual'}
          onClick={() => onSetDictionaryMode('multilingual')}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            dictionaryMode === 'multilingual'
              ? 'bg-[#1B382B] text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Languages className="w-4 h-4 shrink-0" />
          <span>{copy.modes.multilingual}</span>
        </button>
      </div>

      {/* 2. PRIMARY PROMINENT SEARCH FIELD */}
      <div className="bg-white dark:bg-[#15231D] rounded-2xl p-2 sm:p-2.5 shadow-md shadow-black/5 border-2 border-[#204031]/20 dark:border-[#7E9E88]/30 focus-within:border-[#204031] dark:focus-within:border-[#7E9E88] transition-all">
        <form onSubmit={handleSearchSubmit} className="relative flex items-center">
          <div className="w-10 h-10 rounded-xl bg-[#EEF4F0] dark:bg-[#1E3328] text-[#204031] dark:text-[#7E9E88] flex items-center justify-center shrink-0 ms-1">
            <Search className="w-5 h-5" />
          </div>

          <SearchInputField
            ref={searchInputRef}
            value={searchQuery}
            onValueChange={setSearchQuery}
            placeholder={
              dictionaryMode === 'standard'
                ? formatText(copy.search.homeStandardPlaceholder, { lang: sourceName })
                : formatText(copy.search.homeMultilingualPlaceholder, {
                    src: sourceName,
                    tgt: targetName,
                  })
            }
            className="w-full h-12 sm:h-14 px-3.5 text-base sm:text-lg font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 bg-transparent focus:outline-none"
            direction={sourceMeta.direction}
          />

          {searchQuery && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 me-1 transition-colors cursor-pointer"
              title={copy.common.clearSearch}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </form>
      </div>

      {/* 3. LANGUAGE SELECTOR(S) */}
      {dictionaryMode === 'standard' ? (
        <div className="bg-[#FAF8F5] dark:bg-[#13201A] p-2.5 sm:p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
            {copy.search.dictionaryLanguage}
          </label>
          <div className="relative">
            <select
              value={sourceLang}
              onChange={(e) => onSetLanguages(e.target.value as LanguageCode, targetLang)}
              className="w-full h-10 ps-3 pe-8 rounded-xl bg-white dark:bg-[#172B22] border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#204031]"
            >
              {LANGUAGE_LIST.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {getLangName(lang.code, interfaceLang)} — {lang.nativeName} ({lang.code.toUpperCase()})
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-slate-400 absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      ) : (
        <>
          <div className="bg-[#FAF8F5] dark:bg-[#13201A] p-2.5 sm:p-3 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shadow-xs">
            {/* Source Language Picker */}
            <div className="flex-1 relative">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                {copy.search.sourceLanguage}
              </label>
              <div className="relative">
                <select
                  value={sourceLang}
                  onChange={(e) => onSetLanguages(e.target.value as LanguageCode, targetLang)}
                  className="w-full h-10 ps-3 pe-8 rounded-xl bg-white dark:bg-[#172B22] border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#204031]"
                >
                  {LANGUAGE_LIST.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {getLangName(lang.code, interfaceLang)} ({lang.code.toUpperCase()})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Swap Button */}
            <div className="shrink-0 pt-4">
              <button
                type="button"
                onClick={handleSwap}
                className={`w-10 h-10 rounded-xl bg-white dark:bg-[#1E3328] text-[#204031] dark:text-[#7E9E88] border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-[#EEF4F0] active:scale-95 transition-all cursor-pointer shadow-xs ${
                  isSwapping ? 'rotate-180 duration-200' : ''
                }`}
                title={copy.search.swapLanguages}
              >
                <ArrowRightLeft className="w-4 h-4" />
              </button>
            </div>

            {/* Target Language Picker */}
            <div className="flex-1 relative">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                {copy.search.targetLanguage}
              </label>
              <div className="relative">
                <select
                  value={targetLang}
                  onChange={(e) => onSetLanguages(sourceLang, e.target.value as LanguageCode)}
                  className="w-full h-10 ps-3 pe-8 rounded-xl bg-white dark:bg-[#172B22] border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#204031]"
                >
                  {LANGUAGE_LIST.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {getLangName(lang.code, interfaceLang)} ({lang.code.toUpperCase()})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Quick Language Pair Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 me-1">
              {copy.search.quickPairs}
            </span>
            {languageShortcuts.map((pair, idx) => {
              const isActive = sourceLang === pair.source && targetLang === pair.target;
              return (
                <button
                  key={idx}
                  onClick={() => onSetLanguages(pair.source, pair.target)}
                  className={`text-xs font-medium px-3 py-1.5 rounded-xl whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1B382B] text-white shadow-xs'
                      : 'bg-white dark:bg-[#15231D] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  {getLangName(pair.source, interfaceLang)} ⇄ {getLangName(pair.target, interfaceLang)}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* 4. LIVE SEARCH RESULTS */}
      {searchQuery.trim() !== '' && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between text-xs text-slate-500 px-1">
            <span>
              {dictionaryMode === 'standard'
                ? formatText(copy.search.dictionarySubtitle, { lang: sourceName })
                : `${sourceName} → ${targetName}`}{' '}
              · “<strong className="text-slate-800 dark:text-slate-200">{searchQuery}</strong>”
              {dictionaryMode === 'standard' && standardResponse?.engineSource === 'sqlite-en' && (
                <span className="ms-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
                  Wiktionary SQLite
                </span>
              )}
              {dictionaryMode === 'standard' &&
                (standardResponse?.engineSource === 'sqlite-ha' ||
                  standardResponse?.engineSource === 'sqlite-yo' ||
                  standardResponse?.engineSource === 'sqlite-ar' ||
                  standardResponse?.engineSource === 'sqlite-fr' ||
                  standardResponse?.engineSource === 'sqlite-ff' ||
                  standardResponse?.engineSource === 'sqlite-zh') && (
                <span className="ms-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
                  {standardResponse.engineSource === 'sqlite-yo'
                    ? 'Yoruba SQLite'
                    : standardResponse.engineSource === 'sqlite-ar'
                      ? 'Arabic SQLite'
                      : standardResponse.engineSource === 'sqlite-fr'
                        ? 'French SQLite'
                        : standardResponse.engineSource === 'sqlite-ff'
                          ? 'Fulfulde SQLite'
                          : standardResponse.engineSource === 'sqlite-zh'
                            ? 'Chinese SQLite'
                            : 'Hausa SQLite'}
                </span>
              )}
              {dictionaryMode === 'standard' && standardResponse?.engineSource === 'web-preview-fallback' && (
                <span className="ms-1.5 text-[10px] font-medium text-slate-400">
                  (Web preview)
                </span>
              )}
            </span>
            <span>
              {activeResultCount}{' '}
              {activeResultCount === 1 ? copy.search.matchSingular : copy.search.matchPlural}
            </span>
          </div>

          {/* STANDARD DICTIONARY RESULTS */}
          {dictionaryMode === 'standard' && standardResponse && standardResponse.results.length > 0 && (
            <div className="space-y-3">
              {standardResponse.results.map((item) => {
                const { entry, senses, morphologicalForms, matchedField, matchedTerm } = item;
                const isSaved = savedWordIds.includes(entry.id);
                const entryMeta = LANGUAGES[entry.sourceLang];

                return (
                  <div
                    key={entry.id}
                    onClick={() => handleSelectSearchResult(entry)}
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-800 hover:border-[#204031] dark:hover:border-[#7E9E88] shadow-xs hover:shadow-md transition-all cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
                            {entryMeta.code.toUpperCase()}
                          </span>
                          <span dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {entry.ipa}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-xs italic text-slate-600 dark:text-slate-400">
                            {getLocalizedPos(entry.partOfSpeech, interfaceLang)}
                          </span>
                          {matchedField === 'morphology' && (
                            <span className="text-[11px] text-[#C47248] dark:text-[#E28D70] font-medium">
                              {copy.search.formLabel} {matchedTerm}
                            </span>
                          )}
                          {matchedField === 'synonym' && (
                            <span className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium">
                              {copy.search.synonymMatchLabel} {matchedTerm}
                            </span>
                          )}
                          {matchedField === 'root' && (
                            <span className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium">
                              Root: <span className="font-arabic">{entry.rootWord || matchedTerm}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-baseline gap-2.5">
                          <h3
                            className={`text-xl font-bold text-slate-900 dark:text-slate-50 ${
                              entryMeta.direction === 'rtl' ? 'font-arabic text-right' : 'font-serif-editorial'
                            }`}
                            dir={entryMeta.direction}
                          >
                            {entry.headword}
                          </h3>
                          {entry.headwordScriptVariant && (
                            <span className="text-xs text-[#C47248] dark:text-[#E28D70] font-medium">
                              [{entry.headwordScriptVariant.text}]
                            </span>
                          )}
                          {entry.sourceLang === 'zh' && entry.pinyin && (
                            <span className="text-xs font-medium text-[#345E4C] dark:text-[#7E9E88]">
                              {entry.pinyin}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 space-y-1">
                          {senses.slice(0, 2).map((sense) => {
                            const hasSplitHaEn =
                              entry.sourceLang === 'ha' &&
                              entry.isMonolingualSqlite &&
                              Boolean(sense.definitionHa);
                            const hasSplitYoEn =
                              entry.sourceLang === 'yo' &&
                              entry.isMonolingualSqlite &&
                              Boolean(sense.definitionYo);
                            const hasSplitArEn =
                              entry.sourceLang === 'ar' &&
                              entry.isMonolingualSqlite &&
                              Boolean(sense.definitionAr);
                            const hasSplitFrEn =
                              entry.sourceLang === 'fr' &&
                              entry.isMonolingualSqlite &&
                              Boolean(sense.definitionFr);
                            const hasSplitFfEn =
                              entry.sourceLang === 'ff' &&
                              entry.isMonolingualSqlite &&
                              Boolean(sense.definitionFf);
                            const primarySplitText = hasSplitHaEn
                              ? sense.definitionHa
                              : hasSplitYoEn
                                ? sense.definitionYo
                                : hasSplitArEn
                                  ? sense.definitionAr
                                  : hasSplitFrEn
                                    ? sense.definitionFr
                                    : hasSplitFfEn
                                      ? sense.definitionFf
                                      : sense.definition;
                            return (
                              <div key={sense.id} className="space-y-0.5">
                                <p
                                  dir={hasSplitArEn ? 'rtl' : entry.sourceLang === 'ar' && entry.definitionType === 'english_gloss' ? 'ltr' : undefined}
                                  className={`text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed ${
                                    hasSplitArEn ? 'font-arabic text-right' : ''
                                  }`}
                                >
                                  {senses.length > 1 && (
                                    <span className="font-semibold text-[#345E4C] dark:text-[#7E9E88] me-1.5">
                                      {sense.senseNumber}.
                                    </span>
                                  )}
                                  {primarySplitText}
                                </p>
                                {(hasSplitHaEn || hasSplitYoEn || hasSplitArEn || hasSplitFrEn || hasSplitFfEn) && sense.definitionEn && (
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    <span className="font-semibold text-slate-600 dark:text-slate-300 me-1">EN:</span>
                                    {sense.definitionEn}
                                  </p>
                                )}
                                {entry.sourceLang === 'ff' && sense.definitionFr && sense.definitionFr !== sense.definition && (
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    <span className="font-semibold text-slate-600 dark:text-slate-300 me-1">FR:</span>
                                    {sense.definitionFr}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {(morphologicalForms.length > 0 || entry.synonyms.length > 0) && (
                          <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                            {morphologicalForms.length > 0 && (
                              <span>
                                {copy.search.formsPrefix}{' '}
                                <span className="text-slate-800 dark:text-slate-200 font-medium">
                                  {morphologicalForms
                                    .slice(0, 2)
                                    .map((m) => `${m.form} (${m.label})`)
                                    .join(', ')}
                                </span>
                              </span>
                            )}
                            {entry.synonyms.length > 0 && (
                              <span>
                                {copy.search.synonymsPrefix}{' '}
                                <span className="text-slate-800 dark:text-slate-200 font-medium">
                                  {entry.synonyms.slice(0, 3).join(', ')}
                                </span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            audioService.speak(entry.headword, entry.sourceLang, entry.tonePattern);
                          }}
                          className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          title={copy.common.listen}
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSave(entry.id);
                          }}
                          className={`p-2 rounded-xl transition-colors ${
                            isSaved
                              ? 'text-[#C47248] bg-[#FAF2ED] dark:bg-[#301F17]'
                              : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          title={isSaved ? copy.common.saved : copy.common.saveWord}
                        >
                          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* MULTILINGUAL DICTIONARY RESULTS */}
          {dictionaryMode === 'multilingual' && multilingualResponse && multilingualResponse.results.length > 0 && (
            <div className="space-y-3">
              {multilingualResponse.results.map((item) => {
                const { entry, senseMatches, isReverseLookup } = item;
                const isSaved = savedWordIds.includes(entry.id);
                const entrySourceMeta = LANGUAGES[entry.sourceLang];
                const primaryMatch = senseMatches[0];
                const rel = primaryMatch?.relationship;
                const relTargetMeta = rel ? LANGUAGES[rel.targetLang] : LANGUAGES[targetLang];

                return (
                  <div
                    key={entry.id}
                    onClick={() => handleSelectSearchResult(entry)}
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-800 hover:border-[#204031] dark:hover:border-[#7E9E88] shadow-xs hover:shadow-md transition-all cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
                            {entrySourceMeta.code.toUpperCase()}
                          </span>
                          <span dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {entry.ipa}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-xs italic text-slate-600 dark:text-slate-400">
                            {getLocalizedPos(entry.partOfSpeech, interfaceLang)}
                          </span>
                          {isReverseLookup && (
                            <span className="text-[11px] font-medium text-[#C47248] dark:text-[#E28D70]">
                              {copy.search.reverseMatch}
                            </span>
                          )}
                        </div>

                        <div className="flex items-baseline gap-2.5">
                          <h3
                            className={`text-xl font-bold text-slate-900 dark:text-slate-50 ${
                              entrySourceMeta.direction === 'rtl' ? 'font-arabic text-right' : 'font-serif-editorial'
                            }`}
                            dir={entrySourceMeta.direction}
                          >
                            {entry.headword}
                          </h3>

                          {entry.headwordScriptVariant && (
                            <span className="text-xs text-[#C47248] dark:text-[#E28D70] font-medium">
                              [{entry.headwordScriptVariant.text}]
                            </span>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                          {primaryMatch?.sourceSense.definition || entry.definition}
                        </p>
                      </div>

                      <div className="shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            audioService.speak(entry.headword, entry.sourceLang, entry.tonePattern);
                          }}
                          className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          title={copy.common.listen}
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSave(entry.id);
                          }}
                          className={`p-2 rounded-xl transition-colors ${
                            isSaved
                              ? 'text-[#C47248] bg-[#FAF2ED] dark:bg-[#301F17]'
                              : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          title={isSaved ? copy.common.saved : copy.common.saveWord}
                        >
                          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {/* Sense-level Translation Relationship Strip */}
                    {rel && (
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-slate-400">
                            {getLangName(relTargetMeta.code, interfaceLang)} (
                            {getLocalizedEquivalence(rel.equivalenceType, interfaceLang)}):
                          </span>
                          <span
                            className={`font-semibold text-slate-900 dark:text-slate-100 ${
                              relTargetMeta.direction === 'rtl' ? 'font-arabic text-sm' : ''
                            }`}
                            dir={relTargetMeta.direction}
                          >
                            {rel.targetHeadword}
                          </span>
                          {rel.transliteration && (
                            <span dir="ltr" className="font-mono text-slate-500">[{rel.transliteration}]</span>
                          )}
                          {senseMatches.length > 1 && (
                            <span className="text-[11px] text-slate-400">
                              {formatText(
                                senseMatches.length - 1 === 1
                                  ? copy.search.moreSenseSingular
                                  : copy.search.moreSensePlural,
                                { count: senseMatches.length - 1 }
                              )}
                            </span>
                          )}
                        </div>

                        <span className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium flex items-center gap-1 shrink-0">
                          <span>{copy.common.details}</span>
                          <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {(isEnglishSearching || isHausaSearching || isYorubaSearching || isArabicSearching || isFrenchSearching || isFulfuldeSearching || isChineseSearching) && activeResultCount === 0 && (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {isHausaSearching
                ? 'Searching Hausa dictionary...'
                : isYorubaSearching
                  ? 'Searching Yoruba dictionary...'
                  : isArabicSearching
                    ? 'Searching Arabic dictionary...'
                    : isFrenchSearching
                      ? 'Searching French dictionary...'
                      : isFulfuldeSearching
                        ? 'Searching Fulfulde dictionary...'
                        : isChineseSearching
                          ? 'Searching Chinese dictionary...'
                          : 'Searching English dictionary...'}
            </div>
          )}

          {/* EXPLICIT EMPTY / ERROR STATES */}
          {!isEnglishSearching && !isHausaSearching && !isYorubaSearching && !isArabicSearching && !isFrenchSearching && !isFulfuldeSearching && !isChineseSearching && activeResultCount === 0 && currentStatus && currentStatus !== 'ok' && currentStatus !== 'browse' && (
            <div className="py-8 px-4 text-center rounded-2xl bg-white dark:bg-[#15231D] border border-dashed border-slate-200 dark:border-slate-800 space-y-3">
              {currentStatus === 'language_not_installed' || currentStatus === 'error' ? (
                <AlertCircle className="w-7 h-7 text-[#C47248] mx-auto" />
              ) : (
                <Search className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
              )}

              <div>
                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {localizedStatus.title}
                </h4>

                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1 leading-relaxed">
                  {currentStatus === 'language_not_installed' &&
                  (sourceLang === 'en' || sourceLang === 'ha' || sourceLang === 'yo' || sourceLang === 'ar' || sourceLang === 'fr' || sourceLang === 'ff' || sourceLang === 'zh') &&
                  standardResponse?.message
                    ? standardResponse.message
                    : currentStatus === 'error' && standardResponse?.message
                      ? standardResponse.message
                      : localizedStatus.desc}
                </p>
              </div>

              {currentStatus === 'language_not_installed' && (
                <button
                  type="button"
                  onClick={onNavigateToLibrary}
                  className="px-4 py-2 rounded-xl bg-[#1B382B] text-white text-xs font-semibold cursor-pointer hover:bg-[#142A20] transition-all"
                >
                  {copy.statuses.openLanguageLibrary}
                </button>
              )}

              {currentStatus === 'error' && (sourceLang === 'fr' || sourceLang === 'ff' || sourceLang === 'zh') && dictionaryMode === 'standard' && (
                <button
                  type="button"
                  onClick={() =>
                    sourceLang === 'fr'
                      ? setFrenchRetryTick((t) => t + 1)
                      : sourceLang === 'ff'
                        ? setFulfuldeRetryTick((t) => t + 1)
                        : setChineseRetryTick((t) => t + 1)
                  }
                  className="px-4 py-2 rounded-xl bg-[#1B382B] text-white text-xs font-semibold cursor-pointer hover:bg-[#142A20] transition-all"
                >
                  Try Again
                </button>
              )}

              {(currentStatus === 'invalid_pair' ||
                (currentStatus === 'no_translation' &&
                  multilingualResponse?.existsInStandardDictionary)) && (
                <button
                  type="button"
                  onClick={() => onSetDictionaryMode('standard')}
                  className="px-4 py-2 rounded-xl bg-[#1B382B] text-white text-xs font-semibold cursor-pointer hover:bg-[#142A20] transition-all"
                >
                  {formatText(copy.statuses.viewInStandardDict, { lang: sourceName })}
                </button>
              )}

              {crossLanguageMatch && (
                <div className="mt-3 p-3 rounded-xl bg-[#EEF4F0] dark:bg-[#182C22] border border-[#204031]/20 max-w-md mx-auto text-start flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold text-[#204031] dark:text-[#7E9E88] uppercase tracking-wider block">
                      {copy.statuses.foundInAnotherLang}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {formatText(copy.statuses.existsInLang, {
                        word: crossLanguageMatch.entry.headword,
                        lang: getLangName(crossLanguageMatch.lang.code, interfaceLang),
                      })}
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      onSetLanguages(crossLanguageMatch.entry.sourceLang, targetLang);
                      setSearchQuery(crossLanguageMatch.entry.headword);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#204031] text-white text-xs font-semibold shrink-0 cursor-pointer hover:bg-[#152B21] transition-all"
                  >
                    {formatText(copy.statuses.switchToLang, {
                      lang: getLangName(crossLanguageMatch.lang.code, interfaceLang),
                    })}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. SECONDARY FEATURES (Recent searches, Word of the Day, Collections) */}
      {recentSearches && recentSearches.length > 0 && searchQuery.trim() === '' && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-400" />
              <span>{copy.search.recentLookups}</span>
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {recentSearches.map((term, idx) => (
              <button
                key={idx}
                onClick={() => setSearchQuery(term)}
                className="text-xs px-3 py-1.5 rounded-xl bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 cursor-pointer flex items-center gap-1.5 transition-all shadow-2xs"
              >
                <Search className="w-3 h-3 text-slate-400" />
                <span>{term}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {wotdEntry && searchQuery.trim() === '' && (
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#D97753]" />
              <span>{copy.search.wordOfTheDay}</span>
            </h2>
          </div>

          <div
            onClick={() => onSelectWord(wotdEntry)}
            className="bg-white dark:bg-[#15231D] rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 hover:border-[#204031] dark:hover:border-[#7E9E88] shadow-xs hover:shadow-md transition-all cursor-pointer group"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#FAF2ED] dark:bg-[#2B1B14] text-[#C47248] uppercase">
                    {getLangName(wotdEntry.sourceLang, interfaceLang)}
                  </span>
                  <span dir="ltr" className="text-xs text-slate-500 font-mono">
                    {wotdEntry.ipa}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-xs italic text-slate-600 dark:text-slate-400">
                    {getLocalizedPos(wotdEntry.partOfSpeech, interfaceLang)}
                  </span>
                </div>

                <div className="flex items-baseline gap-3">
                  <h3 className="font-serif-editorial text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50 group-hover:text-[#204031] dark:group-hover:text-[#7E9E88] transition-colors">
                    {wotdEntry.headword}
                  </h3>
                  {wotdEntry.headwordScriptVariant && (
                    <span className="text-xs text-[#C47248] dark:text-[#E28D70] font-medium">
                      [{wotdEntry.headwordScriptVariant.text}]
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    audioService.speak(wotdEntry.headword, wotdEntry.sourceLang, wotdEntry.tonePattern);
                  }}
                  className="p-2.5 rounded-full text-slate-400 hover:text-slate-600 bg-slate-100 dark:bg-slate-800 transition-colors cursor-pointer"
                  title={copy.common.pronounce}
                >
                  <Volume2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSave(wotdEntry.id);
                  }}
                  className={`p-2.5 rounded-full transition-colors cursor-pointer ${
                    isWordOfTheDaySaved
                      ? 'text-[#C47248] bg-[#FAF2ED] dark:bg-[#301F17]'
                      : 'text-slate-400 hover:text-slate-600 bg-slate-100 dark:bg-slate-800'
                  }`}
                  title={isWordOfTheDaySaved ? copy.common.saved : copy.common.saveWord}
                >
                  <Bookmark className={`w-4 h-4 ${isWordOfTheDaySaved ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 mt-2.5 leading-relaxed">
              {content.wotdNotes.definition}
            </p>

            <div className="mt-3.5 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-[#345E4C] dark:text-[#7E9E88] font-medium">
              <span>{copy.search.exploreSenses}</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1 transition-transform" />
            </div>
          </div>
        </div>
      )}

      {searchQuery.trim() === '' && (
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#345E4C] dark:text-[#7E9E88]" />
              <span>{copy.search.culturalCollections}</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {CURATED_COLLECTIONS.map((col) => {
              const localizedCol = getLocalizedCollection(col, interfaceLang);
              return (
                <div
                  key={col.id}
                  onClick={() => onNavigateToDictionary()}
                  className="bg-white dark:bg-[#15231D] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#204031] dark:hover:border-[#7E9E88] transition-all cursor-pointer shadow-xs flex flex-col justify-between"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {localizedCol.name}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                      {localizedCol.description}
                    </p>
                  </div>

                  <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium">
                    <span>{formatText(copy.search.curatedConcepts, { count: col.wordIds.length })}</span>
                    <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
