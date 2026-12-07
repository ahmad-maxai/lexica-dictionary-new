import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { FULFULDE_PACK_MANIFEST, validateFulfuldePackManifest } from '../config/fulfuldeDictionaryConfig';
import { type PackInstallProgress, type DeviceMemoryMetrics } from './englishPackService';

export interface FulfuldePackStatus {
  installed: boolean;
  alreadyInstalled?: boolean;
  dbPath: string;
  dbSizeBytes: number;
  partialBytes: number;
  availableBytes: number;
  inProgress: boolean;
  datasetVersion: string;
  schemaVersion?: number;
  packLayer?: 'core' | 'full';
  acceptedEntries: number;
  distinctHeadwords: number;
  totalSenses: number;
  extendedInstalled?: boolean;
  extendedDbPath?: string;
  extendedDbSizeBytes?: number;
  platform: 'android' | 'web' | 'ios';
  error?: string | null;
}

export interface FulfuldePackInstallerNative {
  getPackStatus(options?: { lang?: string; packId?: string }): Promise<Partial<FulfuldePackStatus>>;
  installPack(options: {
    lang?: string;
    packId?: string;
    packLayer?: 'core' | 'extended';
    packVersion?: string;
    forceReinstall?: boolean;
    url: string;
    compressedSha256: string;
    uncompressedSha256: string;
    compressedSizeBytes: number;
    uncompressedSizeBytes: number;
  }): Promise<Partial<FulfuldePackStatus>>;
  cancelInstall(options?: { lang?: string; packId?: string }): Promise<{ cancelled: boolean }>;
  removePack(options?: {
    lang?: string;
    packId?: string;
    packLayer?: 'core' | 'extended';
  }): Promise<{ removed: boolean; availableBytes: number }>;
  verifyInstalledPack(options?: {
    lang?: string;
    packId?: string;
    packLayer?: 'core' | 'extended';
  }): Promise<Partial<FulfuldePackStatus>>;
  getMemoryMetrics(): Promise<DeviceMemoryMetrics>;
  addListener(
    eventName: 'packInstallProgress',
    listenerFunc: (progress: PackInstallProgress) => void
  ): Promise<PluginListenerHandle>;
}

const NativeFulfuldePackInstaller = registerPlugin<FulfuldePackInstallerNative>('EnglishPackInstaller');

export class FulfuldePackInstallError extends Error {
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'FulfuldePackInstallError';
    this.code = code;
    this.details = details;
  }
}

class FulfuldePackService {
  private static readonly PREF_STATUS_KEY = 'lexica_fulfulde_pack_status_v4';
  private cachedStatus: FulfuldePackStatus | null = null;
  private statusLoaded = false;
  private statusPromise: Promise<FulfuldePackStatus> | null = null;

  public isNativeAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  }

  public async ensureStatusLoaded(): Promise<FulfuldePackStatus> {
    if (this.statusLoaded && this.cachedStatus) {
      return this.cachedStatus;
    }
    if (this.statusPromise) {
      return this.statusPromise;
    }
    this.statusPromise = this.fetchStatusInternal();
    return this.statusPromise;
  }

  private async fetchStatusInternal(): Promise<FulfuldePackStatus> {
    const platform = Capacitor.getPlatform() as 'android' | 'web' | 'ios';
    const defaultStatus: FulfuldePackStatus = {
      installed: false,
      dbPath: '',
      dbSizeBytes: 0,
      partialBytes: 0,
      availableBytes: 1024 * 1024 * 1024,
      inProgress: false,
      datasetVersion: FULFULDE_PACK_MANIFEST.datasetVersion,
      schemaVersion: FULFULDE_PACK_MANIFEST.schemaVersion,
      packLayer: 'core',
      acceptedEntries: FULFULDE_PACK_MANIFEST.statistics.acceptedEntries,
      distinctHeadwords: FULFULDE_PACK_MANIFEST.statistics.distinctHeadwords,
      totalSenses: FULFULDE_PACK_MANIFEST.statistics.totalSenses,
      extendedInstalled: false,
      platform,
      error: null,
    };

    if (!this.isNativeAndroid()) {
      try {
        const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(FulfuldePackService.PREF_STATUS_KEY) : null;
        if (stored) {
          const parsed = JSON.parse(stored);
          this.cachedStatus = { ...defaultStatus, ...parsed, platform };
          this.statusLoaded = true;
          this.statusPromise = null;
          return this.cachedStatus!;
        }
      } catch {
        // ignore
      }
      this.cachedStatus = defaultStatus;
      this.statusLoaded = true;
      this.statusPromise = null;
      return defaultStatus;
    }

    try {
      const res = await NativeFulfuldePackInstaller.getPackStatus({ lang: 'ff', packId: FULFULDE_PACK_MANIFEST.packId });
      this.cachedStatus = {
        ...defaultStatus,
        ...res,
        installed: Boolean(res.installed),
        dbPath: res.dbPath || '',
        dbSizeBytes: res.dbSizeBytes || 0,
        extendedInstalled: Boolean(res.extendedInstalled),
        platform: 'android',
      };
    } catch (err) {
      this.cachedStatus = {
        ...defaultStatus,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    this.statusLoaded = true;
    this.statusPromise = null;
    return this.cachedStatus!;
  }

  public async installCore(options: { forceReinstall?: boolean } = {}): Promise<FulfuldePackStatus> {
    const validation = validateFulfuldePackManifest(FULFULDE_PACK_MANIFEST);
    if (!validation.valid) {
      throw new FulfuldePackInstallError('INVALID_MANIFEST', validation.message, { errors: validation.missingOrInvalidFields });
    }

    if (!this.isNativeAndroid()) {
      const fakeStatus: FulfuldePackStatus = {
        installed: true,
        dbPath: 'web-simulated-fulfulde-core.db',
        dbSizeBytes: FULFULDE_PACK_MANIFEST.core.uncompressedSizeBytes,
        partialBytes: 0,
        availableBytes: 500 * 1024 * 1024,
        inProgress: false,
        datasetVersion: FULFULDE_PACK_MANIFEST.datasetVersion,
        schemaVersion: FULFULDE_PACK_MANIFEST.schemaVersion,
        packLayer: 'core',
        acceptedEntries: FULFULDE_PACK_MANIFEST.statistics.acceptedEntries,
        distinctHeadwords: FULFULDE_PACK_MANIFEST.statistics.distinctHeadwords,
        totalSenses: FULFULDE_PACK_MANIFEST.statistics.totalSenses,
        extendedInstalled: false,
        platform: 'web',
        error: null,
      };
      this.cachedStatus = fakeStatus;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FulfuldePackService.PREF_STATUS_KEY, JSON.stringify(fakeStatus));
      }
      return fakeStatus;
    }

    try {
      const res = await NativeFulfuldePackInstaller.installPack({
        lang: 'ff',
        packId: FULFULDE_PACK_MANIFEST.packId,
        packLayer: 'core',
        packVersion: FULFULDE_PACK_MANIFEST.packVersion,
        forceReinstall: Boolean(options.forceReinstall),
        url: FULFULDE_PACK_MANIFEST.downloadUrl,
        compressedSha256: FULFULDE_PACK_MANIFEST.core.compressedSha256,
        uncompressedSha256: FULFULDE_PACK_MANIFEST.core.uncompressedSha256,
        compressedSizeBytes: FULFULDE_PACK_MANIFEST.core.compressedSizeBytes,
        uncompressedSizeBytes: FULFULDE_PACK_MANIFEST.core.uncompressedSizeBytes,
      });
      const updated = await this.fetchStatusInternal();
      return updated;
    } catch (err) {
      throw new FulfuldePackInstallError(
        'NATIVE_INSTALL_FAILED',
        err instanceof Error ? err.message : String(err),
        { original: err }
      );
    }
  }

  public async removePack(): Promise<{ removed: boolean; availableBytes: number }> {
    if (!this.isNativeAndroid()) {
      localStorage.removeItem(FulfuldePackService.PREF_STATUS_KEY);
      this.cachedStatus = null;
      this.statusLoaded = false;
      return { removed: true, availableBytes: 500 * 1024 * 1024 };
    }
    const res = await NativeFulfuldePackInstaller.removePack({ lang: 'ff', packId: FULFULDE_PACK_MANIFEST.packId });
    this.cachedStatus = null;
    this.statusLoaded = false;
    return res;
  }
}

export const fulfuldePackService = new FulfuldePackService();
