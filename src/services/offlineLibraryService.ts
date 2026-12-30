import bundledManifestJson from '../../dictionary-library/manifest.json';
import { LanguageCode } from '../types/dictionary';
import {
  englishPackService,
  EnglishPackInstallError,
  type LibraryBatchExtractResult,
  type LibraryExtractResult,
  type LibraryImportResult,
  type OfflineLibraryLanguage,
  type OfflineLibraryPack,
  type OfflineLibraryStatus,
} from './englishPackService';
import { hausaPackService } from './hausaPackService';
import { yorubaPackService } from './yorubaPackService';
import { fulfuldePackService } from './fulfuldePackService';
import { arabicPackService } from './arabicPackService';
import { frenchPackService } from './frenchPackService';
import { chinesePackService } from './chinesePackService';

const FIRST_LAUNCH_LIBRARY_KEY = 'lexica_first_launch_library_v1';

interface RawBundledLibraryManifest {
  format: string;
  manifestVersion: number;
  libraryVersion: string;
  distributionStrategy: OfflineLibraryStatus['distributionStrategy'];
  totals: OfflineLibraryStatus['totals'];
  unavailablePacks: OfflineLibraryStatus['unavailablePacks'];
  languages: OfflineLibraryLanguage[];
}

const BUNDLED_MANIFEST = bundledManifestJson as unknown as RawBundledLibraryManifest;

export interface RequestedLibraryPack {
  lang: LanguageCode;
  packLayer: 'core' | 'extended';
}

type LibraryStatusListener = (status: OfflineLibraryStatus) => void;

class OfflineLibraryService {
  private listeners = new Set<LibraryStatusListener>();
  private cachedStatus: OfflineLibraryStatus;

  constructor() {
    this.cachedStatus = this.buildWebFallbackStatus();
  }

  private buildWebFallbackStatus(): OfflineLibraryStatus {
    const languages: OfflineLibraryLanguage[] = (BUNDLED_MANIFEST.languages || []).map((lang) => {
      const enrichPack = (pack: OfflineLibraryPack | null): OfflineLibraryPack | null => {
        if (!pack) return null;
        const isBundled = pack.bundledInApk !== false;
        return {
          ...pack,
          localSource: isBundled ? 'bundled-apk' : 'unavailable',
          locallyAvailable: isBundled,
          installed: false,
          installedBytes: 0,
        };
      };
      return {
        ...lang,
        core: enrichPack(lang.core),
        extended: enrichPack(lang.extended),
      };
    });

    let totalLibraryPacks = 0;
    let bundledPacks = 0;
    let bundledCompressedBytes = 0;
    for (const l of languages) {
      for (const p of [l.core, l.extended]) {
        if (!p) continue;
        totalLibraryPacks += 1;
        if (p.locallyAvailable) {
          bundledPacks += 1;
          bundledCompressedBytes += Number(p.compressedSizeBytes || 0);
        }
      }
    }

    return {
      manifestLoaded: true,
      libraryVersion: BUNDLED_MANIFEST.libraryVersion || '1.1.0',
      hasCompanionLibrary: false,
      totalLibraryPacks,
      bundledPacksCount: bundledPacks,
      bundledCompressedBytes,
      isFullBundle: totalLibraryPacks > 0 && bundledPacks === totalLibraryPacks,
      companionPacksCount: 0,
      totalInstalledBytes: 0,
      totalLocalCompressedBytes: bundledCompressedBytes,
      availableStorageBytes: 0,
      languages,
      distributionStrategy: BUNDLED_MANIFEST.distributionStrategy,
      totals: BUNDLED_MANIFEST.totals,
      unavailablePacks: BUNDLED_MANIFEST.unavailablePacks || [],
    };
  }

  public getCachedStatus(): OfflineLibraryStatus {
    return this.cachedStatus;
  }

  public subscribeStatus(listener: LibraryStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.cachedStatus);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.cachedStatus;
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  public getStaticManifest(): RawBundledLibraryManifest {
    return BUNDLED_MANIFEST;
  }

  public getPackLocalInfo(
    lang: LanguageCode,
    layer: 'core' | 'extended'
  ): OfflineLibraryPack | null {
    const langEntry = this.cachedStatus.languages.find((l) => l.code === lang);
    if (!langEntry) return null;
    return layer === 'extended' ? langEntry.extended : langEntry.core;
  }

  public isLocallyAvailable(lang: LanguageCode, layer: 'core' | 'extended'): boolean {
    const pack = this.getPackLocalInfo(lang, layer);
    return Boolean(pack && pack.locallyAvailable);
  }

  public async refreshStatus(): Promise<OfflineLibraryStatus> {
    if (!englishPackService.isNativeAndroid()) {
      this.cachedStatus = this.buildWebFallbackStatus();
      this.emit();
      return this.cachedStatus;
    }

    try {
      const status = await englishPackService.getOfflineLibraryStatusNative();
      this.cachedStatus = status;
    } catch {
      this.cachedStatus = this.buildWebFallbackStatus();
    }
    this.emit();
    return this.cachedStatus;
  }

  public async importCompanionArchive(): Promise<LibraryImportResult> {
    if (!englishPackService.isNativeAndroid()) {
      throw new EnglishPackInstallError(
        'UNSUPPORTED_PLATFORM',
        'Companion Offline Dictionary Archive import is available on the Android app.'
      );
    }
    const result = await englishPackService.importLibraryArchiveNative();
    await this.refreshStatus();
    return result;
  }

  public async refreshLanguageStatus(lang: LanguageCode): Promise<void> {
    switch (lang) {
      case 'en':
        await englishPackService.refreshStatus();
        break;
      case 'ha':
        await hausaPackService.refreshStatus();
        break;
      case 'yo':
        await yorubaPackService.refreshStatus();
        break;
      case 'ff':
        await fulfuldePackService.refreshStatus();
        break;
      case 'ar':
        await arabicPackService.refreshStatus();
        break;
      case 'fr':
        await frenchPackService.refreshStatus();
        break;
      case 'zh':
        await chinesePackService.refreshStatus();
        break;
    }
  }

  public async refreshAllPackStatuses(): Promise<void> {
    await Promise.allSettled([
      englishPackService.refreshStatus(),
      hausaPackService.refreshStatus(),
      yorubaPackService.refreshStatus(),
      fulfuldePackService.refreshStatus(),
      arabicPackService.refreshStatus(),
      frenchPackService.refreshStatus(),
      chinesePackService.refreshStatus(),
      this.refreshStatus(),
    ]);
  }

  public async extractPack(
    lang: LanguageCode,
    packLayer: 'core' | 'extended'
  ): Promise<LibraryExtractResult> {
    if (!englishPackService.isNativeAndroid()) {
      throw new EnglishPackInstallError(
        'UNSUPPORTED_PLATFORM',
        'Local streaming extraction runs on Android devices.'
      );
    }
    const res = await englishPackService.extractLibraryPackNative({ lang, packLayer });
    await this.refreshLanguageStatus(lang);
    await this.refreshStatus();
    return res;
  }

  public async extractBatch(packs: RequestedLibraryPack[]): Promise<LibraryBatchExtractResult> {
    if (!englishPackService.isNativeAndroid()) {
      throw new EnglishPackInstallError(
        'UNSUPPORTED_PLATFORM',
        'Local streaming extraction runs on Android devices.'
      );
    }
    const res = await englishPackService.extractLibraryPacksNative({ packs });
    await this.refreshAllPackStatuses();
    return res;
  }

  public async cancelExtraction(): Promise<void> {
    if (!englishPackService.isNativeAndroid()) return;
    await englishPackService.pauseOrCancelInstall();
  }

  public async removeInstalledPack(lang: LanguageCode): Promise<void> {
    switch (lang) {
      case 'en':
        await englishPackService.removeEnglishPack();
        break;
      case 'ha':
        await hausaPackService.removePack();
        break;
      case 'yo':
        await yorubaPackService.removePack();
        break;
      case 'ff':
        await fulfuldePackService.removePack();
        break;
      case 'ar':
        await arabicPackService.removePack();
        break;
      case 'fr':
        await frenchPackService.removePack();
        break;
      case 'zh':
        await chinesePackService.removePack();
        break;
    }
    await this.refreshStatus();
  }

  public hasDismissedFirstLaunchWizard(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(FIRST_LAUNCH_LIBRARY_KEY) === '1';
    } catch {
      return false;
    }
  }

  public markFirstLaunchWizardDismissed(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FIRST_LAUNCH_LIBRARY_KEY, '1');
      }
    } catch {
      // ignore storage errors
    }
  }

  public resetFirstLaunchWizardFlag(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(FIRST_LAUNCH_LIBRARY_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  public hasAnyInstalledSqlitePack(): boolean {
    return (
      englishPackService.getCachedStatus().installed ||
      hausaPackService.getCachedStatus().installed ||
      yorubaPackService.getCachedStatus().installed ||
      fulfuldePackService.getCachedStatus().installed ||
      arabicPackService.getCachedStatus().installed ||
      frenchPackService.getCachedStatus().installed ||
      chinesePackService.getCachedStatus().installed
    );
  }
}

export const offlineLibraryService = new OfflineLibraryService();
