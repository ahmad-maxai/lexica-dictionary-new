import React, { useState, useEffect, useRef } from 'react';
import { LanguageCode, InstalledPack } from '../types/dictionary';
import {
  ALL_BACKUP_LANGUAGES,
  BACKUP_LANGUAGE_LABELS,
  exportOfflineBackup,
  getInstalledSqlitePackInventory,
  importOfflineBackup,
  inspectOfflineBackup,
  type BackupInspectSummary,
} from '../services/backupService';
import { LANGUAGE_LIST } from '../data/languages';
import { dictionaryDb } from '../services/dictionaryDatabase';
import { offlineLibraryService } from '../services/offlineLibraryService';
import { ENGLISH_PACK_MANIFEST, isEnglishSqliteIntegrationEnabled } from '../config/englishDictionaryConfig';
import {
  englishPackService,
  type EnglishPackStatus,
  type OfflineLibraryStatus,
  type PackInstallProgress,
} from '../services/englishPackService';
import {
  englishSqliteRepo,
  type EnglishBenchmarkReport,
} from '../services/englishSqliteRepository';
import { HAUSA_PACK_MANIFEST, isHausaSqliteIntegrationEnabled } from '../config/hausaDictionaryConfig';
import { hausaPackService, type HausaPackStatus } from '../services/hausaPackService';
import { hausaSqliteRepo, type HausaBenchmarkReport } from '../services/hausaSqliteRepository';
import { YORUBA_PACK_MANIFEST, isYorubaSqliteIntegrationEnabled } from '../config/yorubaDictionaryConfig';
import { yorubaPackService, type YorubaPackStatus } from '../services/yorubaPackService';
import {
  yorubaSqliteRepo,
  type YorubaBenchmarkReport,
  type YorubaInstalledStats,
} from '../services/yorubaSqliteRepository';
import { ARABIC_PACK_MANIFEST, isArabicSqliteIntegrationEnabled } from '../config/arabicDictionaryConfig';
import { arabicPackService, type ArabicPackStatus } from '../services/arabicPackService';
import {
  arabicSqliteRepo,
  type ArabicBenchmarkReport,
  type ArabicInstalledStats,
} from '../services/arabicSqliteRepository';
import { FRENCH_PACK_MANIFEST, isFrenchSqliteIntegrationEnabled } from '../config/frenchDictionaryConfig';
import { frenchPackService, type FrenchPackStatus } from '../services/frenchPackService';
import {
  frenchSqliteRepo,
  type FrenchBenchmarkReport,
  type FrenchInstalledStats,
} from '../services/frenchSqliteRepository';
import { FULFULDE_PACK_MANIFEST, isFulfuldeSqliteIntegrationEnabled } from '../config/fulfuldeDictionaryConfig';
import { fulfuldePackService, type FulfuldePackStatus } from '../services/fulfuldePackService';
import {
  fulfuldeSqliteRepo,
  type FulfuldeBenchmarkReport,
  type FulfuldeInstalledStats,
} from '../services/fulfuldeSqliteRepository';
import { CHINESE_PACK_MANIFEST, isChineseSqliteIntegrationEnabled } from '../config/chineseDictionaryConfig';
import { chinesePackService, type ChinesePackStatus } from '../services/chinesePackService';
import {
  chineseSqliteRepo,
  type ChineseBenchmarkReport,
  type ChineseInstalledStats,
} from '../services/chineseSqliteRepository';
import { HausaAttributionAndReviewModal } from './HausaAttributionAndReviewModal';
import { FirstLaunchLibraryModal } from './FirstLaunchLibraryModal';
import {
  getUiCopy,
  getContentCopy,
  formatText,
  getLangName,
} from '../i18n';
import {
  Layers,
  HardDriveDownload,
  CheckCircle2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Database,
  AlertCircle,
  Pause,
  ShieldCheck,
  Trash2,
  Gauge,
  Archive,
  Upload,
  Download,
  Scale,
  PackageOpen,
} from 'lucide-react';

interface LanguageLibraryScreenProps {
  interfaceLang: LanguageCode;
  installedPacks: Record<LanguageCode, InstalledPack>;
  onTogglePack: (code: LanguageCode) => void;
  onSetLanguages: (source: LanguageCode, target: LanguageCode) => void;
  onPreferencesUpdated?: () => void;
}

export const LanguageLibraryScreen: React.FC<LanguageLibraryScreenProps> = ({
  interfaceLang,
  installedPacks,
  onTogglePack,
  onPreferencesUpdated,
}) => {
  const [expandedLang, setExpandedLang] = useState<LanguageCode | null>('en');
  const [downloadingCode, setDownloadingCode] = useState<LanguageCode | null>(null);
  const [englishStatus, setEnglishStatus] = useState<EnglishPackStatus>(() =>
    englishPackService.getCachedStatus()
  );
  const [englishProgress, setEnglishProgress] = useState<PackInstallProgress>(() =>
    englishPackService.getCachedProgress()
  );
  const [englishActionError, setEnglishActionError] = useState<string | null>(null);
  const [englishVerifyMsg, setEnglishVerifyMsg] = useState<string | null>(null);
  const [benchmarkReport, setBenchmarkReport] = useState<EnglishBenchmarkReport | null>(null);
  const [isRunningBenchmark, setIsRunningBenchmark] = useState(false);

  const [hausaStatus, setHausaStatus] = useState<HausaPackStatus>(() =>
    hausaPackService.getCachedStatus()
  );
  const [hausaProgress, setHausaProgress] = useState<PackInstallProgress>(() =>
    hausaPackService.getCachedProgress()
  );
  const [hausaActionError, setHausaActionError] = useState<string | null>(null);
  const [hausaVerifyMsg, setHausaVerifyMsg] = useState<string | null>(null);
  const [hausaBenchmarkReport, setHausaBenchmarkReport] = useState<HausaBenchmarkReport | null>(null);
  const [isRunningHausaBenchmark, setIsRunningHausaBenchmark] = useState(false);
  const [isHausaExtendedBusy, setIsHausaExtendedBusy] = useState(false);

  const [yorubaStatus, setYorubaStatus] = useState<YorubaPackStatus>(() =>
    yorubaPackService.getCachedStatus()
  );
  const [yorubaProgress, setYorubaProgress] = useState<PackInstallProgress>(() =>
    yorubaPackService.getCachedProgress()
  );
  const [yorubaLiveStats, setYorubaLiveStats] = useState<YorubaInstalledStats | null>(null);
  const [yorubaActionError, setYorubaActionError] = useState<string | null>(null);
  const [yorubaVerifyMsg, setYorubaVerifyMsg] = useState<string | null>(null);
  const [yorubaBenchmarkReport, setYorubaBenchmarkReport] = useState<YorubaBenchmarkReport | null>(null);
  const [isRunningYorubaBenchmark, setIsRunningYorubaBenchmark] = useState(false);
  const [isYorubaExtendedBusy, setIsYorubaExtendedBusy] = useState(false);

  const [arabicStatus, setArabicStatus] = useState<ArabicPackStatus>(() =>
    arabicPackService.getCachedStatus()
  );
  const [arabicProgress, setArabicProgress] = useState<PackInstallProgress>(() =>
    arabicPackService.getCachedProgress()
  );
  const [arabicLiveStats, setArabicLiveStats] = useState<ArabicInstalledStats | null>(null);
  const [arabicActionError, setArabicActionError] = useState<string | null>(null);
  const [arabicVerifyMsg, setArabicVerifyMsg] = useState<string | null>(null);
  const [arabicBenchmarkReport, setArabicBenchmarkReport] = useState<ArabicBenchmarkReport | null>(null);
  const [isRunningArabicBenchmark, setIsRunningArabicBenchmark] = useState(false);
  const [isArabicExtendedBusy, setIsArabicExtendedBusy] = useState(false);

  const [frenchStatus, setFrenchStatus] = useState<FrenchPackStatus>(() =>
    frenchPackService.getCachedStatus()
  );
  const [frenchProgress, setFrenchProgress] = useState<PackInstallProgress>(() =>
    frenchPackService.getCachedProgress()
  );
  const [frenchLiveStats, setFrenchLiveStats] = useState<FrenchInstalledStats | null>(null);
  const [frenchActionError, setFrenchActionError] = useState<string | null>(null);
  const [frenchVerifyMsg, setFrenchVerifyMsg] = useState<string | null>(null);
  const [frenchBenchmarkReport, setFrenchBenchmarkReport] = useState<FrenchBenchmarkReport | null>(null);
  const [isRunningFrenchBenchmark, setIsRunningFrenchBenchmark] = useState(false);
  const [isFrenchExtendedBusy, setIsFrenchExtendedBusy] = useState(false);

  const [fulfuldeStatus, setFulfuldeStatus] = useState<FulfuldePackStatus>(() =>
    fulfuldePackService.getCachedStatus()
  );
  const [fulfuldeProgress, setFulfuldeProgress] = useState<PackInstallProgress>(() =>
    fulfuldePackService.getCachedProgress()
  );
  const [fulfuldeLiveStats, setFulfuldeLiveStats] = useState<FulfuldeInstalledStats | null>(null);
  const [fulfuldeActionError, setFulfuldeActionError] = useState<string | null>(null);
  const [fulfuldeVerifyMsg, setFulfuldeVerifyMsg] = useState<string | null>(null);
  const [fulfuldeBenchmarkReport, setFulfuldeBenchmarkReport] = useState<FulfuldeBenchmarkReport | null>(null);
  const [isRunningFulfuldeBenchmark, setIsRunningFulfuldeBenchmark] = useState(false);
  const [isFulfuldeExtendedBusy, setIsFulfuldeExtendedBusy] = useState(false);

  const [chineseStatus, setChineseStatus] = useState<ChinesePackStatus>(() =>
    chinesePackService.getCachedStatus()
  );
  const [chineseProgress, setChineseProgress] = useState<PackInstallProgress>(() =>
    chinesePackService.getCachedProgress()
  );
  const [chineseLiveStats, setChineseLiveStats] = useState<ChineseInstalledStats | null>(null);
  const [chineseActionError, setChineseActionError] = useState<string | null>(null);
  const [chineseVerifyMsg, setChineseVerifyMsg] = useState<string | null>(null);
  const [chineseBenchmarkReport, setChineseBenchmarkReport] = useState<ChineseBenchmarkReport | null>(null);
  const [isRunningChineseBenchmark, setIsRunningChineseBenchmark] = useState(false);
  const [isChineseExtendedBusy, setIsChineseExtendedBusy] = useState(false);

  const [attributionModalState, setAttributionModalState] = useState<{
    lang: 'ha' | 'yo' | 'ar' | 'fr' | 'ff' | 'zh';
    tab: 'sources' | 'conflicts';
  } | null>(null);

  const [isBackupBusy, setIsBackupBusy] = useState(false);
  const [backupStatusMsg, setBackupStatusMsg] = useState<string | null>(null);
  const [backupErrorMsg, setBackupErrorMsg] = useState<string | null>(null);
  const [needsConflictReplace, setNeedsConflictReplace] = useState(false);
  const [pendingWebBackupFile, setPendingWebBackupFile] = useState<File | null>(null);
  const [backupScope, setBackupScope] = useState<'full' | 'selective'>('full');
  const [backupSelectedLangs, setBackupSelectedLangs] = useState<LanguageCode[]>([...ALL_BACKUP_LANGUAGES]);
  const [backupIncludeExtended, setBackupIncludeExtended] = useState(true);
  const [backupForceEmbedAll, setBackupForceEmbedAll] = useState(false);
  const [inspectedBackup, setInspectedBackup] = useState<BackupInspectSummary | null>(null);
  const [restoreSelectedLangs, setRestoreSelectedLangs] = useState<LanguageCode[]>([]);
  const [offlineLibraryStatus, setOfflineLibraryStatus] = useState<OfflineLibraryStatus>(() =>
    offlineLibraryService.getCachedStatus()
  );
  const [isLibraryModalOpen, setIsLibraryModalOpen] = useState(false);
  const [isImportingCompanion, setIsImportingCompanion] = useState(false);
  const [libraryActionMsg, setLibraryActionMsg] = useState<string | null>(null);
  const [libraryActionErr, setLibraryActionErr] = useState<string | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const inspectFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsubStatusEn = englishPackService.subscribeStatus(setEnglishStatus);
    const unsubProgressEn = englishPackService.subscribeProgress(setEnglishProgress);
    const unsubStatusHa = hausaPackService.subscribeStatus(setHausaStatus);
    const unsubProgressHa = hausaPackService.subscribeProgress(setHausaProgress);
    const unsubStatusYo = yorubaPackService.subscribeStatus(setYorubaStatus);
    const unsubProgressYo = yorubaPackService.subscribeProgress(setYorubaProgress);
    const unsubStatusAr = arabicPackService.subscribeStatus(setArabicStatus);
    const unsubProgressAr = arabicPackService.subscribeProgress(setArabicProgress);
    const unsubStatusFr = frenchPackService.subscribeStatus(setFrenchStatus);
    const unsubProgressFr = frenchPackService.subscribeProgress(setFrenchProgress);
    const unsubStatusFf = fulfuldePackService.subscribeStatus(setFulfuldeStatus);
    const unsubProgressFf = fulfuldePackService.subscribeProgress(setFulfuldeProgress);
    const unsubStatusZh = chinesePackService.subscribeStatus(setChineseStatus);
    const unsubProgressZh = chinesePackService.subscribeProgress(setChineseProgress);
    const unsubOfflineLib = offlineLibraryService.subscribeStatus(setOfflineLibraryStatus);
    void englishPackService.refreshStatus();
    void hausaPackService.refreshStatus();
    void yorubaPackService.refreshStatus();
    void arabicPackService.refreshStatus();
    void frenchPackService.refreshStatus();
    void fulfuldePackService.refreshStatus();
    void chinesePackService.refreshStatus();
    void offlineLibraryService.refreshStatus();
    return () => {
      unsubStatusEn();
      unsubProgressEn();
      unsubStatusHa();
      unsubProgressHa();
      unsubStatusYo();
      unsubProgressYo();
      unsubStatusAr();
      unsubProgressAr();
      unsubStatusFr();
      unsubProgressFr();
      unsubStatusFf();
      unsubProgressFf();
      unsubStatusZh();
      unsubProgressZh();
      unsubOfflineLib();
    };
  }, []);

  useEffect(() => {
    if (!yorubaStatus.installed || !yorubaSqliteRepo.isPackActive()) {
      setYorubaLiveStats(null);
      return;
    }
    let cancelled = false;
    yorubaSqliteRepo
      .getInstalledStats()
      .then((stats) => {
        if (!cancelled) setYorubaLiveStats(stats);
      })
      .catch(() => {
        if (!cancelled) setYorubaLiveStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [yorubaStatus.installed, yorubaStatus.extendedInstalled, yorubaStatus.dbPath]);

  useEffect(() => {
    if (!arabicStatus.installed || !arabicSqliteRepo.isPackActive()) {
      setArabicLiveStats(null);
      return;
    }
    let cancelled = false;
    arabicSqliteRepo
      .getInstalledStats()
      .then((stats) => {
        if (!cancelled) setArabicLiveStats(stats);
      })
      .catch(() => {
        if (!cancelled) setArabicLiveStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [arabicStatus.installed, arabicStatus.extendedInstalled, arabicStatus.dbPath]);

  useEffect(() => {
    if (!frenchStatus.installed || !frenchSqliteRepo.isPackActive()) {
      setFrenchLiveStats(null);
      return;
    }
    let cancelled = false;
    frenchSqliteRepo
      .getInstalledStats()
      .then((stats) => {
        if (!cancelled) setFrenchLiveStats(stats);
      })
      .catch(() => {
        if (!cancelled) setFrenchLiveStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [frenchStatus.installed, frenchStatus.extendedInstalled, frenchStatus.dbPath]);

  useEffect(() => {
    if (!fulfuldeStatus.installed || !fulfuldeSqliteRepo.isPackActive()) {
      setFulfuldeLiveStats(null);
      return;
    }
    let cancelled = false;
    fulfuldeSqliteRepo
      .getInstalledStats()
      .then((stats) => {
        if (!cancelled) setFulfuldeLiveStats(stats);
      })
      .catch(() => {
        if (!cancelled) setFulfuldeLiveStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [fulfuldeStatus.installed, fulfuldeStatus.extendedInstalled, fulfuldeStatus.dbPath]);

  useEffect(() => {
    if (!chineseStatus.installed || !chineseSqliteRepo.isPackActive()) {
      setChineseLiveStats(null);
      return;
    }
    let cancelled = false;
    chineseSqliteRepo
      .getInstalledStats()
      .then((stats) => {
        if (!cancelled) setChineseLiveStats(stats);
      })
      .catch(() => {
        if (!cancelled) setChineseLiveStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [chineseStatus.installed, chineseStatus.extendedInstalled, chineseStatus.dbPath]);

  const copy = getUiCopy(interfaceLang);
  const content = getContentCopy(interfaceLang);

  const liveStats = dictionaryDb.getLanguagePackStats();
  const sqliteEnEnabled = isEnglishSqliteIntegrationEnabled();
  const sqliteHaEnabled = isHausaSqliteIntegrationEnabled();
  const sqliteYoEnabled = isYorubaSqliteIntegrationEnabled();
  const sqliteArEnabled = isArabicSqliteIntegrationEnabled();
  const sqliteFrEnabled = isFrenchSqliteIntegrationEnabled();
  const sqliteFfEnabled = isFulfuldeSqliteIntegrationEnabled();
  const sqliteZhEnabled = isChineseSqliteIntegrationEnabled();
  const isNativeAndroid = englishPackService.isNativeAndroid();
  const useSqliteEnglishCard = sqliteEnEnabled && (isNativeAndroid || englishStatus.installed);
  const useSqliteHausaCard = sqliteHaEnabled && (isNativeAndroid || hausaStatus.installed);
  const useSqliteYorubaCard = sqliteYoEnabled && (isNativeAndroid || yorubaStatus.installed);
  const useSqliteArabicCard = sqliteArEnabled && (isNativeAndroid || arabicStatus.installed);
  const useSqliteFrenchCard = sqliteFrEnabled && (isNativeAndroid || frenchStatus.installed);
  const useSqliteFulfuldeCard = sqliteFfEnabled && (isNativeAndroid || fulfuldeStatus.installed);
  const useSqliteChineseCard = sqliteZhEnabled && (isNativeAndroid || chineseStatus.installed);
  const backupInventory = getInstalledSqlitePackInventory();

  const totalInstalledBytes = Object.values(liveStats).reduce((sum, stat) => {
    if (stat.code === 'en' && useSqliteEnglishCard) {
      return englishStatus.installed
        ? sum + (englishStatus.dbSizeBytes || ENGLISH_PACK_MANIFEST.uncompressedSizeBytes)
        : sum;
    }
    if (stat.code === 'ha' && useSqliteHausaCard) {
      return hausaStatus.installed
        ? sum + (hausaStatus.dbSizeBytes || HAUSA_PACK_MANIFEST.uncompressedSizeBytes)
        : sum;
    }
    if (stat.code === 'yo' && useSqliteYorubaCard) {
      return yorubaStatus.installed
        ? sum +
            (yorubaStatus.dbSizeBytes || YORUBA_PACK_MANIFEST.uncompressedSizeBytes) +
            (yorubaStatus.extendedInstalled ? yorubaStatus.extendedDbSizeBytes || 0 : 0)
        : sum;
    }
    if (stat.code === 'ar' && useSqliteArabicCard) {
      return arabicStatus.installed
        ? sum +
            (arabicStatus.dbSizeBytes || ARABIC_PACK_MANIFEST.uncompressedSizeBytes) +
            (arabicStatus.extendedInstalled ? arabicStatus.extendedDbSizeBytes || 0 : 0)
        : sum;
    }
    if (stat.code === 'fr' && useSqliteFrenchCard) {
      return frenchStatus.installed
        ? sum +
            (frenchStatus.dbSizeBytes || FRENCH_PACK_MANIFEST.uncompressedSizeBytes) +
            (frenchStatus.extendedInstalled ? frenchStatus.extendedDbSizeBytes || 0 : 0)
        : sum;
    }
    if (stat.code === 'ff' && useSqliteFulfuldeCard) {
      return fulfuldeStatus.installed
        ? sum +
            (fulfuldeStatus.dbSizeBytes || FULFULDE_PACK_MANIFEST.uncompressedSizeBytes) +
            (fulfuldeStatus.extendedInstalled ? fulfuldeStatus.extendedDbSizeBytes || 0 : 0)
        : sum;
    }
    return stat.isInstalled ? sum + stat.actualSizeBytes : sum;
  }, 0);
  const totalInstalledMb = totalInstalledBytes / (1024 * 1024);

  const installedCount = Object.values(liveStats).filter((s) => {
    if (s.code === 'en' && useSqliteEnglishCard) {
      return englishStatus.installed;
    }
    if (s.code === 'ha' && useSqliteHausaCard) {
      return hausaStatus.installed;
    }
    if (s.code === 'yo' && useSqliteYorubaCard) {
      return yorubaStatus.installed;
    }
    if (s.code === 'ar' && useSqliteArabicCard) {
      return arabicStatus.installed;
    }
    if (s.code === 'fr' && useSqliteFrenchCard) {
      return frenchStatus.installed;
    }
    if (s.code === 'ff' && useSqliteFulfuldeCard) {
      return fulfuldeStatus.installed;
    }
    return s.isInstalled;
  }).length;

  const totalActiveEntries = Object.values(liveStats).reduce((sum, s) => {
    if (s.code === 'en' && useSqliteEnglishCard) {
      return englishStatus.installed
        ? sum + (englishStatus.acceptedEntries || ENGLISH_PACK_MANIFEST.acceptedEntries)
        : sum;
    }
    if (s.code === 'ha' && useSqliteHausaCard) {
      return hausaStatus.installed
        ? sum + (hausaStatus.acceptedEntries || HAUSA_PACK_MANIFEST.acceptedEntries)
        : sum;
    }
    if (s.code === 'yo' && useSqliteYorubaCard) {
      return yorubaStatus.installed
        ? sum + (yorubaLiveStats?.acceptedEntries ?? yorubaStatus.acceptedEntries)
        : sum;
    }
    if (s.code === 'ar' && useSqliteArabicCard) {
      return arabicStatus.installed
        ? sum + (arabicLiveStats?.acceptedEntries ?? arabicStatus.acceptedEntries)
        : sum;
    }
    if (s.code === 'fr' && useSqliteFrenchCard) {
      return frenchStatus.installed
        ? sum + (frenchLiveStats?.acceptedEntries ?? frenchStatus.acceptedEntries)
        : sum;
    }
    if (s.code === 'ff' && useSqliteFulfuldeCard) {
      return fulfuldeStatus.installed
        ? sum + (fulfuldeLiveStats?.acceptedEntries ?? fulfuldeStatus.acceptedEntries)
        : sum;
    }
    return sum + s.loadedEntriesCount;
  }, 0);

  const handleImportCompanionArchive = async () => {
    setLibraryActionErr(null);
    setLibraryActionMsg(null);
    setIsImportingCompanion(true);
    try {
      const res = await offlineLibraryService.importCompanionArchive();
      setLibraryActionMsg(
        `Companion Offline Dictionary Archive v${res.libraryVersion} verified and imported (${res.importedPacksCount} compressed pack(s) ready offline).`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'LIBRARY_IMPORT_CANCELLED') {
        setLibraryActionErr(
          err instanceof Error ? err.message : 'Unable to import companion dictionary archive.'
        );
      }
    } finally {
      setIsImportingCompanion(false);
    }
  };

  const handleInstallOrResumeEnglish = async () => {
    setEnglishActionError(null);
    setEnglishVerifyMsg(null);
    setDownloadingCode('en');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('en', 'core')) {
        await offlineLibraryService.extractPack('en', 'core');
      } else {
        await englishPackService.installEnglishPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setEnglishActionError(
          err instanceof Error ? err.message : 'Unable to install offline English SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveEnglish = async () => {
    setEnglishActionError(null);
    setEnglishVerifyMsg(null);
    setBenchmarkReport(null);
    setDownloadingCode('en');
    try {
      await englishPackService.removeEnglishPack();
    } catch (err) {
      setEnglishActionError(err instanceof Error ? err.message : 'Unable to remove English pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyEnglish = async () => {
    setEnglishActionError(null);
    setEnglishVerifyMsg(null);
    try {
      const verified = await englishPackService.verifyInstalledPack();
      setEnglishVerifyMsg(
        `SQLite quick_check OK · ${(verified.acceptedEntries || ENGLISH_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setEnglishActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunEnglishBenchmark = async () => {
    setEnglishActionError(null);
    setIsRunningBenchmark(true);
    try {
      const report = await englishSqliteRepo.runBenchmark();
      setBenchmarkReport(report);
    } catch (err) {
      setEnglishActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningBenchmark(false);
    }
  };

  const handleInstallOrResumeHausa = async () => {
    setHausaActionError(null);
    setHausaVerifyMsg(null);
    setDownloadingCode('ha');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('ha', 'core')) {
        await offlineLibraryService.extractPack('ha', 'core');
      } else {
        await hausaPackService.installPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setHausaActionError(
          err instanceof Error ? err.message : 'Unable to install offline Hausa SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveHausa = async () => {
    setHausaActionError(null);
    setHausaVerifyMsg(null);
    setHausaBenchmarkReport(null);
    setDownloadingCode('ha');
    try {
      await hausaPackService.removePack();
    } catch (err) {
      setHausaActionError(err instanceof Error ? err.message : 'Unable to remove Hausa pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyHausa = async () => {
    setHausaActionError(null);
    setHausaVerifyMsg(null);
    try {
      const verified = await hausaPackService.verifyInstalledPack();
      setHausaVerifyMsg(
        `SQLite quick_check OK · ${(verified.acceptedEntries || HAUSA_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setHausaActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunHausaBenchmark = async () => {
    setHausaActionError(null);
    setIsRunningHausaBenchmark(true);
    try {
      const report = await hausaSqliteRepo.runBenchmark();
      setHausaBenchmarkReport(report);
    } catch (err) {
      setHausaActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningHausaBenchmark(false);
    }
  };

  const handleInstallHausaExtended = async () => {
    setHausaActionError(null);
    setHausaVerifyMsg(null);
    setIsHausaExtendedBusy(true);
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('ha', 'extended')) {
        await offlineLibraryService.extractPack('ha', 'extended');
      } else {
        await hausaPackService.installExtendedPack();
      }
      setHausaVerifyMsg('Hausa Extended Companion Pack installed (examples, multi-sense, etymology & conflicts ready).');
    } catch (err) {
      setHausaActionError(err instanceof Error ? err.message : 'Unable to install Hausa Extended pack.');
    } finally {
      setIsHausaExtendedBusy(false);
    }
  };

  const handleRemoveHausaExtended = async () => {
    setHausaActionError(null);
    setHausaVerifyMsg(null);
    setIsHausaExtendedBusy(true);
    try {
      await hausaPackService.removeExtendedPack();
      setHausaVerifyMsg('Hausa Extended Companion Pack removed. Hausa Core pack remains active.');
    } catch (err) {
      setHausaActionError(err instanceof Error ? err.message : 'Unable to remove Hausa Extended pack.');
    } finally {
      setIsHausaExtendedBusy(false);
    }
  };

  const handleVerifyHausaExtended = async () => {
    setHausaActionError(null);
    setHausaVerifyMsg(null);
    try {
      await hausaPackService.verifyExtendedPack();
      setHausaVerifyMsg('Hausa Extended Companion SQLite quick_check OK.');
    } catch (err) {
      setHausaActionError(err instanceof Error ? err.message : 'Extended verification failed.');
    }
  };

  const handleInstallOrResumeYoruba = async () => {
    setYorubaActionError(null);
    setYorubaVerifyMsg(null);
    setDownloadingCode('yo');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('yo', 'core')) {
        await offlineLibraryService.extractPack('yo', 'core');
      } else {
        await yorubaPackService.installPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setYorubaActionError(
          err instanceof Error ? err.message : 'Unable to install offline Yoruba SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveYoruba = async () => {
    setYorubaActionError(null);
    setYorubaVerifyMsg(null);
    setYorubaBenchmarkReport(null);
    setYorubaLiveStats(null);
    setDownloadingCode('yo');
    try {
      await yorubaPackService.removePack();
    } catch (err) {
      setYorubaActionError(err instanceof Error ? err.message : 'Unable to remove Yoruba pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyYoruba = async () => {
    setYorubaActionError(null);
    setYorubaVerifyMsg(null);
    try {
      const verified = await yorubaPackService.verifyInstalledPack();
      const live = yorubaSqliteRepo.isPackActive() ? await yorubaSqliteRepo.getInstalledStats() : null;
      if (live) setYorubaLiveStats(live);
      setYorubaVerifyMsg(
        `SQLite quick_check OK · ${(live?.acceptedEntries || verified.acceptedEntries || YORUBA_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setYorubaActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunYorubaBenchmark = async () => {
    setYorubaActionError(null);
    setIsRunningYorubaBenchmark(true);
    try {
      const report = await yorubaSqliteRepo.runBenchmark();
      setYorubaBenchmarkReport(report);
    } catch (err) {
      setYorubaActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningYorubaBenchmark(false);
    }
  };

  const handleInstallYorubaExtended = async () => {
    setYorubaActionError(null);
    setYorubaVerifyMsg(null);
    setIsYorubaExtendedBusy(true);
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('yo', 'extended')) {
        await offlineLibraryService.extractPack('yo', 'extended');
      } else {
        await yorubaPackService.installExtendedPack();
      }
      setYorubaVerifyMsg(
        'Yoruba Extended Companion Pack installed (multi-sense definitions, Tatoeba examples, etymology & conflicts ready).'
      );
    } catch (err) {
      setYorubaActionError(
        err instanceof Error ? err.message : 'Unable to install Yoruba Extended pack.'
      );
    } finally {
      setIsYorubaExtendedBusy(false);
    }
  };

  const handleRemoveYorubaExtended = async () => {
    setYorubaActionError(null);
    setYorubaVerifyMsg(null);
    setIsYorubaExtendedBusy(true);
    try {
      await yorubaPackService.removeExtendedPack();
      setYorubaVerifyMsg('Yoruba Extended Companion Pack removed. Yoruba Core pack remains active.');
    } catch (err) {
      setYorubaActionError(
        err instanceof Error ? err.message : 'Unable to remove Yoruba Extended pack.'
      );
    } finally {
      setIsYorubaExtendedBusy(false);
    }
  };

  const handleVerifyYorubaExtended = async () => {
    setYorubaActionError(null);
    setYorubaVerifyMsg(null);
    try {
      await yorubaPackService.verifyExtendedPack();
      setYorubaVerifyMsg('Yoruba Extended Companion SQLite quick_check OK.');
    } catch (err) {
      setYorubaActionError(err instanceof Error ? err.message : 'Extended verification failed.');
    }
  };

  const handleInstallOrResumeArabic = async () => {
    setArabicActionError(null);
    setArabicVerifyMsg(null);
    setDownloadingCode('ar');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('ar', 'core')) {
        await offlineLibraryService.extractPack('ar', 'core');
      } else {
        await arabicPackService.installPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setArabicActionError(
          err instanceof Error ? err.message : 'Unable to install offline Arabic SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveArabic = async () => {
    setArabicActionError(null);
    setArabicVerifyMsg(null);
    setArabicBenchmarkReport(null);
    setArabicLiveStats(null);
    setDownloadingCode('ar');
    try {
      await arabicPackService.removePack();
    } catch (err) {
      setArabicActionError(err instanceof Error ? err.message : 'Unable to remove Arabic pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyArabic = async () => {
    setArabicActionError(null);
    setArabicVerifyMsg(null);
    try {
      const verified = await arabicPackService.verifyInstalledPack();
      const live = arabicSqliteRepo.isPackActive() ? await arabicSqliteRepo.getInstalledStats() : null;
      if (live) setArabicLiveStats(live);
      setArabicVerifyMsg(
        `SQLite quick_check OK · ${(live?.acceptedEntries || verified.acceptedEntries || ARABIC_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setArabicActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunArabicBenchmark = async () => {
    setArabicActionError(null);
    setIsRunningArabicBenchmark(true);
    try {
      const report = await arabicSqliteRepo.runBenchmark();
      setArabicBenchmarkReport(report);
    } catch (err) {
      setArabicActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningArabicBenchmark(false);
    }
  };

  const handleInstallArabicExtended = async () => {
    setArabicActionError(null);
    setArabicVerifyMsg(null);
    setIsArabicExtendedBusy(true);
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('ar', 'extended')) {
        await offlineLibraryService.extractPack('ar', 'extended');
      } else {
        await arabicPackService.installExtendedPack();
      }
      setArabicVerifyMsg(
        'Arabic Extended Companion Pack installed (Semitic roots, additional senses, Tatoeba examples & conflict reviews ready).'
      );
    } catch (err) {
      setArabicActionError(
        err instanceof Error ? err.message : 'Unable to install Arabic Extended pack.'
      );
    } finally {
      setIsArabicExtendedBusy(false);
    }
  };

  const handleRemoveArabicExtended = async () => {
    setArabicActionError(null);
    setArabicVerifyMsg(null);
    setIsArabicExtendedBusy(true);
    try {
      await arabicPackService.removeExtendedPack();
      setArabicVerifyMsg('Arabic Extended Companion Pack removed. Arabic Core pack remains active.');
    } catch (err) {
      setArabicActionError(
        err instanceof Error ? err.message : 'Unable to remove Arabic Extended pack.'
      );
    } finally {
      setIsArabicExtendedBusy(false);
    }
  };

  const handleVerifyArabicExtended = async () => {
    setArabicActionError(null);
    setArabicVerifyMsg(null);
    try {
      await arabicPackService.verifyExtendedPack();
      setArabicVerifyMsg('Arabic Extended Companion SQLite quick_check OK.');
    } catch (err) {
      setArabicActionError(err instanceof Error ? err.message : 'Extended verification failed.');
    }
  };

  const handleInstallOrResumeFrench = async () => {
    setFrenchActionError(null);
    setFrenchVerifyMsg(null);
    setDownloadingCode('fr');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('fr', 'core')) {
        await offlineLibraryService.extractPack('fr', 'core');
      } else {
        await frenchPackService.installPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setFrenchActionError(
          err instanceof Error ? err.message : 'Unable to install offline French SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveFrench = async () => {
    setFrenchActionError(null);
    setFrenchVerifyMsg(null);
    setFrenchBenchmarkReport(null);
    setFrenchLiveStats(null);
    setDownloadingCode('fr');
    try {
      await frenchPackService.removePack();
    } catch (err) {
      setFrenchActionError(err instanceof Error ? err.message : 'Unable to remove French pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyFrench = async () => {
    setFrenchActionError(null);
    setFrenchVerifyMsg(null);
    try {
      const verified = await frenchPackService.verifyInstalledPack();
      const live = frenchSqliteRepo.isPackActive() ? await frenchSqliteRepo.getInstalledStats() : null;
      if (live) setFrenchLiveStats(live);
      setFrenchVerifyMsg(
        `SQLite quick_check OK · ${(live?.acceptedEntries || verified.acceptedEntries || FRENCH_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setFrenchActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunFrenchBenchmark = async () => {
    setFrenchActionError(null);
    setIsRunningFrenchBenchmark(true);
    try {
      const report = await frenchSqliteRepo.runBenchmark();
      setFrenchBenchmarkReport(report);
    } catch (err) {
      setFrenchActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningFrenchBenchmark(false);
    }
  };

  const handleInstallFrenchExtended = async () => {
    setFrenchActionError(null);
    setFrenchVerifyMsg(null);
    setIsFrenchExtendedBusy(true);
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('fr', 'extended')) {
        await offlineLibraryService.extractPack('fr', 'extended');
      } else {
        await frenchPackService.installExtendedPack();
      }
      setFrenchVerifyMsg(
        'French Extended Companion Pack installed (conjugation tables, multi-sense definitions, Tatoeba examples, etymology & conflict reviews ready).'
      );
    } catch (err) {
      setFrenchActionError(
        err instanceof Error ? err.message : 'Unable to install French Extended pack.'
      );
    } finally {
      setIsFrenchExtendedBusy(false);
    }
  };

  const handleRemoveFrenchExtended = async () => {
    setFrenchActionError(null);
    setFrenchVerifyMsg(null);
    setIsFrenchExtendedBusy(true);
    try {
      await frenchPackService.removeExtendedPack();
      setFrenchVerifyMsg('French Extended Companion Pack removed. French Core pack remains active.');
    } catch (err) {
      setFrenchActionError(
        err instanceof Error ? err.message : 'Unable to remove French Extended pack.'
      );
    } finally {
      setIsFrenchExtendedBusy(false);
    }
  };

  const handleVerifyFrenchExtended = async () => {
    setFrenchActionError(null);
    setFrenchVerifyMsg(null);
    try {
      await frenchPackService.verifyExtendedPack();
      setFrenchVerifyMsg('French Extended Companion SQLite quick_check OK.');
    } catch (err) {
      setFrenchActionError(err instanceof Error ? err.message : 'Extended verification failed.');
    }
  };

  const handleInstallOrResumeFulfulde = async () => {
    setFulfuldeActionError(null);
    setFulfuldeVerifyMsg(null);
    setDownloadingCode('ff');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('ff', 'core')) {
        await offlineLibraryService.extractPack('ff', 'core');
      } else {
        await fulfuldePackService.installPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setFulfuldeActionError(
          err instanceof Error ? err.message : 'Unable to install offline Fulfulde SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveFulfulde = async () => {
    setFulfuldeActionError(null);
    setFulfuldeVerifyMsg(null);
    setFulfuldeBenchmarkReport(null);
    setFulfuldeLiveStats(null);
    setDownloadingCode('ff');
    try {
      await fulfuldePackService.removePack();
    } catch (err) {
      setFulfuldeActionError(err instanceof Error ? err.message : 'Unable to remove Fulfulde pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyFulfulde = async () => {
    setFulfuldeActionError(null);
    setFulfuldeVerifyMsg(null);
    try {
      const verified = await fulfuldePackService.verifyInstalledPack();
      const live = fulfuldeSqliteRepo.isPackActive() ? await fulfuldeSqliteRepo.getInstalledStats() : null;
      if (live) setFulfuldeLiveStats(live);
      setFulfuldeVerifyMsg(
        `SQLite quick_check OK · ${(live?.acceptedEntries || verified.acceptedEntries || FULFULDE_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setFulfuldeActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunFulfuldeBenchmark = async () => {
    setFulfuldeActionError(null);
    setIsRunningFulfuldeBenchmark(true);
    try {
      const report = await fulfuldeSqliteRepo.runBenchmark();
      setFulfuldeBenchmarkReport(report);
    } catch (err) {
      setFulfuldeActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningFulfuldeBenchmark(false);
    }
  };

  const handleInstallFulfuldeExtended = async () => {
    setFulfuldeActionError(null);
    setFulfuldeVerifyMsg(null);
    setIsFulfuldeExtendedBusy(true);
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('ff', 'extended')) {
        await offlineLibraryService.extractPack('ff', 'extended');
      } else {
        await fulfuldePackService.installExtendedPack();
      }
      setFulfuldeVerifyMsg(
        'Fulfulde Extended Companion Pack installed (multi-sense definitions, Tatoeba examples, etymology & conflict review records ready).'
      );
    } catch (err) {
      setFulfuldeActionError(
        err instanceof Error ? err.message : 'Unable to install Fulfulde Extended pack.'
      );
    } finally {
      setIsFulfuldeExtendedBusy(false);
    }
  };

  const handleRemoveFulfuldeExtended = async () => {
    setFulfuldeActionError(null);
    setFulfuldeVerifyMsg(null);
    setIsFulfuldeExtendedBusy(true);
    try {
      await fulfuldePackService.removeExtendedPack();
      setFulfuldeVerifyMsg('Fulfulde Extended Companion Pack removed. Fulfulde Core pack remains active.');
    } catch (err) {
      setFulfuldeActionError(
        err instanceof Error ? err.message : 'Unable to remove Fulfulde Extended pack.'
      );
    } finally {
      setIsFulfuldeExtendedBusy(false);
    }
  };

  const handleVerifyFulfuldeExtended = async () => {
    setFulfuldeActionError(null);
    setFulfuldeVerifyMsg(null);
    try {
      await fulfuldePackService.verifyExtendedPack();
      setFulfuldeVerifyMsg('Fulfulde Extended Companion SQLite quick_check OK.');
    } catch (err) {
      setFulfuldeActionError(err instanceof Error ? err.message : 'Extended verification failed.');
    }
  };

  const handleInstallOrResumeChinese = async () => {
    setChineseActionError(null);
    setChineseVerifyMsg(null);
    setDownloadingCode('zh');
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('zh', 'core')) {
        await offlineLibraryService.extractPack('zh', 'core');
      } else {
        await chinesePackService.installPack();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'DOWNLOAD_CANCELLED' && code !== 'INSTALL_CANCELLED') {
        setChineseActionError(
          err instanceof Error ? err.message : 'Unable to install offline Chinese SQLite pack.'
        );
      }
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleRemoveChinese = async () => {
    setChineseActionError(null);
    setChineseVerifyMsg(null);
    setChineseBenchmarkReport(null);
    setChineseLiveStats(null);
    setDownloadingCode('zh');
    try {
      await chinesePackService.removePack();
    } catch (err) {
      setChineseActionError(err instanceof Error ? err.message : 'Unable to remove Chinese pack.');
    } finally {
      setDownloadingCode(null);
    }
  };

  const handleVerifyChinese = async () => {
    setChineseActionError(null);
    setChineseVerifyMsg(null);
    try {
      const verified = await chinesePackService.verifyInstalledPack();
      const live = chineseSqliteRepo.isPackActive() ? await chineseSqliteRepo.getInstalledStats() : null;
      if (live) setChineseLiveStats(live);
      setChineseVerifyMsg(
        `SQLite quick_check OK · ${(live?.acceptedEntries || verified.acceptedEntries || CHINESE_PACK_MANIFEST.acceptedEntries).toLocaleString()} entries verified.`
      );
    } catch (err) {
      setChineseActionError(err instanceof Error ? err.message : 'Integrity verification failed.');
    }
  };

  const handleRunChineseBenchmark = async () => {
    setChineseActionError(null);
    setIsRunningChineseBenchmark(true);
    try {
      const report = await chineseSqliteRepo.runBenchmark();
      setChineseBenchmarkReport(report);
    } catch (err) {
      setChineseActionError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setIsRunningChineseBenchmark(false);
    }
  };

  const handleInstallChineseExtended = async () => {
    setChineseActionError(null);
    setChineseVerifyMsg(null);
    setIsChineseExtendedBusy(true);
    try {
      if (englishPackService.isNativeAndroid() && offlineLibraryService.isLocallyAvailable('zh', 'extended')) {
        await offlineLibraryService.extractPack('zh', 'extended');
      } else {
        await chinesePackService.installExtendedPack();
      }
      setChineseVerifyMsg(
        'Chinese Extended Companion Pack installed (multi-sense definitions, Kaikki examples, etymologies, synonyms & conflict review records ready).'
      );
    } catch (err) {
      setChineseActionError(
        err instanceof Error ? err.message : 'Unable to install Chinese Extended pack.'
      );
    } finally {
      setIsChineseExtendedBusy(false);
    }
  };

  const handleRemoveChineseExtended = async () => {
    setChineseActionError(null);
    setChineseVerifyMsg(null);
    setIsChineseExtendedBusy(true);
    try {
      await chinesePackService.removeExtendedPack();
      setChineseVerifyMsg('Chinese Extended Companion Pack removed. Chinese Core pack remains active.');
    } catch (err) {
      setChineseActionError(
        err instanceof Error ? err.message : 'Unable to remove Chinese Extended pack.'
      );
    } finally {
      setIsChineseExtendedBusy(false);
    }
  };

  const handleVerifyChineseExtended = async () => {
    setChineseActionError(null);
    setChineseVerifyMsg(null);
    try {
      await chinesePackService.verifyExtendedPack();
      setChineseVerifyMsg('Chinese Extended Companion SQLite quick_check OK.');
    } catch (err) {
      setChineseActionError(err instanceof Error ? err.message : 'Extended verification failed.');
    }
  };

  const toggleBackupLang = (code: LanguageCode) => {
    setBackupSelectedLangs((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const toggleRestoreLang = (code: LanguageCode) => {
    setRestoreSelectedLangs((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleExportBackup = async () => {
    setBackupErrorMsg(null);
    setBackupStatusMsg(null);
    setNeedsConflictReplace(false);
    if (backupScope === 'selective' && backupSelectedLangs.length === 0) {
      setBackupErrorMsg('Select at least one language pack to include in a selective backup.');
      return;
    }
    setIsBackupBusy(true);
    try {
      const selected = backupScope === 'selective' ? backupSelectedLangs : undefined;
      const summary = await exportOfflineBackup({
        backupScope,
        selectedLanguages: selected,
        includeExtended: backupIncludeExtended,
        forceEmbedAll: backupForceEmbedAll,
        includeEnglishPack: backupScope === 'full' ? englishStatus.installed : backupSelectedLangs.includes('en'),
      });
      const totalMb = (summary.totalUncompressedBytes / (1024 * 1024)).toFixed(2);
      const savedMb = (summary.deduplicatedSavedBytes / (1024 * 1024)).toFixed(2);
      const langsLabel =
        summary.languageInventory.length > 0
          ? summary.languageInventory.map((c) => c.toUpperCase()).join(', ')
          : 'preferences only';
      const dedupDetail =
        summary.libraryRefPacksCount > 0
          ? ` · ${summary.libraryRefPacksCount} library-ref, ${summary.embeddedPacksCount} embedded (saved ${savedMb} MiB)`
          : '';
      const detailText =
        summary.packsCount > 0
          ? `${summary.packsCount} SQLite DB(s) (${totalMb} MiB) across [${langsLabel}]${dedupDetail}`
          : `state & preferences (${langsLabel})`;
      setBackupStatusMsg(
        `Universal backup v${summary.formatVersion} saved: ${detailText}. SHA-256 checksums recorded in manifest.`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'BACKUP_CANCELLED') {
        setBackupErrorMsg(err instanceof Error ? err.message : 'Failed to export offline backup.');
      }
    } finally {
      setIsBackupBusy(false);
    }
  };

  const runInspectBackup = async (webFile?: File) => {
    setBackupErrorMsg(null);
    setBackupStatusMsg(null);
    setIsBackupBusy(true);
    try {
      const info = await inspectOfflineBackup({ webFile });
      setInspectedBackup(info);
      setRestoreSelectedLangs([...info.languageInventory]);
      if (webFile) {
        setPendingWebBackupFile(webFile);
      }
      setBackupStatusMsg(
        `Inspected backup v${info.formatVersion} (${info.backupScope}): ${info.packsCount} SQLite DB(s) across [${info.languageInventory.map((c) => c.toUpperCase()).join(', ') || 'none'}].`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'BACKUP_CANCELLED') {
        setBackupErrorMsg(err instanceof Error ? err.message : 'Unable to inspect backup archive.');
      }
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleInspectBackupClick = () => {
    if (isNativeAndroid) {
      void runInspectBackup();
      return;
    }
    inspectFileInputRef.current?.click();
  };

  const handleWebInspectFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void runInspectBackup(file);
  };

  const runRestoreFromBackup = async (replaceExisting: boolean, webFile?: File) => {
    setBackupErrorMsg(null);
    setBackupStatusMsg(null);
    setIsBackupBusy(true);
    try {
      const restoreLangs =
        inspectedBackup &&
        restoreSelectedLangs.length > 0 &&
        restoreSelectedLangs.length < inspectedBackup.languageInventory.length
          ? restoreSelectedLangs
          : undefined;
      const summary = await importOfflineBackup({
        replaceExisting,
        restoreLanguages: restoreLangs,
        webFile,
      });
      setNeedsConflictReplace(false);
      setPendingWebBackupFile(null);
      setInspectedBackup(null);
      setRestoreSelectedLangs([]);
      onPreferencesUpdated?.();
      const restoredLangsLabel =
        summary.restoredLanguages.length > 0
          ? summary.restoredLanguages.map((c) => c.toUpperCase()).join(', ')
          : 'none';
      const sqliteDetail =
        summary.restoredSqlitePacksCount > 0
          ? `${summary.restoredSqlitePacksCount} SQLite DB(s) [${restoredLangsLabel}]`
          : `${summary.restoredPackCount} pack state(s)`;
      const missingDetail =
        summary.missingLibraryPacks && summary.missingLibraryPacks.length > 0
          ? ` · ${summary.missingLibraryPacks.length} library-ref pack(s) unavailable locally (${summary.missingLibraryPacks
              .map((m) => `${m.lang.toUpperCase()} ${m.packLayer}`)
              .join(', ')}) — import Companion Archive to restore them.`
          : '';
      setBackupStatusMsg(
        `Restored backup v${summary.formatVersion}: ${sqliteDetail}, ${summary.restoredSavedWordsCount} saved words, and ${summary.restoredCollectionsCount} collections offline.${missingDetail}`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'BACKUP_CANCELLED') {
        return;
      }
      if (code === 'BACKUP_DUPLICATE_PACK' || code === 'BACKUP_CONFLICT_EXISTS') {
        setNeedsConflictReplace(true);
        if (webFile) {
          setPendingWebBackupFile(webFile);
        }
      } else {
        setNeedsConflictReplace(false);
      }
      setBackupErrorMsg(err instanceof Error ? err.message : 'Failed to restore backup archive.');
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleRestoreBackupClick = () => {
    if (isNativeAndroid) {
      void runRestoreFromBackup(false);
      return;
    }
    backupFileInputRef.current?.click();
  };

  const handleWebBackupFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void runRestoreFromBackup(false, file);
  };

  const isBackupProgressStage =
    englishProgress.stage === 'exporting_backup' ||
    englishProgress.stage === 'reading_backup' ||
    englishProgress.stage === 'verifying_backup' ||
    englishProgress.stage === 'restoring_backup';

  const handleDownloadToggle = (code: LanguageCode) => {
    if (code === 'en' && useSqliteEnglishCard) {
      if (englishStatus.installed) {
        void handleRemoveEnglish();
      } else {
        void handleInstallOrResumeEnglish();
      }
      return;
    }
    if (code === 'ha' && useSqliteHausaCard) {
      if (hausaStatus.installed) {
        void handleRemoveHausa();
      } else {
        void handleInstallOrResumeHausa();
      }
      return;
    }
    if (code === 'yo' && useSqliteYorubaCard) {
      if (yorubaStatus.installed) {
        void handleRemoveYoruba();
      } else {
        void handleInstallOrResumeYoruba();
      }
      return;
    }
    if (code === 'ar' && useSqliteArabicCard) {
      if (arabicStatus.installed) {
        void handleRemoveArabic();
      } else {
        void handleInstallOrResumeArabic();
      }
      return;
    }
    if (code === 'fr' && useSqliteFrenchCard) {
      if (frenchStatus.installed) {
        void handleRemoveFrench();
      } else {
        void handleInstallOrResumeFrench();
      }
      return;
    }
    if (code === 'ff' && useSqliteFulfuldeCard) {
      if (fulfuldeStatus.installed) {
        void handleRemoveFulfulde();
      } else {
        void handleInstallOrResumeFulfulde();
      }
      return;
    }
    if (code === 'zh' && useSqliteChineseCard) {
      if (chineseStatus.installed) {
        void handleRemoveChinese();
      } else {
        void handleInstallOrResumeChinese();
      }
      return;
    }
    setDownloadingCode(code);
    setTimeout(() => {
      onTogglePack(code);
      setDownloadingCode(null);
    }, 250);
  };

  return (
    <div className="pb-24 sm:pb-16 text-slate-900 dark:text-slate-100 max-w-3xl mx-auto px-4 sm:px-6 pt-6 transition-colors">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold font-serif-editorial text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <Layers className="w-6 h-6 text-[#204031] dark:text-[#7E9E88]" />
            <span>{copy.library.title}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {copy.library.subtitle}
          </p>
        </div>

        {/* Real Storage & Record Summary */}
        <div className="flex items-center gap-2 bg-white dark:bg-[#15231D] px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs">
          <Database className="w-4 h-4 text-[#345E4C] dark:text-[#7E9E88]" />
          <div className="text-slate-700 dark:text-slate-300 tabular-nums">
            {formatText(copy.library.localDataSummary, {
              mb: totalInstalledMb.toFixed(2),
              entries: totalActiveEntries,
              active: installedCount,
            })}
          </div>
        </div>
      </div>

      {/* Offline Dictionary Library Banner */}
      <section className="mb-5 rounded-3xl bg-[#EEF4F0]/90 dark:bg-[#15231D] border border-[#204031]/20 dark:border-[#7E9E88]/25 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-[#204031] dark:text-[#7E9E88] flex items-center gap-2">
              <PackageOpen className="w-4 h-4" />
              <span>Offline Dictionary Library v{offlineLibraryStatus.libraryVersion}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {offlineLibraryStatus.bundledPacksCount} compressed pack(s) in APK
              {offlineLibraryStatus.companionPacksCount > 0
                ? ` · ${offlineLibraryStatus.companionPacksCount} imported from Companion Archive`
                : ' · Import Companion Archive (~212 MB) for Arabic, French & Chinese offline'}
              {offlineLibraryStatus.totalInstalledBytes > 0
                ? ` · ${(offlineLibraryStatus.totalInstalledBytes / (1024 * 1024)).toFixed(1)} MB unpacked`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsLibraryModalOpen(true)}
              className="h-9 px-3.5 rounded-xl bg-[#1B382B] hover:bg-[#142A20] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <PackageOpen className="w-3.5 h-3.5" />
              <span>Choose Dictionaries</span>
            </button>
            {isNativeAndroid && (
              <button
                type="button"
                disabled={isImportingCompanion || isBackupBusy}
                onClick={() => void handleImportCompanionArchive()}
                className="h-9 px-3.5 rounded-xl bg-white dark:bg-[#1F372C] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isImportingCompanion ? 'Importing...' : 'Import Companion Archive'}</span>
              </button>
            )}
          </div>
        </div>
        {libraryActionMsg && (
          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-200">
            {libraryActionMsg}
          </div>
        )}
        {libraryActionErr && (
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{libraryActionErr}</span>
          </div>
        )}
      </section>

      {/* Language Packs List */}
      <div className="space-y-4">
        {LANGUAGE_LIST.map((lang) => {
          const stat = liveStats[lang.code];
          const isEnglishSqliteCard = lang.code === 'en' && useSqliteEnglishCard;
          const isHausaSqliteCard = lang.code === 'ha' && useSqliteHausaCard;
          const isYorubaSqliteCard = lang.code === 'yo' && useSqliteYorubaCard;
          const isArabicSqliteCard = lang.code === 'ar' && useSqliteArabicCard;
          const isFrenchSqliteCard = lang.code === 'fr' && useSqliteFrenchCard;
          const isFulfuldeSqliteCard = lang.code === 'ff' && useSqliteFulfuldeCard;
          const isChineseSqliteCard = lang.code === 'zh' && useSqliteChineseCard;
          const pack = installedPacks[lang.code] || {
            code: lang.code,
            installed: stat.isInstalled,
            version: stat.datasetVersion,
            sizeMb: stat.actualSizeMb,
          };
          const isInstalled = isEnglishSqliteCard
            ? englishStatus.installed
            : isHausaSqliteCard
            ? hausaStatus.installed
            : isYorubaSqliteCard
            ? yorubaStatus.installed
            : isArabicSqliteCard
            ? arabicStatus.installed
            : isFrenchSqliteCard
            ? frenchStatus.installed
            : isFulfuldeSqliteCard
            ? fulfuldeStatus.installed
            : isChineseSqliteCard
            ? chineseStatus.installed
            : stat.isInstalled;
          const displayVersion = isEnglishSqliteCard
            ? englishStatus.datasetVersion || ENGLISH_PACK_MANIFEST.packVersion
            : isHausaSqliteCard
            ? hausaStatus.datasetVersion || HAUSA_PACK_MANIFEST.packVersion
            : isYorubaSqliteCard
            ? yorubaStatus.datasetVersion || YORUBA_PACK_MANIFEST.packVersion
            : isArabicSqliteCard
            ? arabicStatus.datasetVersion || ARABIC_PACK_MANIFEST.packVersion
            : isFrenchSqliteCard
            ? frenchStatus.datasetVersion || FRENCH_PACK_MANIFEST.packVersion
            : isFulfuldeSqliteCard
            ? fulfuldeStatus.datasetVersion || FULFULDE_PACK_MANIFEST.packVersion
            : isChineseSqliteCard
            ? chineseStatus.datasetVersion || CHINESE_PACK_MANIFEST.packVersion
            : pack.version;
          const isEnglishCoreLayer =
            isEnglishSqliteCard &&
            (englishStatus.packLayer !== 'full' || ENGLISH_PACK_MANIFEST.packLayer === 'core') &&
            !englishStatus.extendedInstalled;
          const yorubaManifestBilingualLinks =
            (YORUBA_PACK_MANIFEST.bilingualExplanationCount || 0) +
            (YORUBA_PACK_MANIFEST.englishGlossOnlyCount || 0);
          const arabicManifestBilingualLinks =
            (ARABIC_PACK_MANIFEST.bilingualExplanationCount || 0) +
            (ARABIC_PACK_MANIFEST.englishGlossOnlyCount || 0);
          const frenchManifestBilingualLinks =
            (FRENCH_PACK_MANIFEST.bilingualExplanationCount || 0) +
            (FRENCH_PACK_MANIFEST.englishGlossOnlyCount || 0);
          const fulfuldeManifestBilingualLinks =
            (FULFULDE_PACK_MANIFEST.bilingualExplanationCount || 0) +
            (FULFULDE_PACK_MANIFEST.englishGlossOnlyCount || 0) +
            (FULFULDE_PACK_MANIFEST.frenchGlossOnlyCount || 0);
          const displayEntries = isEnglishSqliteCard
            ? isInstalled
              ? englishStatus.acceptedEntries || ENGLISH_PACK_MANIFEST.acceptedEntries
              : ENGLISH_PACK_MANIFEST.acceptedEntries
            : isHausaSqliteCard
            ? isInstalled
              ? hausaStatus.acceptedEntries || HAUSA_PACK_MANIFEST.acceptedEntries
              : HAUSA_PACK_MANIFEST.acceptedEntries
            : isYorubaSqliteCard
            ? isInstalled
              ? yorubaLiveStats?.acceptedEntries ?? yorubaStatus.acceptedEntries
              : YORUBA_PACK_MANIFEST.acceptedEntries
            : isArabicSqliteCard
            ? isInstalled
              ? arabicLiveStats?.acceptedEntries ?? arabicStatus.acceptedEntries
              : ARABIC_PACK_MANIFEST.acceptedEntries
            : isFrenchSqliteCard
            ? isInstalled
              ? frenchLiveStats?.acceptedEntries ?? frenchStatus.acceptedEntries
              : FRENCH_PACK_MANIFEST.acceptedEntries
            : isFulfuldeSqliteCard
            ? isInstalled
              ? fulfuldeLiveStats?.acceptedEntries ?? fulfuldeStatus.acceptedEntries
              : FULFULDE_PACK_MANIFEST.acceptedEntries
            : isChineseSqliteCard
            ? isInstalled
              ? chineseLiveStats?.acceptedEntries ?? chineseStatus.acceptedEntries
              : CHINESE_PACK_MANIFEST.acceptedEntries
            : stat.loadedEntriesCount;
          const displaySenses = isEnglishSqliteCard
            ? isEnglishCoreLayer
              ? englishStatus.corePrimarySenses ||
                ENGLISH_PACK_MANIFEST.corePrimarySenses ||
                ENGLISH_PACK_MANIFEST.acceptedEntries
              : isInstalled
                ? englishStatus.totalSenses || ENGLISH_PACK_MANIFEST.totalSenses
                : ENGLISH_PACK_MANIFEST.totalSenses
            : isHausaSqliteCard
            ? isInstalled
              ? hausaStatus.totalSenses || HAUSA_PACK_MANIFEST.totalSenses
              : HAUSA_PACK_MANIFEST.totalSenses
            : isYorubaSqliteCard
            ? isInstalled
              ? yorubaLiveStats?.totalSenses ??
                (yorubaStatus.extendedInstalled
                  ? yorubaStatus.totalSenses || YORUBA_PACK_MANIFEST.totalSenses
                  : yorubaStatus.corePrimarySenses ||
                    yorubaStatus.totalSenses ||
                    YORUBA_PACK_MANIFEST.corePrimarySenses ||
                    YORUBA_PACK_MANIFEST.acceptedEntries)
              : YORUBA_PACK_MANIFEST.corePrimarySenses || YORUBA_PACK_MANIFEST.acceptedEntries
            : isArabicSqliteCard
            ? isInstalled
              ? arabicLiveStats?.totalSenses ??
                (arabicStatus.extendedInstalled
                  ? arabicStatus.totalSenses || ARABIC_PACK_MANIFEST.totalSenses
                  : arabicStatus.corePrimarySenses ||
                    arabicStatus.totalSenses ||
                    ARABIC_PACK_MANIFEST.corePrimarySenses ||
                    ARABIC_PACK_MANIFEST.acceptedEntries)
              : ARABIC_PACK_MANIFEST.corePrimarySenses || ARABIC_PACK_MANIFEST.acceptedEntries
            : isFrenchSqliteCard
            ? isInstalled
              ? frenchLiveStats?.totalSenses ??
                (frenchStatus.extendedInstalled
                  ? frenchStatus.totalSenses || FRENCH_PACK_MANIFEST.totalSenses
                  : frenchStatus.corePrimarySenses ||
                    frenchStatus.totalSenses ||
                    FRENCH_PACK_MANIFEST.corePrimarySenses ||
                    FRENCH_PACK_MANIFEST.acceptedEntries)
              : FRENCH_PACK_MANIFEST.corePrimarySenses || FRENCH_PACK_MANIFEST.acceptedEntries
            : isFulfuldeSqliteCard
            ? isInstalled
              ? fulfuldeLiveStats?.totalSenses ??
                (fulfuldeStatus.extendedInstalled
                  ? fulfuldeStatus.totalSenses || FULFULDE_PACK_MANIFEST.totalSenses
                  : fulfuldeStatus.corePrimarySenses ||
                    fulfuldeStatus.totalSenses ||
                    FULFULDE_PACK_MANIFEST.corePrimarySenses ||
                    FULFULDE_PACK_MANIFEST.acceptedEntries)
              : FULFULDE_PACK_MANIFEST.corePrimarySenses || FULFULDE_PACK_MANIFEST.acceptedEntries
            : isChineseSqliteCard
            ? isInstalled
              ? chineseLiveStats?.totalSenses ??
                (chineseStatus.extendedInstalled
                  ? chineseStatus.totalSenses || CHINESE_PACK_MANIFEST.totalSenses
                  : chineseStatus.corePrimarySenses ||
                    chineseStatus.totalSenses ||
                    CHINESE_PACK_MANIFEST.corePrimarySenses ||
                    CHINESE_PACK_MANIFEST.acceptedEntries)
              : CHINESE_PACK_MANIFEST.corePrimarySenses || CHINESE_PACK_MANIFEST.acceptedEntries
            : stat.sensesCount;
          const displayTranslationLinks = isYorubaSqliteCard
            ? isInstalled
              ? yorubaLiveStats?.bilingualLinksCount ?? yorubaManifestBilingualLinks
              : yorubaManifestBilingualLinks
            : isArabicSqliteCard
            ? isInstalled && arabicLiveStats
              ? arabicLiveStats.bilingualExplanationCount + arabicLiveStats.englishGlossOnlyCount
              : arabicManifestBilingualLinks
            : isFrenchSqliteCard
            ? isInstalled && frenchLiveStats
              ? frenchLiveStats.bilingualExplanationCount + frenchLiveStats.englishGlossOnlyCount
              : frenchManifestBilingualLinks
            : isFulfuldeSqliteCard
            ? isInstalled && fulfuldeLiveStats
              ? fulfuldeLiveStats.bilingualExplanationCount +
                fulfuldeLiveStats.englishGlossOnlyCount +
                fulfuldeLiveStats.frenchGlossOnlyCount
              : fulfuldeManifestBilingualLinks
            : isChineseSqliteCard
            ? isInstalled && chineseLiveStats
              ? chineseLiveStats.acceptedEntries
              : CHINESE_PACK_MANIFEST.acceptedEntries
            : stat.translationRelationshipsCount;

          const isExpanded = expandedLang === lang.code;
          const isDownloading =
            downloadingCode === lang.code ||
            (isEnglishSqliteCard && englishStatus.inProgress) ||
            (isHausaSqliteCard && hausaStatus.inProgress) ||
            (isYorubaSqliteCard && yorubaStatus.inProgress) ||
            (isArabicSqliteCard && arabicStatus.inProgress) ||
            (isFrenchSqliteCard && frenchStatus.inProgress) ||
            (isFulfuldeSqliteCard && fulfuldeStatus.inProgress) ||
            (isChineseSqliteCard && chineseStatus.inProgress);
          const kbSize = Math.round(stat.actualSizeBytes / 1024);
          const enCompressedMb = (ENGLISH_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const enUncompressedMb = (
            (isInstalled && englishStatus.dbSizeBytes
              ? englishStatus.dbSizeBytes
              : ENGLISH_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const haCompressedMb = (HAUSA_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const haUncompressedMb = (
            (isInstalled && hausaStatus.dbSizeBytes
              ? hausaStatus.dbSizeBytes
              : HAUSA_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const yoCompressedMb = (YORUBA_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const yoUncompressedMb = (
            (isInstalled && yorubaStatus.dbSizeBytes
              ? yorubaStatus.dbSizeBytes
              : YORUBA_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const arCompressedMb = (ARABIC_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const arUncompressedMb = (
            (isInstalled && arabicStatus.dbSizeBytes
              ? arabicStatus.dbSizeBytes
              : ARABIC_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const frCompressedMb = (FRENCH_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const frUncompressedMb = (
            (isInstalled && frenchStatus.dbSizeBytes
              ? frenchStatus.dbSizeBytes
              : FRENCH_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const ffCompressedMb = (FULFULDE_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const ffUncompressedMb = (
            (isInstalled && fulfuldeStatus.dbSizeBytes
              ? fulfuldeStatus.dbSizeBytes
              : FULFULDE_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const zhCompressedMb = (CHINESE_PACK_MANIFEST.compressedSizeBytes / (1024 * 1024)).toFixed(2);
          const zhUncompressedMb = (
            (isInstalled && chineseStatus.dbSizeBytes
              ? chineseStatus.dbSizeBytes
              : CHINESE_PACK_MANIFEST.uncompressedSizeBytes) /
            (1024 * 1024)
          ).toFixed(2);
          const hasPartialResume = isEnglishSqliteCard && !isInstalled && englishStatus.partialBytes > 0;

          return (
            <div
              key={lang.code}
              className={`rounded-3xl border transition-all overflow-hidden ${
                isInstalled
                  ? 'bg-white dark:bg-[#15231D] border-slate-200/90 dark:border-slate-800 shadow-xs'
                  : 'bg-slate-50/80 dark:bg-[#131F19]/80 border-dashed border-slate-200 dark:border-slate-800/80 opacity-90'
              }`}
            >
              {/* Main Pack Bar */}
              <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div
                  className="flex items-center gap-3.5 flex-1 min-w-[200px] cursor-pointer"
                  onClick={() => setExpandedLang(isExpanded ? null : lang.code)}
                >
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 font-bold text-sm shadow-xs"
                    style={{
                      backgroundColor: lang.accentColor,
                      color: '#FFFFFF',
                    }}
                  >
                    {lang.code.toUpperCase()}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                        {getLangName(lang.code, interfaceLang)}
                      </h3>
                      <span dir="ltr" className="text-xs font-mono text-slate-500">
                        v{displayVersion}
                      </span>
                    </div>

                    <div
                      className={`text-xs text-slate-600 dark:text-slate-400 truncate ${
                        lang.direction === 'rtl' ? 'font-arabic' : 'font-sans'
                      }`}
                    >
                      {lang.nativeScript} · {content.speakersCounts[lang.code] || lang.speakersCount}{' '}
                      {copy.library.speakersLabel}
                    </div>
                  </div>
                </div>

                {/* Status & Pack Actions */}
                <div className="flex items-center gap-2.5">
                  <div className="text-end hidden sm:block">
                    <div dir="ltr" className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                      {isEnglishSqliteCard
                        ? isInstalled
                          ? `${enUncompressedMb} MB offline`
                          : `${enCompressedMb} MB download · ${enUncompressedMb} MB offline`
                        : isHausaSqliteCard
                        ? isInstalled
                          ? `${haUncompressedMb} MB offline`
                          : `${haCompressedMb} MB download · ${haUncompressedMb} MB offline`
                        : isYorubaSqliteCard
                        ? isInstalled
                          ? `${yoUncompressedMb} MB offline`
                          : `${yoCompressedMb} MB download · ${yoUncompressedMb} MB offline`
                        : isArabicSqliteCard
                        ? isInstalled
                          ? `${arUncompressedMb} MB offline`
                          : `${arCompressedMb} MB download · ${arUncompressedMb} MB offline`
                        : isFrenchSqliteCard
                        ? isInstalled
                          ? `${frUncompressedMb} MB offline`
                          : `${frCompressedMb} MB download · ${frUncompressedMb} MB offline`
                        : isFulfuldeSqliteCard
                        ? isInstalled
                          ? `${ffUncompressedMb} MB offline`
                          : `${ffCompressedMb} MB download · ${ffUncompressedMb} MB offline`
                        : isChineseSqliteCard
                        ? isInstalled
                          ? `${zhUncompressedMb} MB offline`
                          : `${zhCompressedMb} MB download · ${zhUncompressedMb} MB offline`
                        : `${kbSize} KB (${stat.actualSizeMb.toFixed(2)} MB)`}
                    </div>
                    <div
                      className={`text-[11px] font-medium tabular-nums ${
                        isInstalled
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isInstalled
                        ? formatText(copy.library.entriesInline, {
                            entries: displayEntries.toLocaleString(),
                            senses: displaySenses.toLocaleString(),
                          })
                        : isEnglishSqliteCard
                          ? hasPartialResume
                            ? `Paused (${(englishStatus.partialBytes / (1024 * 1024)).toFixed(1)} MB saved)`
                            : copy.library.notInstalledStatus
                          : copy.library.notInstalledStatus}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isDownloading}
                    onClick={() => handleDownloadToggle(lang.code)}
                    className={`h-10 px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
                      isInstalled
                        ? 'bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88] hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600'
                        : 'bg-[#1B382B] text-white hover:bg-[#142A20]'
                    }`}
                  >
                    {isDownloading ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>{copy.library.updating}</span>
                      </>
                    ) : isInstalled ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{copy.library.installed}</span>
                      </>
                    ) : (
                      <>
                        <HardDriveDownload className="w-3.5 h-3.5" />
                        <span>
                          {hasPartialResume
                            ? `Resume (${enCompressedMb} MB)`
                            : isEnglishSqliteCard
                              ? `Install (${enCompressedMb} MB)`
                              : isHausaSqliteCard
                              ? `Install (${haCompressedMb} MB)`
                              : isYorubaSqliteCard
                              ? `Install (${yoCompressedMb} MB)`
                              : isArabicSqliteCard
                              ? `Install (${arCompressedMb} MB)`
                              : isFrenchSqliteCard
                              ? `Install (${frCompressedMb} MB)`
                              : isFulfuldeSqliteCard
                              ? `Install (${ffCompressedMb} MB)`
                              : isChineseSqliteCard
                              ? `Install (${zhCompressedMb} MB)`
                              : copy.library.installPack}
                        </span>
                      </>
                    )}
                  </button>

                  {isEnglishSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void englishPackService.pauseOrCancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Pause download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </button>
                  )}

                  {isHausaSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void hausaPackService.cancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Cancel download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  {isYorubaSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void yorubaPackService.cancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Cancel download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  {isArabicSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void arabicPackService.cancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Cancel download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  {isFrenchSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void frenchPackService.cancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Cancel download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  {isFulfuldeSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void fulfuldePackService.cancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Cancel download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  {isChineseSqliteCard && isDownloading && (
                    <button
                      type="button"
                      onClick={() => void chinesePackService.cancelInstall()}
                      className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Cancel download"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExpandedLang(isExpanded ? null : lang.code)}
                    className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* English SQLite Download / Extraction Progress & Error Strip */}
              {isEnglishSqliteCard && (isDownloading || englishActionError || englishStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{englishProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {englishProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, englishProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(englishProgress.processedBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                        {(englishProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB
                      </div>
                    </div>
                  )}

                  {(englishActionError || englishStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{englishActionError || englishStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeEnglish()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Hausa SQLite Download / Extraction Progress & Error Strip */}
              {isHausaSqliteCard && (isDownloading || hausaActionError || hausaStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{hausaProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {hausaProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, hausaProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(hausaProgress.processedBytes / 1024).toFixed(0)} KB /{' '}
                        {(hausaProgress.totalBytes / 1024).toFixed(0)} KB
                      </div>
                    </div>
                  )}

                  {(hausaActionError || hausaStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{hausaActionError || hausaStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeHausa()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Yoruba SQLite Download / Extraction Progress & Error Strip */}
              {isYorubaSqliteCard && (isDownloading || yorubaActionError || yorubaStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{yorubaProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {yorubaProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, yorubaProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(yorubaProgress.processedBytes / 1024).toFixed(0)} KB /{' '}
                        {(yorubaProgress.totalBytes / 1024).toFixed(0)} KB
                      </div>
                    </div>
                  )}

                  {(yorubaActionError || yorubaStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{yorubaActionError || yorubaStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeYoruba()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Arabic SQLite Download / Extraction Progress & Error Strip */}
              {isArabicSqliteCard && (isDownloading || arabicActionError || arabicStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{arabicProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {arabicProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, arabicProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(arabicProgress.processedBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                        {(arabicProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB
                      </div>
                    </div>
                  )}

                  {(arabicActionError || arabicStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{arabicActionError || arabicStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeArabic()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* French SQLite Download / Extraction Progress & Error Strip */}
              {isFrenchSqliteCard && (isDownloading || frenchActionError || frenchStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{frenchProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {frenchProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, frenchProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(frenchProgress.processedBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                        {(frenchProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB
                      </div>
                    </div>
                  )}

                  {(frenchActionError || frenchStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{frenchActionError || frenchStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeFrench()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Fulfulde SQLite Download / Extraction Progress & Error Strip */}
              {isFulfuldeSqliteCard && (isDownloading || fulfuldeActionError || fulfuldeStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{fulfuldeProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {fulfuldeProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, fulfuldeProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(fulfuldeProgress.processedBytes / (1024 * 1024)).toFixed(2)} MB /{' '}
                        {(fulfuldeProgress.totalBytes / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                  )}

                  {(fulfuldeActionError || fulfuldeStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{fulfuldeActionError || fulfuldeStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeFulfulde()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Chinese SQLite Download / Extraction Progress & Error Strip */}
              {isChineseSqliteCard && (isDownloading || chineseActionError || chineseStatus.error) && (
                <div className="px-5 pb-4 space-y-2">
                  {isDownloading && (
                    <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                        <span>{chineseProgress.message || copy.library.updating}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {chineseProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
                        <div
                          className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                          style={{ width: `${Math.max(4, Math.min(100, chineseProgress.percent))}%` }}
                        />
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {(chineseProgress.processedBytes / (1024 * 1024)).toFixed(2)} MB /{' '}
                        {(chineseProgress.totalBytes / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                  )}

                  {(chineseActionError || chineseStatus.error) && (
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <span>{chineseActionError || chineseStatus.error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleInstallOrResumeChinese()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Expanded Linguistic Specification */}
              {isExpanded && (
                <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-4 animate-in fade-in duration-200">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#172B22] border border-slate-200/60 dark:border-slate-800">
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {displayEntries.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-slate-500">{copy.library.entriesBox}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#172B22] border border-slate-200/60 dark:border-slate-800">
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {displaySenses.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-slate-500">{copy.library.wordSensesBox}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#172B22] border border-slate-200/60 dark:border-slate-800">
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {displayTranslationLinks.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-slate-500">{copy.library.translationLinksBox}</div>
                    </div>
                  </div>

                  {isEnglishSqliteCard && (
                    <div className="p-3.5 rounded-2xl bg-[#F4EFE6] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {ENGLISH_PACK_MANIFEST.attribution.sourceName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {ENGLISH_PACK_MANIFEST.attribution.license} · Pack v{ENGLISH_PACK_MANIFEST.packVersion} ·{' '}
                            {ENGLISH_PACK_MANIFEST.distinctHeadwords.toLocaleString()} headwords ·{' '}
                            {(ENGLISH_PACK_MANIFEST.totalWordForms || 134837).toLocaleString()} word forms
                          </div>
                        </div>
                        {englishStatus.availableBytes > 0 && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(englishStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      {ENGLISH_PACK_MANIFEST.extendedCompanion && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#101C16]/80 border border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            Optional Extended Enrichment ({(ENGLISH_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes / (1024 * 1024)).toFixed(2)} MB):
                          </span>{' '}
                          {englishStatus.extendedInstalled
                            ? 'Installed — secondary senses, examples & etymologies active.'
                            : 'Not installed (optional). Core offline dictionary remains complete for exact, prefix, inflection & definition search without downloading Extended data.'}
                        </div>
                      )}

                      {isInstalled && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleVerifyEnglish()}
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Verify SQLite</span>
                          </button>

                          <button
                            type="button"
                            disabled={isRunningBenchmark}
                            onClick={() => void handleRunEnglishBenchmark()}
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Gauge className="w-3.5 h-3.5" />
                            <span>{isRunningBenchmark ? 'Running Benchmark...' : 'Run Device Benchmark'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleRemoveEnglish()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        </div>
                      )}

                      {englishVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {englishVerifyMsg}
                        </div>
                      )}

                      {benchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Cold Open: {benchmarkReport.coldOpenMs} ms | Warm Open: {benchmarkReport.warmOpenMs} ms | FTS5: {benchmarkReport.fts5Supported ? 'YES' : 'NO'}</div>
                          <div>Prefix: {benchmarkReport.prefixSearchMs} ms | FTS5 Search: {benchmarkReport.fts5SearchMs} ms | Pagination: {benchmarkReport.paginatedSearchMs} ms</div>
                          <div>100-Query Loop: avg {benchmarkReport.repeated100QueriesAvgMs} ms | p95 {benchmarkReport.repeated100QueriesP95Ms} ms</div>
                          {benchmarkReport.memoryMetrics && (
                            <div>
                              Java Heap: {(benchmarkReport.memoryMetrics.javaHeapUsedBytes / (1024 * 1024)).toFixed(1)} MB | Native Heap: {(benchmarkReport.memoryMetrics.nativeHeapAllocatedBytes / (1024 * 1024)).toFixed(1)} MB
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {isHausaSqliteCard && (
                    <div className="p-3.5 rounded-2xl bg-[#F4EFE6] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            Hausa Schema v{HAUSA_PACK_MANIFEST.schemaVersion} Open-Source Pack (5 Sources)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {HAUSA_PACK_MANIFEST.attribution.license} · Pack v{HAUSA_PACK_MANIFEST.packVersion} ·{' '}
                            {HAUSA_PACK_MANIFEST.distinctHeadwords.toLocaleString()} headwords ·{' '}
                            {(
                              (HAUSA_PACK_MANIFEST.hausaMonolingualCount || 0) +
                              (HAUSA_PACK_MANIFEST.bilingualExplanationCount || 0)
                            ).toLocaleString()}{' '}
                            Hausa explanations · {HAUSA_PACK_MANIFEST.englishGlossOnlyCount?.toLocaleString()} EN gloss only
                          </div>
                        </div>
                        {hausaStatus.availableBytes > 0 && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(hausaStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      {HAUSA_PACK_MANIFEST.extendedCompanion && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#101C16]/80 border border-slate-200/70 dark:border-slate-800 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              Optional Extended Enrichment (
                              {(HAUSA_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(2)} MB download ·{' '}
                              {(HAUSA_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes / (1024 * 1024)).toFixed(2)} MB offline):
                            </span>{' '}
                            {hausaStatus.extendedInstalled
                              ? 'Installed — multi-sense definitions, Tatoeba examples, etymology, audio refs & conflict review data active.'
                              : 'Not installed (optional). Core dictionary remains usable standalone offline for Hausa/English definitions & Ajami search.'}
                          </div>

                          {isInstalled && (
                            <div className="flex flex-wrap items-center gap-2">
                              {!hausaStatus.extendedInstalled ? (
                                <button
                                  type="button"
                                  disabled={isHausaExtendedBusy || isDownloading}
                                  onClick={() => void handleInstallHausaExtended()}
                                  className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <HardDriveDownload className="w-3.5 h-3.5" />
                                  <span>
                                    {isHausaExtendedBusy
                                      ? 'Installing Extended...'
                                      : `Install Extended (${(
                                          HAUSA_PACK_MANIFEST.extendedCompanion.compressedSizeBytes /
                                          (1024 * 1024)
                                        ).toFixed(2)} MB)`}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyHausaExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Verify Extended</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isHausaExtendedBusy}
                                    onClick={() => void handleRemoveHausaExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove Extended Only</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isInstalled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleVerifyHausa()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verify Core</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRunningHausaBenchmark}
                              onClick={() => void handleRunHausaBenchmark()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>{isRunningHausaBenchmark ? 'Running Benchmark...' : 'Run Benchmark'}</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setAttributionModalState({ lang: 'ha', tab: 'sources' })}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>Licenses &amp; Conflict QA ({HAUSA_PACK_MANIFEST.conflictCount})</span>
                        </button>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveHausa()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        )}
                      </div>

                      {hausaVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {hausaVerifyMsg}
                        </div>
                      )}

                      {hausaBenchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Exact: {hausaBenchmarkReport.exactHeadwordMs} ms | Prefix: {hausaBenchmarkReport.prefixQueryMs} ms</div>
                          <div>FTS5: {hausaBenchmarkReport.ftsDefinitionMs} ms | Normalized: {hausaBenchmarkReport.normalizedQueryMs} ms</div>
                          <div>Entries verified: {hausaBenchmarkReport.totalEntriesVerified.toLocaleString()}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {isYorubaSqliteCard && (
                    <div className="p-3.5 rounded-2xl bg-[#F4EFE6] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            Yoruba Schema v{YORUBA_PACK_MANIFEST.schemaVersion} Open-Source Pack (4 Sources)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {YORUBA_PACK_MANIFEST.attribution.license} · Pack v{YORUBA_PACK_MANIFEST.packVersion} ·{' '}
                            {(yorubaLiveStats?.distinctHeadwords ?? YORUBA_PACK_MANIFEST.distinctHeadwords).toLocaleString()} headwords ·{' '}
                            {(
                              (yorubaLiveStats?.yorubaMonolingualCount ??
                                YORUBA_PACK_MANIFEST.yorubaMonolingualCount ??
                                0) +
                              (yorubaLiveStats?.bilingualExplanationCount ??
                                YORUBA_PACK_MANIFEST.bilingualExplanationCount ??
                                0)
                            ).toLocaleString()}{' '}
                            Yoruba explanations ·{' '}
                            {(
                              yorubaLiveStats?.englishGlossOnlyCount ??
                              YORUBA_PACK_MANIFEST.englishGlossOnlyCount ??
                              0
                            ).toLocaleString()}{' '}
                            EN gloss only
                          </div>
                        </div>
                        {yorubaStatus.availableBytes > 0 && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(yorubaStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      {YORUBA_PACK_MANIFEST.extendedCompanion && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#101C16]/80 border border-slate-200/70 dark:border-slate-800 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              Optional Extended Enrichment (
                              {(YORUBA_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(2)} MB download ·{' '}
                              {(YORUBA_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes / (1024 * 1024)).toFixed(2)} MB offline):
                            </span>{' '}
                            {yorubaStatus.extendedInstalled
                              ? `Installed — ${(yorubaLiveStats?.totalSenses ?? YORUBA_PACK_MANIFEST.totalSenses).toLocaleString()} total senses, Tatoeba examples, etymology & conflict review data active.`
                              : 'Not installed (optional). Core dictionary remains usable standalone offline with tonal exact and tone-insensitive search.'}
                          </div>

                          {isInstalled && (
                            <div className="flex flex-wrap items-center gap-2">
                              {!yorubaStatus.extendedInstalled ? (
                                <button
                                  type="button"
                                  disabled={isYorubaExtendedBusy || isDownloading}
                                  onClick={() => void handleInstallYorubaExtended()}
                                  className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <HardDriveDownload className="w-3.5 h-3.5" />
                                  <span>
                                    {isYorubaExtendedBusy
                                      ? 'Installing Extended...'
                                      : `Install Extended (${(
                                          YORUBA_PACK_MANIFEST.extendedCompanion.compressedSizeBytes /
                                          (1024 * 1024)
                                        ).toFixed(2)} MB)`}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyYorubaExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Verify Extended</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isYorubaExtendedBusy}
                                    onClick={() => void handleRemoveYorubaExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove Extended Only</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isInstalled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleVerifyYoruba()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verify Core</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRunningYorubaBenchmark}
                              onClick={() => void handleRunYorubaBenchmark()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>{isRunningYorubaBenchmark ? 'Running Benchmark...' : 'Run Benchmark'}</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setAttributionModalState({ lang: 'yo', tab: 'sources' })}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            Licenses &amp; Conflict QA ({yorubaLiveStats?.conflictCount ?? YORUBA_PACK_MANIFEST.conflictCount})
                          </span>
                        </button>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveYoruba()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        )}
                      </div>

                      {yorubaVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {yorubaVerifyMsg}
                        </div>
                      )}

                      {yorubaBenchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Exact: {yorubaBenchmarkReport.exactHeadwordMs} ms | Prefix: {yorubaBenchmarkReport.prefixQueryMs} ms</div>
                          <div>FTS5: {yorubaBenchmarkReport.ftsDefinitionMs} ms | Normalized: {yorubaBenchmarkReport.normalizedQueryMs} ms</div>
                          <div>Entries verified: {yorubaBenchmarkReport.totalEntriesVerified.toLocaleString()}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {isArabicSqliteCard && (
                    <div className="p-3.5 rounded-2xl bg-[#F4EFE6] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            Arabic Schema v{ARABIC_PACK_MANIFEST.schemaVersion} Open-Source Pack ({ARABIC_PACK_MANIFEST.sourceAttributions.length} Sources)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {ARABIC_PACK_MANIFEST.attribution.license} · Pack v{ARABIC_PACK_MANIFEST.packVersion} ·{' '}
                            {(arabicLiveStats?.distinctHeadwords ?? ARABIC_PACK_MANIFEST.distinctHeadwords).toLocaleString()} headwords ·{' '}
                            {(
                              (arabicLiveStats?.arabicMonolingualCount ??
                                ARABIC_PACK_MANIFEST.arabicMonolingualCount ??
                                0) +
                              (arabicLiveStats?.bilingualExplanationCount ??
                                ARABIC_PACK_MANIFEST.bilingualExplanationCount ??
                                0)
                            ).toLocaleString()}{' '}
                            Arabic explanations ·{' '}
                            {(
                              arabicLiveStats?.englishGlossOnlyCount ??
                              ARABIC_PACK_MANIFEST.englishGlossOnlyCount ??
                              0
                            ).toLocaleString()}{' '}
                            EN gloss only
                          </div>
                        </div>
                        {arabicStatus.availableBytes > 0 && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(arabicStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      {ARABIC_PACK_MANIFEST.extendedCompanion && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#101C16]/80 border border-slate-200/70 dark:border-slate-800 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              Optional Extended Enrichment (
                              {(ARABIC_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(2)} MB download ·{' '}
                              {(ARABIC_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes / (1024 * 1024)).toFixed(2)} MB offline):
                            </span>{' '}
                            {arabicStatus.extendedInstalled
                              ? `Installed — ${(arabicLiveStats?.totalSenses ?? ARABIC_PACK_MANIFEST.totalSenses).toLocaleString()} total senses, ${(arabicLiveStats?.distinctRoots || ARABIC_PACK_MANIFEST.distinctRoots).toLocaleString()} Semitic roots, Tatoeba usage examples & conflict review data active.`
                              : 'Not installed (optional). Core dictionary remains usable standalone offline for vocalized/unvocalized Arabic search, inflections & English reverse lookup.'}
                          </div>

                          {isInstalled && (
                            <div className="flex flex-wrap items-center gap-2">
                              {!arabicStatus.extendedInstalled ? (
                                <button
                                  type="button"
                                  disabled={isArabicExtendedBusy || isDownloading}
                                  onClick={() => void handleInstallArabicExtended()}
                                  className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <HardDriveDownload className="w-3.5 h-3.5" />
                                  <span>
                                    {isArabicExtendedBusy
                                      ? 'Installing Extended...'
                                      : `Install Extended (${(
                                          ARABIC_PACK_MANIFEST.extendedCompanion.compressedSizeBytes /
                                          (1024 * 1024)
                                        ).toFixed(2)} MB)`}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyArabicExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Verify Extended</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isArabicExtendedBusy}
                                    onClick={() => void handleRemoveArabicExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove Extended Only</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isInstalled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleVerifyArabic()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verify Core</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRunningArabicBenchmark}
                              onClick={() => void handleRunArabicBenchmark()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>{isRunningArabicBenchmark ? 'Running Benchmark...' : 'Run Benchmark'}</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setAttributionModalState({ lang: 'ar', tab: 'sources' })}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            Licenses &amp; Conflict QA ({arabicLiveStats?.conflictCount ?? ARABIC_PACK_MANIFEST.conflictCount})
                          </span>
                        </button>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveArabic()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        )}
                      </div>

                      {arabicVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {arabicVerifyMsg}
                        </div>
                      )}

                      {arabicBenchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Exact Vocalized: {arabicBenchmarkReport.exactVocalizedMs} ms | Unvocalized: {arabicBenchmarkReport.unvocalizedNormMs} ms</div>
                          <div>Root Query: {arabicBenchmarkReport.rootQueryMs} ms | EN Reverse: {arabicBenchmarkReport.englishReverseMs} ms</div>
                          <div>Entries verified: {arabicBenchmarkReport.totalEntriesVerified.toLocaleString()}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {isFrenchSqliteCard && (
                    <div className="p-3.5 rounded-2xl bg-[#F4EFE6] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            French Schema v{FRENCH_PACK_MANIFEST.schemaVersion} Open-Source Pack ({FRENCH_PACK_MANIFEST.sourceAttributions.length} Sources)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {FRENCH_PACK_MANIFEST.attribution.license} · Pack v{FRENCH_PACK_MANIFEST.packVersion} ·{' '}
                            {(frenchLiveStats?.distinctHeadwords ?? FRENCH_PACK_MANIFEST.distinctHeadwords).toLocaleString()} headwords ·{' '}
                            {(
                              (frenchLiveStats?.frenchMonolingualCount ??
                                FRENCH_PACK_MANIFEST.frenchMonolingualCount ??
                                0) +
                              (frenchLiveStats?.bilingualExplanationCount ??
                                FRENCH_PACK_MANIFEST.bilingualExplanationCount ??
                                0)
                            ).toLocaleString()}{' '}
                            French explanations ·{' '}
                            {(
                              frenchLiveStats?.englishGlossOnlyCount ??
                              FRENCH_PACK_MANIFEST.englishGlossOnlyCount ??
                              0
                            ).toLocaleString()}{' '}
                            EN gloss only
                          </div>
                        </div>
                        {frenchStatus.availableBytes > 0 && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(frenchStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      {FRENCH_PACK_MANIFEST.extendedCompanion && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#101C16]/80 border border-slate-200/70 dark:border-slate-800 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              Optional Extended Enrichment (
                              {(FRENCH_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(2)} MB download ·{' '}
                              {(FRENCH_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes / (1024 * 1024)).toFixed(2)} MB offline):
                            </span>{' '}
                            {frenchStatus.extendedInstalled
                              ? `Installed — ${(frenchLiveStats?.totalSenses ?? FRENCH_PACK_MANIFEST.totalSenses).toLocaleString()} total senses, conjugation tables, Tatoeba usage examples, etymologies & conflict review data active.`
                              : 'Not installed (optional). Core dictionary remains usable standalone offline for accented/flexible French search, inflections, conjugations & English reverse lookup.'}
                          </div>

                          {isInstalled && (
                            <div className="flex flex-wrap items-center gap-2">
                              {!frenchStatus.extendedInstalled ? (
                                <button
                                  type="button"
                                  disabled={isFrenchExtendedBusy || isDownloading}
                                  onClick={() => void handleInstallFrenchExtended()}
                                  className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <HardDriveDownload className="w-3.5 h-3.5" />
                                  <span>
                                    {isFrenchExtendedBusy
                                      ? 'Installing Extended...'
                                      : `Install Extended (${(
                                          FRENCH_PACK_MANIFEST.extendedCompanion.compressedSizeBytes /
                                          (1024 * 1024)
                                        ).toFixed(2)} MB)`}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyFrenchExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Verify Extended</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isFrenchExtendedBusy}
                                    onClick={() => void handleRemoveFrenchExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove Extended Only</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isInstalled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleVerifyFrench()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verify Core</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRunningFrenchBenchmark}
                              onClick={() => void handleRunFrenchBenchmark()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>{isRunningFrenchBenchmark ? 'Running Benchmark...' : 'Run Benchmark'}</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setAttributionModalState({ lang: 'fr', tab: 'sources' })}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            Licenses &amp; Conflict QA ({frenchLiveStats?.conflictCount ?? FRENCH_PACK_MANIFEST.conflictCount})
                          </span>
                        </button>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveFrench()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        )}
                      </div>

                      {frenchVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {frenchVerifyMsg}
                        </div>
                      )}

                      {frenchBenchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Exact Accented: {frenchBenchmarkReport.exactAccentedMs} ms | Flexible: {frenchBenchmarkReport.flexibleNormalizedMs} ms</div>
                          <div>Inflection/Conj: {frenchBenchmarkReport.inflectionConjugationMs} ms | EN Reverse: {frenchBenchmarkReport.englishReverseMs} ms</div>
                          <div>Entries verified: {frenchBenchmarkReport.totalEntriesVerified.toLocaleString()}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {isFulfuldeSqliteCard && (
                    <div className="p-3.5 rounded-2xl bg-[#F4EFE6] dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            Fulfulde Schema v{FULFULDE_PACK_MANIFEST.schemaVersion} Open-Source Pack ({FULFULDE_PACK_MANIFEST.sourceAttributions.length} Sources)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {FULFULDE_PACK_MANIFEST.attribution.license} · Pack v{FULFULDE_PACK_MANIFEST.packVersion} ·{' '}
                            {(fulfuldeLiveStats?.distinctHeadwords ?? FULFULDE_PACK_MANIFEST.distinctHeadwords).toLocaleString()} headwords ·{' '}
                            {FULFULDE_PACK_MANIFEST.entriesWithAdlamVariant.toLocaleString()} Adlam-paired ·{' '}
                            {(
                              fulfuldeLiveStats?.englishGlossOnlyCount ??
                              FULFULDE_PACK_MANIFEST.englishGlossOnlyCount
                            ).toLocaleString()}{' '}
                            EN gloss ·{' '}
                            {(
                              fulfuldeLiveStats?.frenchGlossOnlyCount ??
                              FULFULDE_PACK_MANIFEST.frenchGlossOnlyCount
                            ).toLocaleString()}{' '}
                            FR gloss · {FULFULDE_PACK_MANIFEST.externalHumanReviewStatus}
                          </div>
                        </div>
                        {fulfuldeStatus.availableBytes > 0 && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(fulfuldeStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      {FULFULDE_PACK_MANIFEST.extendedCompanion && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#101C16]/80 border border-slate-200/70 dark:border-slate-800 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              Optional Extended Enrichment (
                              {(FULFULDE_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(2)} MB download ·{' '}
                              {(FULFULDE_PACK_MANIFEST.extendedCompanion.uncompressedSizeBytes / (1024 * 1024)).toFixed(2)} MB offline):
                            </span>{' '}
                            {fulfuldeStatus.extendedInstalled
                              ? `Installed — ${(fulfuldeLiveStats?.totalSenses ?? FULFULDE_PACK_MANIFEST.totalSenses).toLocaleString()} total senses, Tatoeba Pulaar/Fulfulde usage examples, etymologies & conflict review data active.`
                              : 'Not installed (optional). Core dictionary remains usable standalone offline for hooked-letter & flexible ASCII Fulfulde search, Adlam script variants, noun classes & EN/FR gloss lookup.'}
                          </div>

                          {isInstalled && (
                            <div className="flex flex-wrap items-center gap-2">
                              {!fulfuldeStatus.extendedInstalled ? (
                                <button
                                  type="button"
                                  disabled={isFulfuldeExtendedBusy || isDownloading}
                                  onClick={() => void handleInstallFulfuldeExtended()}
                                  className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <HardDriveDownload className="w-3.5 h-3.5" />
                                  <span>
                                    {isFulfuldeExtendedBusy
                                      ? 'Installing Extended...'
                                      : `Install Extended (${(
                                          FULFULDE_PACK_MANIFEST.extendedCompanion.compressedSizeBytes /
                                          (1024 * 1024)
                                        ).toFixed(2)} MB)`}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyFulfuldeExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Verify Extended</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isFulfuldeExtendedBusy}
                                    onClick={() => void handleRemoveFulfuldeExtended()}
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove Extended Only</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isInstalled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleVerifyFulfulde()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verify Core</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRunningFulfuldeBenchmark}
                              onClick={() => void handleRunFulfuldeBenchmark()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>{isRunningFulfuldeBenchmark ? 'Running Benchmark...' : 'Run Benchmark'}</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setAttributionModalState({ lang: 'ff', tab: 'sources' })}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            Licenses &amp; Conflict QA ({fulfuldeLiveStats?.conflictCount ?? FULFULDE_PACK_MANIFEST.conflictCount})
                          </span>
                        </button>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveFulfulde()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        )}
                      </div>

                      {fulfuldeVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {fulfuldeVerifyMsg}
                        </div>
                      )}

                      {fulfuldeBenchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Exact Hooked: {fulfuldeBenchmarkReport.exactHookedMs} ms | Flexible: {fulfuldeBenchmarkReport.flexibleFoldedMs} ms</div>
                          <div>Variant/Form: {fulfuldeBenchmarkReport.variantFormMs} ms | EN Reverse: {fulfuldeBenchmarkReport.englishReverseMs} ms</div>
                          <div>Entries verified: {fulfuldeBenchmarkReport.totalEntriesVerified.toLocaleString()}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {isChineseSqliteCard && (
                    <div className="p-4 rounded-2xl bg-[#EEF4F0]/80 dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#204031] dark:text-[#7E9E88]">
                            Chinese Schema v{CHINESE_PACK_MANIFEST.schemaVersion} Open-Source Pack ({CHINESE_PACK_MANIFEST.sourceAttributions.length} Sources)
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                            {(chineseLiveStats?.distinctHeadwords ?? CHINESE_PACK_MANIFEST.distinctHeadwords).toLocaleString()} headwords ·{' '}
                            {(chineseLiveStats?.characterEntriesCount ?? CHINESE_PACK_MANIFEST.characterEntriesCount).toLocaleString()} chars ·{' '}
                            {(chineseLiveStats?.wordEntriesCount ?? CHINESE_PACK_MANIFEST.wordEntriesCount).toLocaleString()} words ·{' '}
                            {(chineseLiveStats?.expressionEntriesCount ?? CHINESE_PACK_MANIFEST.expressionEntriesCount).toLocaleString()} idioms/phrases
                          </div>
                        </div>
                        {chineseStatus.availableBytes > 0 && (
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Free storage: {(chineseStatus.availableBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                          </span>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-white/80 dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 space-y-2 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              Optional Extended Companion Pack ({(CHINESE_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(1)} MB download)
                            </div>
                            <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                              {chineseStatus.extendedInstalled
                                ? `Installed — ${(chineseLiveStats?.totalSenses ?? CHINESE_PACK_MANIFEST.totalSenses).toLocaleString()} total senses, Kaikki usage examples, etymologies, synonyms & conflict review records active.`
                                : 'Not installed (optional). Core dictionary works standalone offline for Simplified/Traditional Hanzi, Pinyin (toned/toneless/numbered), Bopomofo, measure words, segmentation & radical lookup.'}
                            </p>
                          </div>
                          {isInstalled && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!chineseStatus.extendedInstalled ? (
                                <button
                                  type="button"
                                  disabled={isChineseExtendedBusy || isDownloading}
                                  onClick={() => void handleInstallChineseExtended()}
                                  className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  {isChineseExtendedBusy
                                    ? 'Installing...'
                                    : `Install Extended (${(CHINESE_PACK_MANIFEST.extendedCompanion.compressedSizeBytes / (1024 * 1024)).toFixed(1)} MB)`}
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyChineseExtended()}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#EEF4F0] dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] cursor-pointer"
                                  >
                                    Verify Ext
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isChineseExtendedBusy}
                                    onClick={() => void handleRemoveChineseExtended()}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
                                  >
                                    Remove Ext
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isInstalled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleVerifyChinese()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Verify Integrity</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRunningChineseBenchmark}
                              onClick={() => void handleRunChineseBenchmark()}
                              className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>{isRunningChineseBenchmark ? 'Running Benchmark...' : 'Run Benchmark'}</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setAttributionModalState({ lang: 'zh', tab: 'sources' })}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F372C] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#204031] dark:text-[#7E9E88] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            Licenses &amp; Conflict QA ({(chineseLiveStats?.conflictCount ?? CHINESE_PACK_MANIFEST.conflictCount).toLocaleString()})
                          </span>
                        </button>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveChinese()}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer ms-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Pack</span>
                          </button>
                        )}
                      </div>

                      {chineseVerifyMsg && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {chineseVerifyMsg}
                        </div>
                      )}

                      {chineseBenchmarkReport && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#101C16] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono space-y-1 text-slate-700 dark:text-slate-300" dir="ltr">
                          <div>Simplified: {chineseBenchmarkReport.simplifiedLookupMs} ms | Traditional: {chineseBenchmarkReport.traditionalLookupMs} ms</div>
                          <div>Pinyin Toneless: {chineseBenchmarkReport.pinyinTonelessMs} ms | EN Reverse: {chineseBenchmarkReport.englishReverseMs} ms</div>
                          <div>Entries verified: {chineseBenchmarkReport.totalEntriesVerified.toLocaleString()}</div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#172B22] border border-slate-200/60 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {copy.library.culturalScopePrefix}{' '}
                    </span>
                    {content.culturalHeritage[lang.code] || lang.culturalHeritage}
                  </div>

                  {/* Dialect and Orthography Breakdown */}
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      {formatText(copy.library.dialectsHeader, { count: lang.dialects.length })}
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {lang.dialects.map((dialect) => (
                        <div
                          key={dialect.id}
                          className="p-3 rounded-xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2"
                        >
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {dialect.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {dialect.region}
                            </div>
                          </div>
                          {dialect.isStandard && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#204031] text-white">
                              {copy.common.standardBadge}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Special Linguistic Characters Supported */}
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      {copy.library.preservedChars}
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {lang.specialChars.map((ch, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono font-medium text-slate-800 dark:text-slate-200"
                        >
                          {ch}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Universal Offline Backup & Recovery v2 (All 7 Languages · Core & Extended) */}
      <section className="mt-6 rounded-3xl bg-white dark:bg-[#15231D] border border-slate-200/90 dark:border-slate-800 shadow-xs p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Archive className="w-4 h-4 text-[#204031] dark:text-[#7E9E88]" />
              <span>Universal Offline Backup &amp; Recovery</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Deduplicated streaming ZIP backup (v3) protecting every installed Core and Extended SQLite dictionary across all 7 languages plus saved words and collections. Packs matching your local offline library store lightweight verified references instead of duplicating database bytes. Backward-compatible with v1 and v2 backups.
            </p>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]">
            {isNativeAndroid ? '.lexicabackup v3 (Deduplicated SAF)' : '.lexicabackup.json v3'}
          </span>
        </div>

        {/* Backup Scope & Language Selector */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#172B22] border border-slate-200/70 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setBackupScope('full');
                  setBackupSelectedLangs([...ALL_BACKUP_LANGUAGES]);
                }}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                  backupScope === 'full'
                    ? 'bg-[#1B382B] text-white'
                    : 'bg-white dark:bg-[#101C16] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                Full Backup
              </button>
              <button
                type="button"
                onClick={() => setBackupScope('selective')}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                  backupScope === 'selective'
                    ? 'bg-[#1B382B] text-white'
                    : 'bg-white dark:bg-[#101C16] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                Selective Languages
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupIncludeExtended}
                  onChange={(e) => setBackupIncludeExtended(e.target.checked)}
                  className="rounded accent-[#1B382B]"
                />
                <span>Include Extended companion packs</span>
              </label>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupForceEmbedAll}
                  onChange={(e) => setBackupForceEmbedAll(e.target.checked)}
                  className="rounded accent-[#1B382B]"
                />
                <span>Force embed all DBs</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {backupInventory.map((item) => {
              const checked = backupScope === 'full' || backupSelectedLangs.includes(item.lang);
              const sizeMb =
                ((item.coreBytes + (backupIncludeExtended ? item.extendedBytes : 0)) / (1024 * 1024)).toFixed(1);
              return (
                <label
                  key={item.lang}
                  className={`p-2 rounded-xl border flex items-start gap-2 text-[11px] transition-colors ${
                    backupScope === 'selective' ? 'cursor-pointer' : ''
                  } ${
                    checked && item.coreInstalled
                      ? 'bg-white dark:bg-[#101C16] border-[#204031]/40 dark:border-[#7E9E88]/40'
                      : 'bg-white/60 dark:bg-[#101C16]/60 border-slate-200 dark:border-slate-800 opacity-80'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={backupScope === 'full'}
                    checked={checked}
                    onChange={() => toggleBackupLang(item.lang)}
                    className="mt-0.5 accent-[#1B382B]"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      {item.label}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {item.coreInstalled
                        ? `Core${item.extendedInstalled ? ' + Ext' : ''} · ${sizeMb} MB`
                        : 'Not installed'}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <input
          ref={backupFileInputRef}
          type="file"
          accept=".json,.lexicabackup.json,application/json"
          className="hidden"
          onChange={handleWebBackupFileSelected}
        />
        <input
          ref={inspectFileInputRef}
          type="file"
          accept=".json,.lexicabackup.json,application/json"
          className="hidden"
          onChange={handleWebInspectFileSelected}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isBackupBusy || englishStatus.inProgress}
            onClick={() => void handleExportBackup()}
            className="h-10 px-4 rounded-xl bg-[#1B382B] hover:bg-[#142A20] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {isBackupBusy
                ? 'Working...'
                : backupScope === 'selective'
                  ? `Export Selected (${backupSelectedLangs.length})`
                  : 'Export Full Backup'}
            </span>
          </button>

          <button
            type="button"
            disabled={isBackupBusy || englishStatus.inProgress}
            onClick={handleInspectBackupClick}
            className="h-10 px-4 rounded-xl bg-white dark:bg-[#1F372C] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Inspect Backup</span>
          </button>

          <button
            type="button"
            disabled={isBackupBusy || englishStatus.inProgress}
            onClick={handleRestoreBackupClick}
            className="h-10 px-4 rounded-xl bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88] border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Restore Backup</span>
          </button>
        </div>

        {/* Read-Only Manifest Inspection Preview & Selective Restore */}
        {inspectedBackup && (
          <div className="p-3.5 rounded-2xl bg-[#EEF4F0]/80 dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[#204031] dark:text-[#7E9E88]">
                Archive Manifest v{inspectedBackup.formatVersion} ({inspectedBackup.backupScope})
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {inspectedBackup.createdAtIso.slice(0, 19).replace('T', ' ')} ·{' '}
                {(inspectedBackup.totalUncompressedBytes / (1024 * 1024)).toFixed(2)} MiB
                {inspectedBackup.libraryRefPacksCount > 0
                  ? ` · ${inspectedBackup.libraryRefPacksCount} library-ref / ${inspectedBackup.embeddedPacksCount} embedded`
                  : ''}
              </span>
            </div>
            {inspectedBackup.languageInventory.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {inspectedBackup.languageInventory.map((code) => {
                  const packsForLang = inspectedBackup.packs.filter((p) => p.lang === code);
                  const checked = restoreSelectedLangs.includes(code);
                  return (
                    <label
                      key={code}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#101C16] border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 text-[11px] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRestoreLang(code)}
                        className="accent-[#1B382B]"
                      />
                      <span className="font-semibold">{BACKUP_LANGUAGE_LABELS[code] || code.toUpperCase()}</span>
                      {packsForLang.length > 0 && (
                        <span className="text-[10px] text-slate-500">
                          ({packsForLang.map((p) => p.packLayer).join('+')})
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isBackupBusy || (inspectedBackup.languageInventory.length > 0 && restoreSelectedLangs.length === 0)}
                onClick={() => void runRestoreFromBackup(false, pendingWebBackupFile || undefined)}
                className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Restore Selected ({restoreSelectedLangs.length || inspectedBackup.languageInventory.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectedBackup(null);
                  setRestoreSelectedLangs([]);
                  setPendingWebBackupFile(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#101C16] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {isBackupProgressStage && isBackupBusy && (
          <div className="p-3 rounded-2xl bg-[#EEF4F0] dark:bg-[#172B22] border border-[#204031]/20 dark:border-[#7E9E88]/30 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
              <span>{englishProgress.message}</span>
              <span dir="ltr" className="font-mono tabular-nums">
                {englishProgress.percent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white dark:bg-[#101C16] overflow-hidden">
              <div
                className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, englishProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {backupStatusMsg && (
          <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-200">
            {backupStatusMsg}
          </div>
        )}

        {backupErrorMsg && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-2 text-xs text-rose-800 dark:text-rose-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <span>{backupErrorMsg}</span>
            </div>
            {needsConflictReplace && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isBackupBusy}
                  onClick={() => void runRestoreFromBackup(true, pendingWebBackupFile || undefined)}
                  className="px-3 py-1.5 rounded-lg bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  Overwrite Existing &amp; Restore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNeedsConflictReplace(false);
                    setBackupErrorMsg(null);
                    setPendingWebBackupFile(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Keep Current
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <HausaAttributionAndReviewModal
        isOpen={attributionModalState !== null}
        onClose={() => setAttributionModalState(null)}
        initialTab={attributionModalState?.tab || 'sources'}
        language={attributionModalState?.lang || 'ha'}
      />

      <FirstLaunchLibraryModal
        isOpen={isLibraryModalOpen}
        onClose={() => setIsLibraryModalOpen(false)}
        onCompleted={() => onPreferencesUpdated?.()}
      />
    </div>
  );
};
