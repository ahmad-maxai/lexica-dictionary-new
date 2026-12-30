import { Collection, InstalledPack, LanguageCode } from '../types/dictionary';
import { ENGLISH_PACK_MANIFEST } from '../config/englishDictionaryConfig';
import { dictionaryDb } from './dictionaryDatabase';
import { StorageService } from './storageService';
import {
  englishPackService,
  EnglishPackInstallError,
  type BackupPackDescriptor,
  type MissingLibraryPackDescriptor,
} from './englishPackService';
import { hausaPackService } from './hausaPackService';
import { yorubaPackService } from './yorubaPackService';
import { fulfuldePackService } from './fulfuldePackService';
import { arabicPackService } from './arabicPackService';
import { frenchPackService } from './frenchPackService';
import { chinesePackService } from './chinesePackService';

export const LEXICA_BACKUP_FORMAT = 'lexica-offline-backup';
export const LEXICA_BACKUP_FORMAT_VERSION = 3;
export const LEXICA_BACKUP_STATE_VERSION = 2;
export const LEXICA_APP_VERSION = '1.2.0';
export const ALL_BACKUP_LANGUAGES: LanguageCode[] = ['en', 'ha', 'yo', 'ff', 'ar', 'fr', 'zh'];

export const BACKUP_LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  ha: 'Hausa',
  yo: 'Yoruba',
  ff: 'Fulfulde',
  ar: 'Arabic',
  fr: 'French',
  zh: 'Chinese',
};

export interface InstalledSqlitePackInventoryItem {
  lang: LanguageCode;
  label: string;
  coreInstalled: boolean;
  extendedInstalled: boolean;
  coreBytes: number;
  extendedBytes: number;
  coreEntries: number;
  datasetVersion: string;
  schemaVersion: number;
}

export interface LexicaBundledBackupState {
  format: typeof LEXICA_BACKUP_FORMAT;
  stateVersion: number;
  createdAtIso: string;
  installedPacks: Partial<Record<LanguageCode, InstalledPack>>;
  savedWordIds: string[];
  recentSearches: string[];
  collections: Collection[];
  preferences: {
    interfaceLang: LanguageCode;
    dictionaryMode: 'standard' | 'multilingual';
    sourceLang: LanguageCode;
    targetLang: LanguageCode;
    audioPronunciation: boolean;
    showPhonetics: boolean;
  };
}

export interface UniversalBackupManifest {
  format: typeof LEXICA_BACKUP_FORMAT;
  formatVersion: 1 | 2 | 3;
  appVersion: string;
  createdAtIso: string;
  backupScope: 'full' | 'selective' | 'legacy-v1';
  selectedLanguages: LanguageCode[];
  languageInventory: LanguageCode[];
  bundledStateBytes: number;
  bundledStateSha256: string;
  packsCount: number;
  embeddedPacksCount?: number;
  libraryRefPacksCount?: number;
  deduplicatedSavedBytes?: number;
  totalEmbeddedBytes?: number;
  totalUncompressedBytes: number;
  packs: BackupPackDescriptor[];
  includesEnglishSqlite: boolean;
}

export interface WebBackupEnvelope {
  format: typeof LEXICA_BACKUP_FORMAT;
  formatVersion: 1 | 2 | 3;
  appVersion?: string;
  createdAtIso: string;
  backupScope?: 'full' | 'selective';
  selectedLanguages?: LanguageCode[];
  languageInventory?: LanguageCode[];
  includesEnglishSqlite: boolean;
  bundledStateSha256: string;
  bundledStateBytes: number;
  bundledState: LexicaBundledBackupState;
}

export interface BackupExportSummary {
  mode: 'android-saf' | 'web-file';
  formatVersion: number;
  backupScope: 'full' | 'selective';
  packsCount: number;
  embeddedPacksCount: number;
  libraryRefPacksCount: number;
  deduplicatedSavedBytes: number;
  totalEmbeddedBytes: number;
  totalUncompressedBytes: number;
  languageInventory: LanguageCode[];
  packs: BackupPackDescriptor[];
  includesEnglishSqlite: boolean;
  englishDbBytes: number;
  englishDbSha256: string;
  bundledStateSha256: string;
  fileNameOrUri: string;
}

export interface BackupInspectSummary {
  mode: 'android-saf' | 'web-file';
  formatVersion: number;
  appVersion: string;
  createdAtIso: string;
  backupScope: string;
  languageInventory: LanguageCode[];
  packs: BackupPackDescriptor[];
  packsCount: number;
  embeddedPacksCount: number;
  libraryRefPacksCount: number;
  deduplicatedSavedBytes: number;
  totalUncompressedBytes: number;
  includesEnglishSqlite: boolean;
  uri?: string;
}

export interface BackupRestoreSummary {
  mode: 'android-saf' | 'web-file';
  formatVersion: number;
  includesEnglishSqlite: boolean;
  restoredPackCount: number;
  restoredLanguages: LanguageCode[];
  restoredSqlitePacksCount: number;
  missingLibraryPacks: MissingLibraryPackDescriptor[];
  restoredSavedWordsCount: number;
  restoredCollectionsCount: number;
  englishDatasetVersion: string;
  englishEntriesCount: number;
}

export async function sha256HexUtf8(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('Web Crypto SHA-256 is unavailable in this runtime.');
}

/**
 * Returns live status across all 7 SQLite language pack services (Core & Extended).
 */
export function getInstalledSqlitePackInventory(): InstalledSqlitePackInventoryItem[] {
  const en = englishPackService.getCachedStatus();
  const ha = hausaPackService.getCachedStatus();
  const yo = yorubaPackService.getCachedStatus();
  const ff = fulfuldePackService.getCachedStatus();
  const ar = arabicPackService.getCachedStatus();
  const fr = frenchPackService.getCachedStatus();
  const zh = chinesePackService.getCachedStatus();

  const items: Array<{ lang: LanguageCode; st: typeof en }> = [
    { lang: 'en', st: en },
    { lang: 'ha', st: ha },
    { lang: 'yo', st: yo },
    { lang: 'ff', st: ff },
    { lang: 'ar', st: ar },
    { lang: 'fr', st: fr },
    { lang: 'zh', st: zh },
  ];

  return items.map(({ lang, st }) => ({
    lang,
    label: BACKUP_LANGUAGE_LABELS[lang],
    coreInstalled: Boolean(st.installed),
    extendedInstalled: Boolean(st.extendedInstalled),
    coreBytes: Number(st.dbSizeBytes || 0),
    extendedBytes: Number(st.extendedDbSizeBytes || 0),
    coreEntries: Number(st.acceptedEntries || 0),
    datasetVersion: st.datasetVersion || '',
    schemaVersion: Number(st.schemaVersion || 0),
  }));
}

/**
 * Refreshes every language pack service from actual SQLite files on disk.
 */
export async function refreshAllLanguagePackStatuses(): Promise<Record<LanguageCode, boolean>> {
  const results = await Promise.allSettled([
    englishPackService.refreshStatus(),
    hausaPackService.refreshStatus(),
    yorubaPackService.refreshStatus(),
    fulfuldePackService.refreshStatus(),
    arabicPackService.refreshStatus(),
    frenchPackService.refreshStatus(),
    chinesePackService.refreshStatus(),
  ]);

  const map: Record<LanguageCode, boolean> = {
    en: false,
    ha: false,
    yo: false,
    ff: false,
    ar: false,
    fr: false,
    zh: false,
  };
  const order: LanguageCode[] = ['en', 'ha', 'yo', 'ff', 'ar', 'fr', 'zh'];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      map[order[idx]] = Boolean(res.value.installed);
    }
  });
  return map;
}

export function buildBundledStatePayload(selectedLanguages?: LanguageCode[]): LexicaBundledBackupState {
  const prefs = StorageService.getPreferences();
  const liveStats = dictionaryDb.getLanguagePackStats();
  const collections = StorageService.getCollections();
  const sqliteInventory = new Map(getInstalledSqlitePackInventory().map((item) => [item.lang, item]));
  const filterSet = selectedLanguages && selectedLanguages.length > 0 ? new Set(selectedLanguages) : null;

  const installedPacks: Partial<Record<LanguageCode, InstalledPack>> = {};
  for (const code of ALL_BACKUP_LANGUAGES) {
    if (filterSet && !filterSet.has(code)) {
      continue;
    }
    const existing = prefs.installedPacks?.[code];
    const stat = liveStats[code];
    const sqliteItem = sqliteInventory.get(code);
    const isInstalled = englishPackService.isNativeAndroid()
      ? Boolean(sqliteItem?.coreInstalled)
      : existing
        ? Boolean(existing.installed)
        : stat?.isInstalled ?? false;
    installedPacks[code] = {
      code,
      installed: isInstalled,
      version: sqliteItem?.datasetVersion || stat?.datasetVersion || existing?.version || '2026.4.0',
      sizeMb:
        sqliteItem && sqliteItem.coreBytes > 0
          ? Number((sqliteItem.coreBytes / (1024 * 1024)).toFixed(2))
          : stat?.actualSizeMb ?? existing?.sizeMb ?? 0.24,
      downloadDate: existing?.downloadDate,
    };
  }

  return {
    format: LEXICA_BACKUP_FORMAT,
    stateVersion: LEXICA_BACKUP_STATE_VERSION,
    createdAtIso: new Date().toISOString(),
    installedPacks,
    savedWordIds: [...(prefs.savedWordIds || [])],
    recentSearches: [...(prefs.recentSearches || [])],
    collections: [...collections],
    preferences: {
      interfaceLang: prefs.interfaceLang,
      dictionaryMode: prefs.dictionaryMode,
      sourceLang: prefs.sourceLang,
      targetLang: prefs.targetLang,
      audioPronunciation: prefs.audioPronunciation,
      showPhonetics: prefs.showPhonetics,
    },
  };
}

/**
 * Applies user preferences, saved words, collections, and pack metadata.
 * On native Android, pass `verifiedInstalledOverride` from actual SQLite files on disk so a pack
 * is NEVER marked installed merely because its name appears in the backup manifest.
 */
export function validateAndApplyBundledStateJson(
  jsonText: string,
  options?: {
    verifiedInstalledOverride?: Partial<Record<LanguageCode, boolean>>;
    restoreLanguages?: LanguageCode[];
  }
): {
  restoredPackCount: number;
  restoredSavedWordsCount: number;
  restoredCollectionsCount: number;
} {
  let parsed: Partial<LexicaBundledBackupState>;
  try {
    parsed = JSON.parse(jsonText) as Partial<LexicaBundledBackupState>;
  } catch {
    throw new EnglishPackInstallError(
      'BACKUP_CORRUPTED',
      'BACKUP_CORRUPTED: Bundled dictionary state JSON could not be parsed.'
    );
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.format !== LEXICA_BACKUP_FORMAT ||
    typeof parsed.stateVersion !== 'number' ||
    !parsed.installedPacks ||
    typeof parsed.installedPacks !== 'object'
  ) {
    throw new EnglishPackInstallError(
      'BACKUP_CORRUPTED',
      'BACKUP_CORRUPTED: Unrecognized or incomplete Lexica backup state structure.'
    );
  }

  const currentPrefs = StorageService.getPreferences();
  const nextInstalledPacks = { ...currentPrefs.installedPacks };
  const restoreFilter =
    options?.restoreLanguages && options.restoreLanguages.length > 0
      ? new Set(options.restoreLanguages)
      : null;
  let restoredPackCount = 0;

  for (const code of ALL_BACKUP_LANGUAGES) {
    if (restoreFilter && !restoreFilter.has(code)) {
      continue;
    }
    const packMeta = parsed.installedPacks[code];
    const hasVerifiedOverride =
      options?.verifiedInstalledOverride &&
      Object.prototype.hasOwnProperty.call(options.verifiedInstalledOverride, code);

    if (hasVerifiedOverride || (packMeta && typeof packMeta === 'object')) {
      const isInstalled = hasVerifiedOverride
        ? Boolean(options!.verifiedInstalledOverride![code])
        : Boolean(packMeta?.installed);
      dictionaryDb.setPackInstalled(code, isInstalled);
      nextInstalledPacks[code] = {
        ...nextInstalledPacks[code],
        ...(packMeta || {}),
        code,
        installed: isInstalled,
      };
      if (isInstalled) {
        restoredPackCount += 1;
      }
    }
  }

  const savedWordIds = Array.isArray(parsed.savedWordIds)
    ? parsed.savedWordIds.filter((id): id is string => typeof id === 'string')
    : currentPrefs.savedWordIds;

  const recentSearches = Array.isArray(parsed.recentSearches)
    ? parsed.recentSearches.filter((q): q is string => typeof q === 'string')
    : currentPrefs.recentSearches;

  const prefSubset = parsed.preferences;
  StorageService.savePreferences({
    installedPacks: nextInstalledPacks,
    savedWordIds,
    recentSearches,
    ...(prefSubset
      ? {
          interfaceLang: prefSubset.interfaceLang || currentPrefs.interfaceLang,
          dictionaryMode:
            prefSubset.dictionaryMode === 'multilingual' ? 'multilingual' : 'standard',
          sourceLang: prefSubset.sourceLang || currentPrefs.sourceLang,
          targetLang: prefSubset.targetLang || currentPrefs.targetLang,
          audioPronunciation:
            typeof prefSubset.audioPronunciation === 'boolean'
              ? prefSubset.audioPronunciation
              : currentPrefs.audioPronunciation,
          showPhonetics:
            typeof prefSubset.showPhonetics === 'boolean'
              ? prefSubset.showPhonetics
              : currentPrefs.showPhonetics,
        }
      : {}),
  });

  let restoredCollectionsCount = 0;
  if (Array.isArray(parsed.collections)) {
    StorageService.restoreCollections(parsed.collections);
    restoredCollectionsCount = parsed.collections.length;
  }

  return {
    restoredPackCount,
    restoredSavedWordsCount: savedWordIds.length,
    restoredCollectionsCount,
  };
}

export async function createWebBackupEnvelope(options?: {
  selectedLanguages?: LanguageCode[];
  backupScope?: 'full' | 'selective';
}): Promise<{
  envelope: WebBackupEnvelope;
  serialized: string;
}> {
  const selected = options?.selectedLanguages;
  const bundledState = buildBundledStatePayload(selected);
  const stateJson = JSON.stringify(bundledState);
  const bundledStateSha256 = await sha256HexUtf8(stateJson);
  const bundledStateBytes = new TextEncoder().encode(stateJson).byteLength;
  const scope: 'full' | 'selective' =
    options?.backupScope || (selected && selected.length < ALL_BACKUP_LANGUAGES.length ? 'selective' : 'full');

  const envelope: WebBackupEnvelope = {
    format: LEXICA_BACKUP_FORMAT,
    formatVersion: LEXICA_BACKUP_FORMAT_VERSION,
    appVersion: LEXICA_APP_VERSION,
    createdAtIso: bundledState.createdAtIso,
    backupScope: scope,
    selectedLanguages: selected && selected.length > 0 ? [...selected] : [...ALL_BACKUP_LANGUAGES],
    languageInventory: Object.keys(bundledState.installedPacks) as LanguageCode[],
    includesEnglishSqlite: false,
    bundledStateSha256,
    bundledStateBytes,
    bundledState,
  };

  return {
    envelope,
    serialized: JSON.stringify(envelope, null, 2),
  };
}

export async function parseAndVerifyWebBackupEnvelope(
  rawText: string,
  options?: { replaceExisting?: boolean; restoreLanguages?: LanguageCode[] }
): Promise<BackupRestoreSummary> {
  let parsed: Partial<WebBackupEnvelope>;
  try {
    parsed = JSON.parse(rawText) as Partial<WebBackupEnvelope>;
  } catch {
    throw new EnglishPackInstallError(
      'BACKUP_CORRUPTED',
      'BACKUP_CORRUPTED: Selected backup file is not valid JSON.'
    );
  }

  if (
    !parsed ||
    parsed.format !== LEXICA_BACKUP_FORMAT ||
    (parsed.formatVersion !== 1 && parsed.formatVersion !== 2 && parsed.formatVersion !== 3) ||
    !parsed.bundledState ||
    typeof parsed.bundledStateSha256 !== 'string'
  ) {
    throw new EnglishPackInstallError(
      'BACKUP_CORRUPTED',
      'BACKUP_CORRUPTED: Missing required Lexica backup metadata.'
    );
  }

  const stateJson = JSON.stringify(parsed.bundledState);
  const actualSha = await sha256HexUtf8(stateJson);
  const actualBytes = new TextEncoder().encode(stateJson).byteLength;

  if (
    actualSha.toLowerCase() !== parsed.bundledStateSha256.toLowerCase() ||
    (typeof parsed.bundledStateBytes === 'number' && parsed.bundledStateBytes !== actualBytes)
  ) {
    throw new EnglishPackInstallError(
      'BACKUP_CORRUPTED',
      'BACKUP_CORRUPTED: Backup SHA-256 verification failed. Active dictionaries were not modified.'
    );
  }

  if (!options?.replaceExisting) {
    const currentStateJson = JSON.stringify(buildBundledStatePayload());
    const currentNormalized = JSON.stringify({
      ...JSON.parse(currentStateJson),
      createdAtIso: parsed.bundledState.createdAtIso,
      stateVersion: parsed.bundledState.stateVersion,
    });
    if (currentNormalized === stateJson) {
      throw new EnglishPackInstallError(
        'BACKUP_DUPLICATE_PACK',
        'BACKUP_DUPLICATE_PACK: The selected backup matches your currently installed dictionary packs.'
      );
    }
  }

  const applied = validateAndApplyBundledStateJson(stateJson, {
    restoreLanguages: options?.restoreLanguages,
  });
  const restoredLanguages = (Object.keys(parsed.bundledState.installedPacks || {}) as LanguageCode[]).filter(
    (code) =>
      !options?.restoreLanguages ||
      options.restoreLanguages.length === 0 ||
      options.restoreLanguages.includes(code)
  );
  return {
    mode: 'web-file',
    formatVersion: parsed.formatVersion,
    includesEnglishSqlite: false,
    restoredPackCount: applied.restoredPackCount,
    restoredLanguages,
    restoredSqlitePacksCount: 0,
    missingLibraryPacks: [],
    restoredSavedWordsCount: applied.restoredSavedWordsCount,
    restoredCollectionsCount: applied.restoredCollectionsCount,
    englishDatasetVersion: '',
    englishEntriesCount: 0,
  };
}

export async function inspectOfflineBackup(options?: {
  webFile?: File;
}): Promise<BackupInspectSummary> {
  if (englishPackService.isNativeAndroid()) {
    const nativeRes = await englishPackService.inspectBackupNative();
    const packs = Array.isArray(nativeRes.packs) ? nativeRes.packs : [];
    const inferredLibRefs = packs.filter((p) => p.storageMode === 'library-ref').length;
    const inferredEmbedded = packs.length - inferredLibRefs;
    return {
      mode: 'android-saf',
      formatVersion: Number(nativeRes.formatVersion || 1),
      appVersion: nativeRes.appVersion || '1.1.0',
      createdAtIso: nativeRes.createdAtIso || '',
      backupScope: nativeRes.backupScope || 'full',
      languageInventory: (nativeRes.languageInventory || []) as LanguageCode[],
      packs,
      packsCount: Number(nativeRes.packsCount || packs.length),
      embeddedPacksCount: Number(nativeRes.embeddedPacksCount ?? inferredEmbedded),
      libraryRefPacksCount: Number(nativeRes.libraryRefPacksCount ?? inferredLibRefs),
      deduplicatedSavedBytes: Number(nativeRes.deduplicatedSavedBytes || 0),
      totalUncompressedBytes: Number(nativeRes.totalUncompressedBytes || 0),
      includesEnglishSqlite: Boolean(nativeRes.includesEnglishSqlite),
      uri: nativeRes.uri,
    };
  }

  if (!options?.webFile) {
    throw new EnglishPackInstallError(
      'BACKUP_INVALID_PAYLOAD',
      'Please select a .lexicabackup.json file to inspect.'
    );
  }
  const text = await options.webFile.text();
  const parsed = JSON.parse(text) as Partial<WebBackupEnvelope>;
  if (
    !parsed ||
    parsed.format !== LEXICA_BACKUP_FORMAT ||
    (parsed.formatVersion !== 1 && parsed.formatVersion !== 2 && parsed.formatVersion !== 3)
  ) {
    throw new EnglishPackInstallError(
      'BACKUP_CORRUPTED',
      'BACKUP_CORRUPTED: Unsupported or invalid Lexica backup file.'
    );
  }
  const langInv = (parsed.languageInventory ||
    Object.keys(parsed.bundledState?.installedPacks || {})) as LanguageCode[];
  return {
    mode: 'web-file',
    formatVersion: parsed.formatVersion,
    appVersion: parsed.appVersion || '1.1.0',
    createdAtIso: parsed.createdAtIso || '',
    backupScope: parsed.backupScope || (parsed.formatVersion === 1 ? 'legacy-v1' : 'full'),
    languageInventory: langInv,
    packs: [],
    packsCount: 0,
    embeddedPacksCount: 0,
    libraryRefPacksCount: 0,
    deduplicatedSavedBytes: 0,
    totalUncompressedBytes: 0,
    includesEnglishSqlite: Boolean(parsed.includesEnglishSqlite),
  };
}

export async function exportOfflineBackup(options?: {
  includeEnglishPack?: boolean;
  includeExtended?: boolean;
  selectedLanguages?: LanguageCode[];
  backupScope?: 'full' | 'selective';
  forceEmbedAll?: boolean;
}): Promise<BackupExportSummary> {
  const includeEnglishPack = options?.includeEnglishPack !== false;
  const includeExtended = options?.includeExtended !== false;
  const forceEmbedAll = Boolean(options?.forceEmbedAll);
  const selectedLanguages = options?.selectedLanguages;
  const scope: 'full' | 'selective' =
    options?.backupScope ||
    (selectedLanguages && selectedLanguages.length > 0 && selectedLanguages.length < ALL_BACKUP_LANGUAGES.length
      ? 'selective'
      : 'full');
  const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const scopeSlug = scope === 'selective' ? 'selective' : 'universal';
  const suggestedFileName = `lexica-${scopeSlug}-backup-${dateTag}.lexicabackup`;

  if (englishPackService.isNativeAndroid()) {
    const statePayload = buildBundledStatePayload(selectedLanguages);
    const stateJson = JSON.stringify(statePayload);
    const nativeRes = await englishPackService.exportBackupNative({
      bundledStateJson: stateJson,
      includeEnglishPack,
      includeExtended,
      selectedLanguages: scope === 'selective' ? selectedLanguages : undefined,
      backupScope: scope,
      forceEmbedAll,
      appVersion: LEXICA_APP_VERSION,
      suggestedFileName,
    });
    const packs = Array.isArray(nativeRes.packs) ? nativeRes.packs : [];
    const totalCount = Number(nativeRes.packsCount || packs.length || (nativeRes.includesEnglishSqlite ? 1 : 0));
    const libRefCount = Number(
      nativeRes.libraryRefPacksCount ?? packs.filter((p) => p.storageMode === 'library-ref').length
    );
    const embeddedCount = Number(nativeRes.embeddedPacksCount ?? Math.max(0, totalCount - libRefCount));
    const totalRaw = Number(nativeRes.totalUncompressedBytes || nativeRes.englishDbBytes || 0);
    return {
      mode: 'android-saf',
      formatVersion: Number(nativeRes.formatVersion || LEXICA_BACKUP_FORMAT_VERSION),
      backupScope: nativeRes.backupScope === 'selective' ? 'selective' : scope,
      packsCount: totalCount,
      embeddedPacksCount: embeddedCount,
      libraryRefPacksCount: libRefCount,
      deduplicatedSavedBytes: Number(nativeRes.deduplicatedSavedBytes || 0),
      totalEmbeddedBytes: Number(nativeRes.totalEmbeddedBytes ?? totalRaw),
      totalUncompressedBytes: totalRaw,
      languageInventory: (nativeRes.languageInventory || (nativeRes.includesEnglishSqlite ? ['en'] : [])) as LanguageCode[],
      packs,
      includesEnglishSqlite: Boolean(nativeRes.includesEnglishSqlite),
      englishDbBytes: Number(nativeRes.englishDbBytes || 0),
      englishDbSha256: nativeRes.englishDbSha256 || '',
      bundledStateSha256: nativeRes.bundledStateSha256 || '',
      fileNameOrUri: nativeRes.uri || suggestedFileName,
    };
  }

  const { envelope, serialized } = await createWebBackupEnvelope({
    selectedLanguages,
    backupScope: scope,
  });
  const webFileName = `lexica-${scopeSlug}-backup-${dateTag}.lexicabackup.json`;
  if (typeof document !== 'undefined' && typeof Blob !== 'undefined') {
    const blob = new Blob([serialized], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = webFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    mode: 'web-file',
    formatVersion: LEXICA_BACKUP_FORMAT_VERSION,
    backupScope: scope,
    packsCount: 0,
    embeddedPacksCount: 0,
    libraryRefPacksCount: 0,
    deduplicatedSavedBytes: 0,
    totalEmbeddedBytes: 0,
    totalUncompressedBytes: 0,
    languageInventory: envelope.languageInventory || [],
    packs: [],
    includesEnglishSqlite: false,
    englishDbBytes: 0,
    englishDbSha256: '',
    bundledStateSha256: envelope.bundledStateSha256,
    fileNameOrUri: webFileName,
  };
}

export async function importOfflineBackup(options?: {
  replaceExisting?: boolean;
  restoreLanguages?: LanguageCode[];
  webFile?: File;
}): Promise<BackupRestoreSummary> {
  const replaceExisting = Boolean(options?.replaceExisting);
  const restoreLanguages = options?.restoreLanguages;

  if (englishPackService.isNativeAndroid()) {
    const nativeRes = await englishPackService.importBackupNative({
      replaceExisting,
      restoreLanguages: restoreLanguages && restoreLanguages.length > 0 ? restoreLanguages : undefined,
    });
    // Refresh ALL 7 SQLite pack services so installed flags strictly reflect verified DBs on disk
    const verifiedInstalledOverride = await refreshAllLanguagePackStatuses();
    const applied = validateAndApplyBundledStateJson(nativeRes.bundledStateJson, {
      verifiedInstalledOverride,
      restoreLanguages,
    });
    const restoredLangs = (nativeRes.restoredLanguages ||
      (nativeRes.includesEnglishSqlite ? ['en'] : [])) as LanguageCode[];
    return {
      mode: 'android-saf',
      formatVersion: Number(nativeRes.formatVersion || 1),
      includesEnglishSqlite: Boolean(nativeRes.includesEnglishSqlite),
      restoredPackCount: applied.restoredPackCount,
      restoredLanguages: restoredLangs,
      restoredSqlitePacksCount: Number(
        nativeRes.restoredPacksCount ?? (nativeRes.includesEnglishSqlite ? 1 : 0)
      ),
      missingLibraryPacks: Array.isArray(nativeRes.missingLibraryPacks)
        ? nativeRes.missingLibraryPacks
        : [],
      restoredSavedWordsCount: applied.restoredSavedWordsCount,
      restoredCollectionsCount: applied.restoredCollectionsCount,
      englishDatasetVersion:
        nativeRes.datasetVersion ||
        (nativeRes.includesEnglishSqlite ? ENGLISH_PACK_MANIFEST.packVersion : ''),
      englishEntriesCount: Number(nativeRes.acceptedEntries || 0),
    };
  }

  if (!options?.webFile) {
    throw new EnglishPackInstallError(
      'BACKUP_INVALID_PAYLOAD',
      'Please select a .lexicabackup.json file to restore.'
    );
  }
  const text = await options.webFile.text();
  return parseAndVerifyWebBackupEnvelope(text, { replaceExisting, restoreLanguages });
}
