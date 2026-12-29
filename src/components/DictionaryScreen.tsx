import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  DictionaryMode,
  LanguageCode,
  WordEntry,
  StandardSearchResponse,
  MultilingualSearchResponse,
} from '../types/dictionary';
import { LANGUAGES, LANGUAGE_LIST } from '../data/languages';
import { dictionaryDb } from '../services/dictionaryDatabase';
import { ENGLISH_PACK_MANIFEST, isEnglishSqliteIntegrationEnabled } from '../config/englishDictionaryConfig';
import { englishPackService, type EnglishPackStatus } from '../services/englishPackService';
import { englishSqliteRepo } from '../services/englishSqliteRepository';
import { searchEnglishStandardUnified } from '../services/englishSearchCoordinator';
import { isHausaSqliteIntegrationEnabled } from '../config/hausaDictionaryConfig';
import { hausaPackService, type HausaPackStatus } from '../services/hausaPackService';
import { hausaSqliteRepo } from '../services/hausaSqliteRepository';
import { searchHausaStandardUnified } from '../services/hausaSearchCoordinator';
import { isYorubaSqliteIntegrationEnabled } from '../config/yorubaDictionaryConfig';
import { yorubaPackService, type YorubaPackStatus } from '../services/yorubaPackService';
import { yorubaSqliteRepo } from '../services/yorubaSqliteRepository';
import { searchYorubaStandardUnified } from '../services/yorubaSearchCoordinator';
import { ARABIC_PACK_MANIFEST, isArabicSqliteIntegrationEnabled } from '../config/arabicDictionaryConfig';
import { arabicPackService, type ArabicPackStatus } from '../services/arabicPackService';
import { arabicSqliteRepo } from '../services/arabicSqliteRepository';
import { searchArabicStandardUnified } from '../services/arabicSearchCoordinator';
import { FRENCH_PACK_MANIFEST, isFrenchSqliteIntegrationEnabled } from '../config/frenchDictionaryConfig';
import { frenchPackService, type FrenchPackStatus } from '../services/frenchPackService';
import { frenchSqliteRepo } from '../services/frenchSqliteRepository';
import { searchFrenchStandardUnified } from '../services/frenchSearchCoordinator';
import { FULFULDE_PACK_MANIFEST, isFulfuldeSqliteIntegrationEnabled } from '../config/fulfuldeDictionaryConfig';
import { fulfuldePackService, type FulfuldePackStatus } from '../services/fulfuldePackService';
import { fulfuldeSqliteRepo } from '../services/fulfuldeSqliteRepository';
import { searchFulfuldeStandardUnified } from '../services/fulfuldeSearchCoordinator';
import { CHINESE_PACK_MANIFEST, isChineseSqliteIntegrationEnabled } from '../config/chineseDictionaryConfig';
import { chinesePackService, type ChinesePackStatus } from '../services/chinesePackService';
import { chineseSqliteRepo } from '../services/chineseSqliteRepository';
import { searchChineseStandardUnified } from '../services/chineseSearchCoordinator';
import {
  getUiCopy,
  formatText,
  getLangName,
  getLocalizedPos,
  getLocalizedEquivalence,
} from '../i18n';
import {
  Search,
  ArrowRightLeft,
  Volume2,
  Bookmark,
  X,
  ChevronDown,
  ArrowRight,
  BookOpen,
  Languages,
  AlertCircle,
} from 'lucide-react';
import { audioService } from '../services/audioService';
import { SearchInputField } from './SearchInputField';
import { insertTextAtCursor } from '../utils/searchInputUtils';

interface DictionaryScreenProps {
  interfaceLang: LanguageCode;
  dictionaryMode: DictionaryMode;
  onSetDictionaryMode: (mode: DictionaryMode) => void;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  onSetLanguages: (source: LanguageCode, target: LanguageCode) => void;
  onNavigateToLibrary: () => void;
  onSelectWord: (word: WordEntry) => void;
  savedWordIds: string[];
  onToggleSave: (wordId: string) => void;
  initialQuery?: string;
  onRecordSearch: (term: string) => void;
}

export const DictionaryScreen: React.FC<DictionaryScreenProps> = ({
  interfaceLang,
  dictionaryMode,
  onSetDictionaryMode,
  sourceLang,
  targetLang,
  onSetLanguages,
  onNavigateToLibrary,
  onSelectWord,
  savedWordIds,
  onToggleSave,
  initialQuery = '',
  onRecordSearch,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [selectedPartOfSpeech, setSelectedPartOfSpeech] = useState<string>('all');
  const [selectedLetter, setSelectedLetter] = useState<string>('all');
  const [isSwapping, setIsSwapping] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [englishPackStatus, setEnglishPackStatus] = useState<EnglishPackStatus>(() =>
    englishPackService.getCachedStatus()
  );
  const [asyncEnglishResponse, setAsyncEnglishResponse] = useState<StandardSearchResponse | null>(null);
  const [englishAvailableLetters, setEnglishAvailableLetters] = useState<string[] | null>(null);
  const [hausaAvailableLetters, setHausaAvailableLetters] = useState<string[] | null>(null);
  const [yorubaAvailableLetters, setYorubaAvailableLetters] = useState<string[] | null>(null);
  const [arabicAvailableLetters, setArabicAvailableLetters] = useState<string[] | null>(null);
  const [frenchAvailableLetters, setFrenchAvailableLetters] = useState<string[] | null>(null);
  const [fulfuldeAvailableLetters, setFulfuldeAvailableLetters] = useState<string[] | null>(null);
  const [isEnglishLoading, setIsEnglishLoading] = useState(false);
  const [isLoadingMoreEnglish, setIsLoadingMoreEnglish] = useState(false);
  const [englishRetryTick, setEnglishRetryTick] = useState(0);

  useEffect(() => {
    return englishPackService.subscribeStatus((status) => {
      setEnglishPackStatus(status);
    });
  }, []);

  const useEnglishSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'en' && isEnglishSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useEnglishSqlitePath || !englishSqliteRepo.isPackActive()) {
      setEnglishAvailableLetters(null);
      return;
    }
    let cancelled = false;
    englishSqliteRepo
      .getAvailableLetters()
      .then((letters) => {
        if (!cancelled && letters.length > 0) setEnglishAvailableLetters(letters);
      })
      .catch(() => {
        if (!cancelled) setEnglishAvailableLetters(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useEnglishSqlitePath, englishPackStatus.installed]);

  useEffect(() => {
    if (!useEnglishSqlitePath) {
      setAsyncEnglishResponse(null);
      setIsEnglishLoading(false);
      return;
    }

    let cancelled = false;
    setIsEnglishLoading(true);
    searchEnglishStandardUnified(query, {
      partOfSpeech: selectedPartOfSpeech,
      letter: selectedLetter,
      limit: 20,
      offset: 0,
    })
      .then((res) => {
        if (!cancelled) {
          setAsyncEnglishResponse(res);
          setIsEnglishLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncEnglishResponse({
            status: 'error',
            language: 'en',
            query,
            results: [],
            engineSource: 'sqlite-en',
            message: err instanceof Error ? err.message : 'Unable to query English SQLite dictionary.',
          });
          setIsEnglishLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    useEnglishSqlitePath,
    query,
    selectedPartOfSpeech,
    selectedLetter,
    englishPackStatus.installed,
    englishRetryTick,
  ]);

  const handleLoadMoreEnglish = async () => {
    if (!asyncEnglishResponse?.hasMore || isLoadingMoreEnglish) return;
    setIsLoadingMoreEnglish(true);
    try {
      const nextOffset = asyncEnglishResponse.results.length;
      const nextPage = await searchEnglishStandardUnified(query, {
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncEnglishResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreEnglish(false);
    }
  };

  const [hausaPackStatus, setHausaPackStatus] = useState<HausaPackStatus>(() =>
    hausaPackService.getCachedStatus()
  );
  const [asyncHausaResponse, setAsyncHausaResponse] = useState<StandardSearchResponse | null>(null);
  const [isHausaLoading, setIsHausaLoading] = useState(false);
  const [isLoadingMoreHausa, setIsLoadingMoreHausa] = useState(false);
  const [hausaRetryTick, setHausaRetryTick] = useState(0);

  useEffect(() => {
    return hausaPackService.subscribeStatus((status) => {
      setHausaPackStatus(status);
    });
  }, []);

  const useHausaSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'ha' && isHausaSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useHausaSqlitePath || !hausaSqliteRepo.isPackActive()) {
      setHausaAvailableLetters(null);
      return;
    }
    let cancelled = false;
    hausaSqliteRepo
      .getAvailableLetters()
      .then((letters) => {
        if (!cancelled && letters.length > 0) setHausaAvailableLetters(letters);
      })
      .catch(() => {
        if (!cancelled) setHausaAvailableLetters(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useHausaSqlitePath, hausaPackStatus.installed]);

  useEffect(() => {
    if (!useHausaSqlitePath) {
      setAsyncHausaResponse(null);
      setIsHausaLoading(false);
      return;
    }

    let cancelled = false;
    setIsHausaLoading(true);
    searchHausaStandardUnified(query, {
      partOfSpeech: selectedPartOfSpeech,
      letter: selectedLetter,
      limit: 20,
      offset: 0,
    })
      .then((res) => {
        if (!cancelled) {
          setAsyncHausaResponse(res);
          setIsHausaLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncHausaResponse({
            status: 'error',
            language: 'ha',
            query,
            results: [],
            engineSource: 'sqlite-ha',
            message: err instanceof Error ? err.message : 'Unable to query Hausa SQLite dictionary.',
          });
          setIsHausaLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    useHausaSqlitePath,
    query,
    selectedPartOfSpeech,
    selectedLetter,
    hausaPackStatus.installed,
    hausaRetryTick,
  ]);

  const handleLoadMoreHausa = async () => {
    if (!asyncHausaResponse?.hasMore || isLoadingMoreHausa) return;
    setIsLoadingMoreHausa(true);
    try {
      const nextOffset = asyncHausaResponse.results.length;
      const nextPage = await searchHausaStandardUnified(query, {
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncHausaResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreHausa(false);
    }
  };

  const [yorubaPackStatus, setYorubaPackStatus] = useState<YorubaPackStatus>(() =>
    yorubaPackService.getCachedStatus()
  );
  const [asyncYorubaResponse, setAsyncYorubaResponse] = useState<StandardSearchResponse | null>(null);
  const [isYorubaLoading, setIsYorubaLoading] = useState(false);
  const [isLoadingMoreYoruba, setIsLoadingMoreYoruba] = useState(false);
  const [yorubaRetryTick, setYorubaRetryTick] = useState(0);
  const [strictYorubaTones, setStrictYorubaTones] = useState(false);

  useEffect(() => {
    return yorubaPackService.subscribeStatus((status) => {
      setYorubaPackStatus(status);
    });
  }, []);

  const useYorubaSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'yo' && isYorubaSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useYorubaSqlitePath || !yorubaSqliteRepo.isPackActive()) {
      setYorubaAvailableLetters(null);
      return;
    }
    let cancelled = false;
    yorubaSqliteRepo
      .getAvailableLetters()
      .then((letters) => {
        if (!cancelled && letters.length > 0) setYorubaAvailableLetters(letters);
      })
      .catch(() => {
        if (!cancelled) setYorubaAvailableLetters(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useYorubaSqlitePath, yorubaPackStatus.installed]);

  useEffect(() => {
    if (!useYorubaSqlitePath) {
      setAsyncYorubaResponse(null);
      setIsYorubaLoading(false);
      return;
    }

    let cancelled = false;
    setIsYorubaLoading(true);
    searchYorubaStandardUnified(query, {
      strictDiacritics: strictYorubaTones,
      partOfSpeech: selectedPartOfSpeech,
      letter: selectedLetter,
      limit: 20,
      offset: 0,
    })
      .then((res) => {
        if (!cancelled) {
          setAsyncYorubaResponse(res);
          setIsYorubaLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncYorubaResponse({
            status: 'error',
            language: 'yo',
            query,
            results: [],
            engineSource: 'sqlite-yo',
            message: err instanceof Error ? err.message : 'Unable to query Yoruba SQLite dictionary.',
          });
          setIsYorubaLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    useYorubaSqlitePath,
    query,
    strictYorubaTones,
    selectedPartOfSpeech,
    selectedLetter,
    yorubaPackStatus.installed,
    yorubaRetryTick,
  ]);

  const handleLoadMoreYoruba = async () => {
    if (!asyncYorubaResponse?.hasMore || isLoadingMoreYoruba) return;
    setIsLoadingMoreYoruba(true);
    try {
      const nextOffset = asyncYorubaResponse.results.length;
      const nextPage = await searchYorubaStandardUnified(query, {
        strictDiacritics: strictYorubaTones,
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncYorubaResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreYoruba(false);
    }
  };

  const [arabicPackStatus, setArabicPackStatus] = useState<ArabicPackStatus>(() =>
    arabicPackService.getCachedStatus()
  );
  const [asyncArabicResponse, setAsyncArabicResponse] = useState<StandardSearchResponse | null>(null);
  const [isArabicLoading, setIsArabicLoading] = useState(false);
  const [isLoadingMoreArabic, setIsLoadingMoreArabic] = useState(false);
  const [arabicRetryTick, setArabicRetryTick] = useState(0);
  const [strictArabicDiacritics, setStrictArabicDiacritics] = useState(false);

  useEffect(() => {
    return arabicPackService.subscribeStatus((status) => {
      setArabicPackStatus(status);
    });
  }, []);

  const useArabicSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'ar' && isArabicSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useArabicSqlitePath || !arabicSqliteRepo.isPackActive()) {
      setArabicAvailableLetters(null);
      return;
    }
    let cancelled = false;
    arabicSqliteRepo
      .getAvailableLetters()
      .then((letters) => {
        if (!cancelled && letters.length > 0) setArabicAvailableLetters(letters);
      })
      .catch(() => {
        if (!cancelled) setArabicAvailableLetters(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useArabicSqlitePath, arabicPackStatus.installed]);

  useEffect(() => {
    if (!useArabicSqlitePath) {
      setAsyncArabicResponse(null);
      setIsArabicLoading(false);
      return;
    }

    let cancelled = false;
    setIsArabicLoading(true);
    searchArabicStandardUnified(query, {
      strictDiacritics: strictArabicDiacritics,
      partOfSpeech: selectedPartOfSpeech,
      letter: selectedLetter,
      limit: 20,
      offset: 0,
    })
      .then((res) => {
        if (!cancelled) {
          setAsyncArabicResponse(res);
          setIsArabicLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAsyncArabicResponse({
            status: 'error',
            language: 'ar',
            query,
            results: [],
            engineSource: 'sqlite-ar',
            message: err instanceof Error ? err.message : 'Unable to query Arabic SQLite dictionary.',
          });
          setIsArabicLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    useArabicSqlitePath,
    query,
    strictArabicDiacritics,
    selectedPartOfSpeech,
    selectedLetter,
    arabicPackStatus.installed,
    arabicPackStatus.extendedInstalled,
    arabicRetryTick,
  ]);

  const handleLoadMoreArabic = async () => {
    if (!asyncArabicResponse?.hasMore || isLoadingMoreArabic) return;
    setIsLoadingMoreArabic(true);
    try {
      const nextOffset = asyncArabicResponse.results.length;
      const nextPage = await searchArabicStandardUnified(query, {
        strictDiacritics: strictArabicDiacritics,
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncArabicResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreArabic(false);
    }
  };

  const [frenchPackStatus, setFrenchPackStatus] = useState<FrenchPackStatus>(() =>
    frenchPackService.getCachedStatus()
  );
  const [asyncFrenchResponse, setAsyncFrenchResponse] = useState<StandardSearchResponse | null>(null);
  const [isFrenchLoading, setIsFrenchLoading] = useState(false);
  const [isLoadingMoreFrench, setIsLoadingMoreFrench] = useState(false);
  const [frenchRetryTick, setFrenchRetryTick] = useState(0);
  const [strictFrenchAccents, setStrictFrenchAccents] = useState(false);
  const frenchRequestIdRef = useRef(0);

  useEffect(() => {
    return frenchPackService.subscribeStatus((status) => {
      setFrenchPackStatus(status);
    });
  }, []);

  const useFrenchSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'fr' && isFrenchSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useFrenchSqlitePath || !frenchSqliteRepo.isPackActive()) {
      setFrenchAvailableLetters(null);
      return;
    }
    let cancelled = false;
    frenchSqliteRepo
      .getAvailableLetters()
      .then((letters) => {
        if (!cancelled && letters.length > 0) setFrenchAvailableLetters(letters);
      })
      .catch(() => {
        if (!cancelled) setFrenchAvailableLetters(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useFrenchSqlitePath, frenchPackStatus.installed]);

  useEffect(() => {
    if (!useFrenchSqlitePath) {
      frenchRequestIdRef.current += 1;
      setAsyncFrenchResponse(null);
      setIsFrenchLoading(false);
      return;
    }

    let cancelled = false;
    const requestId = ++frenchRequestIdRef.current;
    setIsFrenchLoading(true);

    const runSearch = async () => {
      try {
        const res = await searchFrenchStandardUnified(query, {
          strictDiacritics: strictFrenchAccents,
          partOfSpeech: selectedPartOfSpeech,
          letter: selectedLetter,
          limit: 20,
          offset: 0,
        });
        if (!cancelled && requestId === frenchRequestIdRef.current) {
          setAsyncFrenchResponse(res);
        }
      } catch (err) {
        if (!cancelled && requestId === frenchRequestIdRef.current) {
          setAsyncFrenchResponse({
            status: 'error',
            language: 'fr',
            query,
            results: [],
            engineSource: 'sqlite-fr',
            message: err instanceof Error ? err.message : 'Unable to query French SQLite dictionary.',
          });
        }
      } finally {
        if (!cancelled && requestId === frenchRequestIdRef.current) {
          setIsFrenchLoading(false);
        }
      }
    };

    const delayMs = query.trim().length > 0 ? 120 : 0;
    const timer = setTimeout(() => {
      void runSearch();
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    useFrenchSqlitePath,
    query,
    strictFrenchAccents,
    selectedPartOfSpeech,
    selectedLetter,
    frenchPackStatus.installed,
    frenchPackStatus.extendedInstalled,
    frenchRetryTick,
  ]);

  const handleLoadMoreFrench = async () => {
    if (!asyncFrenchResponse?.hasMore || isLoadingMoreFrench) return;
    setIsLoadingMoreFrench(true);
    try {
      const nextOffset = asyncFrenchResponse.results.length;
      const nextPage = await searchFrenchStandardUnified(query, {
        strictDiacritics: strictFrenchAccents,
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncFrenchResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreFrench(false);
    }
  };

  const [fulfuldePackStatus, setFulfuldePackStatus] = useState<FulfuldePackStatus>(() =>
    fulfuldePackService.getCachedStatus()
  );
  const [asyncFulfuldeResponse, setAsyncFulfuldeResponse] = useState<StandardSearchResponse | null>(null);
  const [isFulfuldeLoading, setIsFulfuldeLoading] = useState(false);
  const [isLoadingMoreFulfulde, setIsLoadingMoreFulfulde] = useState(false);
  const [fulfuldeRetryTick, setFulfuldeRetryTick] = useState(0);
  const [strictFulfuldeOrthography, setStrictFulfuldeOrthography] = useState(false);
  const fulfuldeRequestIdRef = useRef(0);

  useEffect(() => {
    return fulfuldePackService.subscribeStatus((status) => {
      setFulfuldePackStatus(status);
    });
  }, []);

  const useFulfuldeSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'ff' && isFulfuldeSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useFulfuldeSqlitePath || !fulfuldeSqliteRepo.isPackActive()) {
      setFulfuldeAvailableLetters(null);
      return;
    }
    let cancelled = false;
    fulfuldeSqliteRepo
      .getAvailableLetters()
      .then((letters) => {
        if (!cancelled && letters.length > 0) setFulfuldeAvailableLetters(letters);
      })
      .catch(() => {
        if (!cancelled) setFulfuldeAvailableLetters(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useFulfuldeSqlitePath, fulfuldePackStatus.installed]);

  useEffect(() => {
    if (!useFulfuldeSqlitePath) {
      fulfuldeRequestIdRef.current += 1;
      setAsyncFulfuldeResponse(null);
      setIsFulfuldeLoading(false);
      return;
    }

    let cancelled = false;
    const requestId = ++fulfuldeRequestIdRef.current;
    setIsFulfuldeLoading(true);

    const runSearch = async () => {
      try {
        const res = await searchFulfuldeStandardUnified(query, {
          strictDiacritics: strictFulfuldeOrthography,
          partOfSpeech: selectedPartOfSpeech,
          letter: selectedLetter,
          limit: 20,
          offset: 0,
        });
        if (!cancelled && requestId === fulfuldeRequestIdRef.current) {
          setAsyncFulfuldeResponse(res);
        }
      } catch (err) {
        if (!cancelled && requestId === fulfuldeRequestIdRef.current) {
          setAsyncFulfuldeResponse({
            status: 'error',
            language: 'ff',
            query,
            results: [],
            engineSource: 'sqlite-ff',
            message: err instanceof Error ? err.message : 'Unable to query Fulfulde SQLite dictionary.',
          });
        }
      } finally {
        if (!cancelled && requestId === fulfuldeRequestIdRef.current) {
          setIsFulfuldeLoading(false);
        }
      }
    };

    const delayMs = query.trim().length > 0 ? 120 : 0;
    const timer = setTimeout(() => {
      void runSearch();
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    useFulfuldeSqlitePath,
    query,
    strictFulfuldeOrthography,
    selectedPartOfSpeech,
    selectedLetter,
    fulfuldePackStatus.installed,
    fulfuldePackStatus.extendedInstalled,
    fulfuldeRetryTick,
  ]);

  const handleLoadMoreFulfulde = async () => {
    if (!asyncFulfuldeResponse?.hasMore || isLoadingMoreFulfulde) return;
    setIsLoadingMoreFulfulde(true);
    try {
      const nextOffset = asyncFulfuldeResponse.results.length;
      const nextPage = await searchFulfuldeStandardUnified(query, {
        strictDiacritics: strictFulfuldeOrthography,
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncFulfuldeResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreFulfulde(false);
    }
  };

  // Chinese SQLite integration
  const [chinesePackStatus, setChinesePackStatus] = useState<ChinesePackStatus>(() =>
    chinesePackService.getCachedStatus()
  );
  const [asyncChineseResponse, setAsyncChineseResponse] = useState<StandardSearchResponse | null>(null);
  const [isChineseLoading, setIsChineseLoading] = useState(false);
  const [isLoadingMoreChinese, setIsLoadingMoreChinese] = useState(false);
  const [chineseRetryTick, setChineseRetryTick] = useState(0);
  const [strictChineseTones, setStrictChineseTones] = useState(false);
  const [chineseEntryKind, setChineseEntryKind] = useState<'all' | 'word' | 'character' | 'expression'>('all');
  const [chineseSegments, setChineseSegments] = useState<Array<{ text: string; pinyin?: string; definition?: string; entryId?: string }>>([]);
  const chineseRequestIdRef = useRef(0);

  useEffect(() => {
    return chinesePackService.subscribeStatus((status) => {
      setChinesePackStatus(status);
    });
  }, []);

  const useChineseSqlitePath =
    dictionaryMode === 'standard' && sourceLang === 'zh' && isChineseSqliteIntegrationEnabled();

  useEffect(() => {
    if (!useChineseSqlitePath) {
      chineseRequestIdRef.current += 1;
      setAsyncChineseResponse(null);
      setIsChineseLoading(false);
      setChineseSegments([]);
      return;
    }

    let cancelled = false;
    const requestId = ++chineseRequestIdRef.current;
    setIsChineseLoading(true);

    const runSearch = async () => {
      try {
        const trimmed = query.trim();
        const res = await searchChineseStandardUnified(query, {
          strictDiacritics: strictChineseTones,
          entryKind: chineseEntryKind,
          partOfSpeech: selectedPartOfSpeech,
          letter: selectedLetter,
          limit: 20,
          offset: 0,
        });
        let segs: Array<{ text: string; pinyin?: string; definition?: string; entryId?: string }> = [];
        if (chineseSqliteRepo.isPackActive() && trimmed.length >= 2 && /[\u4e00-\u9fff]/.test(trimmed)) {
          try {
            const rawSegs = await chineseSqliteRepo.segmentSentence(trimmed);
            if (rawSegs.length > 1) {
              segs = rawSegs.map((text) => ({ text }));
            }
          } catch {
            segs = [];
          }
        }
        if (!cancelled && requestId === chineseRequestIdRef.current) {
          setAsyncChineseResponse(res);
          setChineseSegments(segs);
        }
      } catch (err) {
        if (!cancelled && requestId === chineseRequestIdRef.current) {
          setAsyncChineseResponse({
            status: 'error',
            language: 'zh',
            query: query.trim(),
            results: [],
            engineSource: 'sqlite-zh',
            message: err instanceof Error ? err.message : 'Unable to query Chinese SQLite dictionary.',
          });
          setChineseSegments([]);
        }
      } finally {
        if (!cancelled && requestId === chineseRequestIdRef.current) {
          setIsChineseLoading(false);
        }
      }
    };

    const timer = setTimeout(() => {
      void runSearch();
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    useChineseSqlitePath,
    query,
    strictChineseTones,
    chineseEntryKind,
    selectedPartOfSpeech,
    selectedLetter,
    chinesePackStatus.installed,
    chinesePackStatus.extendedInstalled,
    chineseRetryTick,
  ]);

  const handleLoadMoreChinese = async () => {
    if (!asyncChineseResponse?.hasMore || isLoadingMoreChinese) return;
    setIsLoadingMoreChinese(true);
    try {
      const nextOffset = asyncChineseResponse.results.length;
      const nextPage = await searchChineseStandardUnified(query, {
        strictDiacritics: strictChineseTones,
        entryKind: chineseEntryKind,
        partOfSpeech: selectedPartOfSpeech,
        letter: selectedLetter,
        limit: 20,
        offset: nextOffset,
      });
      setAsyncChineseResponse((prev) => {
        if (!prev) return nextPage;
        const existingIds = new Set(prev.results.map((r) => r.entry.id));
        const merged = [...prev.results, ...nextPage.results.filter((r) => !existingIds.has(r.entry.id))];
        return {
          ...nextPage,
          results: merged,
          hasMore: nextPage.hasMore,
        };
      });
    } finally {
      setIsLoadingMoreChinese(false);
    }
  };

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    setSelectedLetter('all');
  }, [sourceLang, dictionaryMode]);

  const copy = getUiCopy(interfaceLang);
  const sourceMeta = LANGUAGES[sourceLang];
  const sourceName = getLangName(sourceLang, interfaceLang);
  const targetName = getLangName(targetLang, interfaceLang);

  const handleSwapLanguages = () => {
    setIsSwapping(true);
    setTimeout(() => {
      onSetLanguages(targetLang, sourceLang);
      setIsSwapping(false);
    }, 180);
  };

  const handleInsertChar = (char: string) => {
    const inputEl = searchInputRef.current;
    const selStart = inputEl?.selectionStart ?? null;
    const selEnd = inputEl?.selectionEnd ?? null;

    setQuery((prev) => {
      const { nextValue, nextCursor } = insertTextAtCursor(prev, char, selStart, selEnd);
      if (inputEl) {
        const schedule =
          typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (fn: () => void) => setTimeout(fn, 0);
        schedule(() => {
          inputEl.focus();
          try {
            inputEl.setSelectionRange(nextCursor, nextCursor);
          } catch {
            // Ignore selection errors on unsupported elements
          }
        });
      }
      return nextValue;
    });
  };

  const handleClearQuery = () => {
    setQuery('');
    setSelectedLetter('all');
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      onRecordSearch(query.trim());
    }
  };

  // Letters available in the current source language dataset
  const availableLetters = useMemo(() => {
    if (useEnglishSqlitePath && englishAvailableLetters && englishAvailableLetters.length > 0) {
      return englishAvailableLetters;
    }
    if (useHausaSqlitePath && hausaAvailableLetters && hausaAvailableLetters.length > 0) {
      return hausaAvailableLetters;
    }
    if (useYorubaSqlitePath && yorubaAvailableLetters && yorubaAvailableLetters.length > 0) {
      return yorubaAvailableLetters;
    }
    if (useArabicSqlitePath && arabicAvailableLetters && arabicAvailableLetters.length > 0) {
      return arabicAvailableLetters;
    }
    if (useFrenchSqlitePath && frenchAvailableLetters && frenchAvailableLetters.length > 0) {
      return frenchAvailableLetters;
    }
    if (useFulfuldeSqlitePath && fulfuldeAvailableLetters && fulfuldeAvailableLetters.length > 0) {
      return fulfuldeAvailableLetters;
    }
    const entries = dictionaryDb.getEntriesByLanguage(sourceLang);
    const letters = new Set<string>();
    for (const e of entries) {
      const cleanH = e.headword.replace(/^['"‘“\s]+/, '');
      if (cleanH.length > 0) {
        const first = cleanH.charAt(0).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (first && first.trim()) letters.add(first);
      }
    }
    return Array.from(letters).sort((a, b) => a.localeCompare(b));
  }, [
    sourceLang,
    useEnglishSqlitePath,
    englishAvailableLetters,
    useHausaSqlitePath,
    hausaAvailableLetters,
    useYorubaSqlitePath,
    yorubaAvailableLetters,
    useArabicSqlitePath,
    arabicAvailableLetters,
    useFrenchSqlitePath,
    frenchAvailableLetters,
    useFulfuldeSqlitePath,
    fulfuldeAvailableLetters,
  ]);

  const syncStandardResponse: StandardSearchResponse | null = useMemo(() => {
    if (dictionaryMode !== 'standard') return null;
    if (sourceLang === 'en' && isEnglishSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'ha' && isHausaSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'yo' && isYorubaSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'ar' && isArabicSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'fr' && isFrenchSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'ff' && isFulfuldeSqliteIntegrationEnabled()) return null;
    if (sourceLang === 'zh' && isChineseSqliteIntegrationEnabled()) return null;
    return dictionaryDb.searchStandard(query, sourceLang, {
      partOfSpeech: selectedPartOfSpeech,
      letter: selectedLetter,
    });
  }, [dictionaryMode, query, sourceLang, selectedPartOfSpeech, selectedLetter]);

  const standardResponse: StandardSearchResponse | null =
    useEnglishSqlitePath ? asyncEnglishResponse :
    useHausaSqlitePath ? asyncHausaResponse :
    useYorubaSqlitePath ? asyncYorubaResponse :
    useArabicSqlitePath ? asyncArabicResponse :
    useFrenchSqlitePath ? asyncFrenchResponse :
    useFulfuldeSqlitePath ? asyncFulfuldeResponse :
    useChineseSqlitePath ? asyncChineseResponse : syncStandardResponse;

  const multilingualResponse: MultilingualSearchResponse | null = useMemo(() => {
    if (dictionaryMode !== 'multilingual') return null;
    return dictionaryDb.searchMultilingual(query, sourceLang, targetLang, {
      partOfSpeech: selectedPartOfSpeech,
      letter: selectedLetter,
    });
  }, [dictionaryMode, query, sourceLang, targetLang, selectedPartOfSpeech, selectedLetter]);

  const activeCount =
    dictionaryMode === 'standard'
      ? standardResponse?.results.length || 0
      : multilingualResponse?.results.length || 0;

  const activeStatus =
    dictionaryMode === 'standard' ? standardResponse?.status : multilingualResponse?.status;

  // Cross-language suggestion when current search yields not_found
  const crossLanguageMatch = useMemo(() => {
    if (!query.trim() || activeCount > 0 || activeStatus !== 'not_found') return null;
    const all = dictionaryDb.getAllEntries();
    const cleanQ = query.trim().toLowerCase();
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
  }, [query, activeCount, activeStatus, sourceLang]);

  const partsOfSpeech = ['all', 'noun', 'verb', 'adjective', 'phrase'];

  const getLocalizedStatusCopy = () => {
    switch (activeStatus) {
      case 'language_not_installed':
        return {
          title: copy.statuses.language_not_installed_title,
          desc: copy.statuses.language_not_installed_desc,
        };
      case 'invalid_pair':
        return {
          title: copy.statuses.invalid_pair_dict_title,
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
          title: formatText(copy.statuses.not_found_dict, { query }),
          desc: formatText(copy.statuses.not_found_desc, { query }),
        };
      case 'error':
        return {
          title: copy.statuses.error_title,
          desc: copy.statuses.error_desc,
        };
      case 'browse':
      default:
        return {
          title: formatText(copy.statuses.browse_empty_title, { source: sourceName }),
          desc: copy.statuses.browse_empty_desc,
        };
    }
  };

  const localizedStatus = getLocalizedStatusCopy();

  return (
    <div className="pb-24 sm:pb-16 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Mode & Language Control Bar */}
      <div className="bg-[#FAF8F5]/90 dark:bg-[#122019]/90 px-4 sm:px-6 py-3 border-b border-slate-200/80 dark:border-slate-800 transition-colors">
        <div className="max-w-3xl mx-auto space-y-3">
          {/* Engine Mode Switcher */}
          <div
            role="tablist"
            aria-label={copy.modes.standard}
            className="grid grid-cols-2 p-1 rounded-xl bg-[#EFECE5] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={dictionaryMode === 'standard'}
              onClick={() => onSetDictionaryMode('standard')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                dictionaryMode === 'standard'
                  ? 'bg-[#1B382B] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{copy.modes.standard}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={dictionaryMode === 'multilingual'}
              onClick={() => onSetDictionaryMode('multilingual')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                dictionaryMode === 'multilingual'
                  ? 'bg-[#1B382B] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Languages className="w-3.5 h-3.5 shrink-0" />
              <span>{copy.modes.multilingual}</span>
            </button>
          </div>

          {/* Language Selector(s) */}
          {dictionaryMode === 'standard' ? (
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                {copy.search.dictionaryLanguage}
              </label>
              <div className="relative">
                <select
                  value={sourceLang}
                  onChange={(e) => onSetLanguages(e.target.value as LanguageCode, targetLang)}
                  className="w-full h-11 ps-3 pe-8 rounded-xl bg-white dark:bg-[#172B22] border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#204031]"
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
            <div className="flex items-center justify-between gap-3">
              {/* Source Language Picker */}
              <div className="flex-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  {copy.search.sourceLanguage}
                </label>
                <div className="relative">
                  <select
                    value={sourceLang}
                    onChange={(e) => onSetLanguages(e.target.value as LanguageCode, targetLang)}
                    className="w-full h-11 ps-3 pe-8 rounded-xl bg-white dark:bg-[#172B22] border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#204031]"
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
                  onClick={handleSwapLanguages}
                  className={`w-11 h-11 rounded-xl bg-[#EEF4F0] dark:bg-[#1E3328] text-[#204031] dark:text-[#7E9E88] border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-[#E0EBE4] active:scale-95 transition-all cursor-pointer shadow-xs ${
                    isSwapping ? 'rotate-180 duration-200' : ''
                  }`}
                  title={copy.search.swapSourceTarget}
                >
                  <ArrowRightLeft className="w-4 h-4" />
                </button>
              </div>

              {/* Target Language Picker */}
              <div className="flex-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  {copy.search.targetLanguage}
                </label>
                <div className="relative">
                  <select
                    value={targetLang}
                    onChange={(e) => onSetLanguages(sourceLang, e.target.value as LanguageCode)}
                    className="w-full h-11 ps-3 pe-8 rounded-xl bg-white dark:bg-[#172B22] border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#204031]"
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
          )}
        </div>
      </div>

      {/* Main Search Bar & Diacritic Keyboard Strip */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 space-y-3">
        <form onSubmit={handleSearchSubmit} className="relative">
          <div className="relative flex items-center">
            <Search className="w-5 h-5 text-slate-400 absolute start-4 pointer-events-none" />
            <SearchInputField
              ref={searchInputRef}
              value={query}
              onValueChange={setQuery}
              placeholder={
                dictionaryMode === 'standard'
                  ? formatText(copy.search.dictStandardPlaceholder, {
                      lang: sourceName,
                      sample: sourceMeta.sampleGreeting.word,
                    })
                  : formatText(copy.search.dictMultilingualPlaceholder, {
                      src: sourceName,
                      tgt: targetName,
                      sample: sourceMeta.sampleGreeting.word,
                    })
              }
              className={`w-full h-13 ps-12 pe-12 rounded-2xl bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-800 text-sm sm:text-base font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#204031] dark:focus:border-[#7E9E88] shadow-sm transition-all ${
                sourceMeta.direction === 'rtl' ? 'font-arabic' : 'font-sans'
              }`}
              direction={sourceMeta.direction}
            />

            {query && (
              <button
                type="button"
                onClick={handleClearQuery}
                className="absolute end-3.5 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                title={copy.common.clearSearch}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>

        {/* Specialized Diacritic Quick Insertion Bar */}
        {sourceMeta.specialChars && sourceMeta.specialChars.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 me-1">
              {formatText(copy.search.diacriticsLabel, { code: sourceMeta.code.toUpperCase() })}
            </span>
            {sourceMeta.specialChars.map((char, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleInsertChar(char)}
                className="min-w-[32px] h-8 px-2 rounded-lg bg-white dark:bg-[#162720] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-[#204031] dark:hover:border-[#7E9E88] transition-all cursor-pointer flex items-center justify-center shrink-0 active:scale-95"
              >
                {char}
              </button>
            ))}
          </div>
        )}

        {/* Filter Controls */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800/60">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none">
            {partsOfSpeech.map((pos) => {
              const isActive = selectedPartOfSpeech === pos;
              return (
                <button
                  key={pos}
                  onClick={() => setSelectedPartOfSpeech(pos)}
                  className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#1B382B] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {pos === 'all' ? copy.search.allClasses : getLocalizedPos(pos, interfaceLang)}
                </button>
              );
            })}
          </div>

          <div className="text-xs text-slate-500 shrink-0 tabular-nums flex items-center gap-2">
            {useYorubaSqlitePath && (
              <button
                type="button"
                onClick={() => setStrictYorubaTones((prev) => !prev)}
                className={`text-[10px] font-semibold px-2 py-1 rounded-lg border transition-colors cursor-pointer ${
                  strictYorubaTones
                    ? 'bg-[#1B382B] text-white border-[#1B382B]'
                    : 'bg-white dark:bg-[#162720] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title="Toggle exact tone-mark matching vs flexible tone-insensitive search"
              >
                {strictYorubaTones ? 'Exact tones' : 'Flexible tones'}
              </button>
            )}
            {useArabicSqlitePath && (
              <button
                type="button"
                onClick={() => setStrictArabicDiacritics((prev) => !prev)}
                className={`text-[10px] font-semibold px-2 py-1 rounded-lg border transition-colors cursor-pointer ${
                  strictArabicDiacritics
                    ? 'bg-[#1B382B] text-white border-[#1B382B]'
                    : 'bg-white dark:bg-[#162720] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title="Toggle exact Arabic harakat matching vs flexible vocalized/unvocalized search"
              >
                {strictArabicDiacritics ? 'Exact harakat' : 'Flexible harakat'}
              </button>
            )}
            {useFrenchSqlitePath && (
              <button
                type="button"
                onClick={() => setStrictFrenchAccents((prev) => !prev)}
                className={`text-[10px] font-semibold px-2 py-1 rounded-lg border transition-colors cursor-pointer ${
                  strictFrenchAccents
                    ? 'bg-[#1B382B] text-white border-[#1B382B]'
                    : 'bg-white dark:bg-[#162720] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title="Toggle exact French diacritic matching vs accent- and ligature-flexible search"
              >
                {strictFrenchAccents ? 'Exact accents' : 'Flexible accents'}
              </button>
            )}
            {useFulfuldeSqlitePath && (
              <button
                type="button"
                onClick={() => setStrictFulfuldeOrthography((prev) => !prev)}
                className={`text-[10px] font-semibold px-2 py-1 rounded-lg border transition-colors cursor-pointer ${
                  strictFulfuldeOrthography
                    ? 'bg-[#1B382B] text-white border-[#1B382B]'
                    : 'bg-white dark:bg-[#162720] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title="Toggle exact Fulfulde hooked-letter matching vs ASCII-flexible search"
              >
                {strictFulfuldeOrthography ? 'Exact hooked/accents' : 'Flexible orthography'}
              </button>
            )}
            {useChineseSqlitePath && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStrictChineseTones((prev) => !prev)}
                  className={`text-[10px] font-semibold px-2 py-1 rounded-lg border transition-colors cursor-pointer ${
                    strictChineseTones
                      ? 'bg-[#1B382B] text-white border-[#1B382B]'
                      : 'bg-white dark:bg-[#162720] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                  title="Toggle exact Pinyin tone matching vs toneless/numbered Pinyin search"
                >
                  {strictChineseTones ? 'Exact tones' : 'Flexible Pinyin'}
                </button>
                <select
                  value={chineseEntryKind}
                  onChange={(e) =>
                    setChineseEntryKind(e.target.value as 'all' | 'word' | 'character' | 'expression')
                  }
                  aria-label="Filter Chinese entry type"
                  className="text-[10px] font-semibold px-2 py-1 rounded-lg border bg-white dark:bg-[#162720] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <option value="all">All types</option>
                  <option value="word">Words</option>
                  <option value="character">Characters</option>
                  <option value="expression">Expressions</option>
                </select>
              </div>
            )}
            {dictionaryMode === 'standard' &&
              (standardResponse?.engineSource === 'sqlite-en' ||
                standardResponse?.engineSource === 'sqlite-ha' ||
                standardResponse?.engineSource === 'sqlite-yo' ||
                standardResponse?.engineSource === 'sqlite-ar' ||
                standardResponse?.engineSource === 'sqlite-fr' ||
                standardResponse?.engineSource === 'sqlite-ff' ||
                standardResponse?.engineSource === 'sqlite-zh') && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
                {standardResponse.engineSource === 'sqlite-en'
                  ? 'Wiktionary'
                  : standardResponse.engineSource === 'sqlite-zh'
                    ? 'CC-CEDICT · Kaikki'
                    : 'Open Lexicon · SQLite'}
              </span>
            )}
            <span>
              {(standardResponse?.totalCount ?? activeCount).toLocaleString()}{' '}
              {(standardResponse?.totalCount ?? activeCount) === 1
                ? copy.search.entrySingular
                : copy.search.entryPlural}
            </span>
          </div>
        </div>

        {useChineseSqlitePath && chineseSegments.length > 1 && (
          <div className="p-3 rounded-2xl bg-[#EEF4F0]/80 dark:bg-[#172B22] border border-[#204031]/15 dark:border-[#7E9E88]/25 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#204031] dark:text-[#7E9E88]">
              Segments:
            </span>
            {chineseSegments.map((seg, idx) => (
              <button
                key={`${seg.text}-${idx}`}
                type="button"
                onClick={() => setQuery(seg.text)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-[#15231D] border border-slate-200/80 dark:border-slate-700 hover:border-[#204031] cursor-pointer"
                title={seg.definition || seg.text}
              >
                <span className="font-bold text-slate-900 dark:text-slate-100">{seg.text}</span>
                {seg.pinyin && (
                  <span className="text-[10px] text-[#345E4C] dark:text-[#7E9E88] ms-1">
                    {seg.pinyin}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Alphabet Browse Bar */}
        {!query.trim() && availableLetters.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-1.5 scrollbar-none text-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 me-1">
              {copy.search.browseAZ}
            </span>
            <button
              type="button"
              onClick={() => setSelectedLetter('all')}
              className={`h-7 px-2.5 rounded-lg font-semibold transition-all shrink-0 cursor-pointer ${
                selectedLetter === 'all'
                  ? 'bg-[#204031] text-white'
                  : 'bg-white dark:bg-[#162720] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-slate-300'
              }`}
            >
              {copy.common.all}
            </button>
            {availableLetters.map((letter) => (
              <button
                key={letter}
                type="button"
                onClick={() => setSelectedLetter(letter)}
                className={`min-w-[28px] h-7 px-1.5 rounded-lg font-semibold transition-all shrink-0 cursor-pointer ${
                  selectedLetter === letter
                    ? 'bg-[#204031] text-white shadow-xs'
                    : 'bg-white dark:bg-[#162720] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-[#204031]'
                }`}
              >
                {letter}
              </button>
            ))}
          </div>
        )}

        {/* Results List */}
        <div className="space-y-3 pt-2">
          {/* STANDARD ENGINE RESULTS */}
          {dictionaryMode === 'standard' && standardResponse && standardResponse.results.length > 0 && (
            standardResponse.results.map((item) => {
              const { entry, senses, morphologicalForms, matchedField, matchedTerm } = item;
              const isSaved = savedWordIds.includes(entry.id);
              const entryMeta = LANGUAGES[entry.sourceLang];

              return (
                <div
                  key={entry.id}
                  onClick={() => onSelectWord(entry)}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#15231D] border border-slate-200/90 dark:border-slate-800 hover:border-[#204031] dark:hover:border-[#7E9E88] shadow-xs hover:shadow-md transition-all cursor-pointer group"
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
                            {copy.search.synonymShortLabel} {matchedTerm}
                          </span>
                        )}
                        {matchedField === 'root' && (
                          <span className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium">
                            Root: <span className="font-arabic">{entry.rootWord || matchedTerm}</span>
                          </span>
                        )}
                        {(entry.sourceLang === 'ha' ||
                          entry.sourceLang === 'yo' ||
                          entry.sourceLang === 'ar' ||
                          entry.sourceLang === 'fr' ||
                          entry.sourceLang === 'ff') &&
                          entry.definitionType === 'english_gloss' && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                            English gloss only
                          </span>
                        )}
                        {entry.sourceLang === 'ff' && entry.definitionType === 'french_gloss' && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                            French gloss (FR)
                          </span>
                        )}
                        {(entry.sourceLang === 'fr' || entry.sourceLang === 'ff') && entry.genderOrClass && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {entry.genderOrClass}
                          </span>
                        )}
                        {entry.sourceLang === 'fr' && entry.verbGroup && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
                            {entry.verbGroup}
                          </span>
                        )}
                        {entry.sourceLang === 'zh' && entry.entryKind && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88] capitalize">
                            {entry.entryKind}
                          </span>
                        )}
                        {entry.sourceLang === 'zh' && entry.measureWords && entry.measureWords.length > 0 && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[#C47248] dark:text-[#E28D70]">
                            CL: {entry.measureWords.slice(0, 2).join(', ')}
                          </span>
                        )}
                        {(entry.sourceLang === 'ha' ||
                          entry.sourceLang === 'yo' ||
                          entry.sourceLang === 'ar' ||
                          entry.sourceLang === 'fr' ||
                          entry.sourceLang === 'ff' ||
                          entry.sourceLang === 'zh') &&
                          entry.hasConflict && (
                          <span className="text-[10px] font-medium text-[#C47248] dark:text-[#E28D70]">
                            · Review flagged
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <h3
                          className={`text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50 ${
                            entryMeta.direction === 'rtl'
                              ? 'font-arabic text-right'
                              : 'font-serif-editorial'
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
                          <span className="text-xs font-semibold text-[#345E4C] dark:text-[#7E9E88]">
                            {entry.pinyin}
                          </span>
                        )}
                        {entry.sourceLang === 'zh' && entry.bopomofo && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.bopomofo}
                          </span>
                        )}
                      </div>

                      <div className="mt-2 space-y-1.5">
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
                        {(entry.sourceLang === 'ha' ||
                          entry.sourceLang === 'yo' ||
                          entry.sourceLang === 'ar' ||
                          entry.sourceLang === 'fr' ||
                          entry.sourceLang === 'ff') &&
                          entry.isMonolingualSqlite &&
                          (entry.definitionType === 'english_gloss' ||
                            (entry.sourceLang === 'ff' && entry.definitionType === 'french_gloss')) && (
                            <p className="text-[11px] italic text-slate-500 dark:text-slate-400">
                              {entry.sourceLang === 'yo'
                                ? 'English translation only — verified Yoruba explanation unavailable.'
                                : entry.sourceLang === 'ar'
                                  ? 'English translation only — verified Arabic explanation unavailable.'
                                  : entry.sourceLang === 'fr'
                                    ? 'English translation only — verified French explanation unavailable.'
                                    : entry.sourceLang === 'ff'
                                      ? entry.definitionType === 'french_gloss'
                                        ? 'French gloss only (fr.wiktionary Peul) — AWAITING_EXTERNAL_REVIEW.'
                                        : 'English gloss only — verified Fulfulde explanation unavailable (AWAITING_EXTERNAL_REVIEW).'
                                      : 'English translation only — verified Hausa explanation unavailable.'}
                            </p>
                          )}
                      </div>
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

                  {/* Monolingual Metadata Footer (Forms, Synonyms, Detail Link) */}
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 dark:text-slate-400">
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
                      {entry.rootWord && (
                        <span>
                          Root:{' '}
                          <span dir="rtl" className="text-slate-800 dark:text-slate-200 font-semibold font-arabic">
                            {entry.rootWord}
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

                    <span className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium flex items-center gap-1 ms-auto">
                      <span>{copy.common.viewEntry}</span>
                      <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                    </span>
                  </div>
                </div>
              );
            })
          )}

          {/* MULTILINGUAL ENGINE RESULTS */}
          {dictionaryMode === 'multilingual' && multilingualResponse && multilingualResponse.results.length > 0 && (
            multilingualResponse.results.map((item) => {
              const { entry, senseMatches, isReverseLookup } = item;
              const isSaved = savedWordIds.includes(entry.id);
              const entrySourceMeta = LANGUAGES[entry.sourceLang];
              const primaryMatch = senseMatches[0];
              const rel = primaryMatch?.relationship;
              const relTargetMeta = rel ? LANGUAGES[rel.targetLang] : LANGUAGES[targetLang];

              return (
                <div
                  key={entry.id}
                  onClick={() => onSelectWord(entry)}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#15231D] border border-slate-200/90 dark:border-slate-800 hover:border-[#204031] dark:hover:border-[#7E9E88] shadow-xs hover:shadow-md transition-all cursor-pointer group"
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
                          className={`text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50 ${
                            entrySourceMeta.direction === 'rtl'
                              ? 'font-arabic text-right'
                              : 'font-serif-editorial'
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

                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 line-clamp-2 leading-relaxed">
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

                  {/* Target Language Sense Translation Banner */}
                  {rel && (
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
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
                          {rel.transliteration && (
                            <span dir="ltr" className="font-normal font-mono text-slate-500 ms-1">
                              [{rel.transliteration}]
                            </span>
                          )}
                        </span>
                        {rel.contextualNote && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            — {rel.contextualNote}
                          </span>
                        )}
                      </div>

                      <span className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] font-medium flex items-center gap-1 shrink-0 group-hover:translate-x-0.5 transition-transform">
                        <span>{copy.common.viewEntry}</span>
                        <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* PAGINATED LOAD MORE FOR SQLITE PACKS */}
          {dictionaryMode === 'standard' &&
            (standardResponse?.engineSource === 'sqlite-en' ||
              standardResponse?.engineSource === 'sqlite-ha' ||
              standardResponse?.engineSource === 'sqlite-yo' ||
              standardResponse?.engineSource === 'sqlite-ar' ||
              standardResponse?.engineSource === 'sqlite-fr' ||
              standardResponse?.engineSource === 'sqlite-ff' ||
              standardResponse?.engineSource === 'sqlite-zh') &&
            standardResponse.hasMore && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  disabled={
                    isLoadingMoreEnglish ||
                    isLoadingMoreHausa ||
                    isLoadingMoreYoruba ||
                    isLoadingMoreArabic ||
                    isLoadingMoreFrench ||
                    isLoadingMoreFulfulde ||
                    isLoadingMoreChinese
                  }
                  onClick={
                    standardResponse?.engineSource === 'sqlite-en'
                      ? handleLoadMoreEnglish
                      : standardResponse?.engineSource === 'sqlite-ha'
                        ? handleLoadMoreHausa
                        : standardResponse?.engineSource === 'sqlite-yo'
                          ? handleLoadMoreYoruba
                          : standardResponse?.engineSource === 'sqlite-ar'
                            ? handleLoadMoreArabic
                            : standardResponse?.engineSource === 'sqlite-fr'
                              ? handleLoadMoreFrench
                              : standardResponse?.engineSource === 'sqlite-zh'
                                ? handleLoadMoreChinese
                                : handleLoadMoreFulfulde
                  }
                  className="px-5 py-2.5 rounded-xl bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-700 hover:border-[#204031] dark:hover:border-[#7E9E88] text-xs font-semibold text-[#204031] dark:text-[#7E9E88] shadow-xs cursor-pointer transition-all disabled:opacity-60"
                >
                  {isLoadingMoreEnglish ||
                  isLoadingMoreHausa ||
                  isLoadingMoreYoruba ||
                  isLoadingMoreArabic ||
                  isLoadingMoreFrench ||
                  isLoadingMoreFulfulde ||
                  isLoadingMoreChinese
                    ? 'Loading more entries...'
                    : `Load more (${standardResponse.results.length.toLocaleString()} of ${(standardResponse.totalCount || 0).toLocaleString()})`}
                </button>
              </div>
            )}

          {((isEnglishLoading && useEnglishSqlitePath) ||
            (isHausaLoading && useHausaSqlitePath) ||
            (isYorubaLoading && useYorubaSqlitePath) ||
            (isArabicLoading && useArabicSqlitePath) ||
            (isFrenchLoading && useFrenchSqlitePath) ||
            (isFulfuldeLoading && useFulfuldeSqlitePath) ||
            (isChineseLoading && useChineseSqlitePath)) &&
            activeCount === 0 && (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {useHausaSqlitePath
                ? 'Querying offline Hausa dictionary...'
                : useYorubaSqlitePath
                  ? 'Querying offline Yoruba dictionary...'
                  : useArabicSqlitePath
                    ? 'Querying offline Arabic dictionary...'
                    : useFrenchSqlitePath
                      ? 'Querying offline French dictionary...'
                      : useFulfuldeSqlitePath
                        ? 'Querying offline Fulfulde dictionary...'
                        : useChineseSqlitePath
                          ? 'Querying offline Chinese dictionary...'
                          : 'Querying offline English dictionary...'}
            </div>
          )}

          {/* EMPTY / FAILURE STATE */}
          {!isEnglishLoading &&
            !isHausaLoading &&
            !isYorubaLoading &&
            !isArabicLoading &&
            !isFrenchLoading &&
            !isFulfuldeLoading &&
            !isChineseLoading &&
            activeCount === 0 && (
            <div className="py-12 px-4 text-center rounded-2xl bg-white dark:bg-[#15231D] border border-dashed border-slate-200 dark:border-slate-800 space-y-3">
              {activeStatus === 'language_not_installed' || activeStatus === 'error' ? (
                <AlertCircle className="w-8 h-8 text-[#C47248] mx-auto" />
              ) : (
                <Search className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              )}

              <div>
                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {localizedStatus.title}
                </h4>

                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1 leading-relaxed">
                  {activeStatus === 'language_not_installed' &&
                  (sourceLang === 'en' ||
                    sourceLang === 'ha' ||
                    sourceLang === 'yo' ||
                    sourceLang === 'ar' ||
                    sourceLang === 'fr' ||
                    sourceLang === 'ff' ||
                    sourceLang === 'zh') &&
                  standardResponse?.message
                    ? standardResponse.message
                    : activeStatus === 'error' && standardResponse?.message
                      ? standardResponse.message
                      : localizedStatus.desc}
                </p>
              </div>

              {activeStatus === 'language_not_installed' && (
                <button
                  type="button"
                  onClick={onNavigateToLibrary}
                  className="px-4 py-2 rounded-xl bg-[#1B382B] text-white text-xs font-semibold cursor-pointer hover:bg-[#142A20] transition-all"
                >
                  {sourceLang === 'en' && englishPackService.isNativeAndroid()
                    ? `Install English Pack (${(ENGLISH_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                    : sourceLang === 'ha' && hausaPackService.isNativeAndroid()
                      ? `Install Hausa Pack`
                      : sourceLang === 'yo' && yorubaPackService.isNativeAndroid()
                        ? `Install Yoruba Pack`
                        : sourceLang === 'ar' && arabicPackService.isNativeAndroid()
                          ? `Install Arabic Pack (${(ARABIC_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                          : sourceLang === 'fr' && frenchPackService.isNativeAndroid()
                            ? `Install French Pack (${(FRENCH_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                            : sourceLang === 'ff' && fulfuldePackService.isNativeAndroid()
                              ? `Install Fulfulde Pack (${(FULFULDE_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2)} MB)`
                              : sourceLang === 'zh' && chinesePackService.isNativeAndroid()
                                ? `Install Chinese Pack (${(CHINESE_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                                : copy.statuses.openLanguageLibrary}
                </button>
              )}

              {activeStatus === 'error' &&
                (useEnglishSqlitePath ||
                  useHausaSqlitePath ||
                  useYorubaSqlitePath ||
                  useArabicSqlitePath ||
                  useFrenchSqlitePath ||
                  useFulfuldeSqlitePath ||
                  useChineseSqlitePath) && (
                <button
                  type="button"
                  onClick={() =>
                    useHausaSqlitePath
                      ? setHausaRetryTick((t) => t + 1)
                      : useYorubaSqlitePath
                        ? setYorubaRetryTick((t) => t + 1)
                        : useArabicSqlitePath
                          ? setArabicRetryTick((t) => t + 1)
                          : useFrenchSqlitePath
                            ? setFrenchRetryTick((t) => t + 1)
                            : useFulfuldeSqlitePath
                              ? setFulfuldeRetryTick((t) => t + 1)
                              : useChineseSqlitePath
                                ? setChineseRetryTick((t) => t + 1)
                                : setEnglishRetryTick((t) => t + 1)
                  }
                  className="px-4 py-2 rounded-xl bg-[#1B382B] text-white text-xs font-semibold cursor-pointer hover:bg-[#142A20] transition-all"
                >
                  Retry Query
                </button>
              )}

              {(activeStatus === 'invalid_pair' ||
                (activeStatus === 'no_translation' &&
                  multilingualResponse?.existsInStandardDictionary)) && (
                <button
                  type="button"
                  onClick={() => onSetDictionaryMode('standard')}
                  className="px-4 py-2 rounded-xl bg-[#1B382B] text-white text-xs font-semibold cursor-pointer hover:bg-[#142A20] transition-all"
                >
                  {formatText(copy.statuses.switchToStandardDict, { lang: sourceName })}
                </button>
              )}

              {crossLanguageMatch && (
                <div className="mt-3 p-3.5 rounded-xl bg-[#EEF4F0] dark:bg-[#182C22] border border-[#204031]/20 max-w-md mx-auto text-start flex items-center justify-between gap-3">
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
                      setQuery(crossLanguageMatch.entry.headword);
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
      </div>
    </div>
  );
};
