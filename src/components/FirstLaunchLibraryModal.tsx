import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Database,
  HardDrive,
  PackageOpen,
  AlertCircle,
  X,
  Upload,
} from 'lucide-react';
import { LanguageCode } from '../types/dictionary';
import {
  englishPackService,
  type OfflineLibraryStatus,
  type PackInstallProgress,
} from '../services/englishPackService';
import { offlineLibraryService, type RequestedLibraryPack } from '../services/offlineLibraryService';

interface FirstLaunchLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCompleted?: () => void;
  isFirstLaunch?: boolean;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const FirstLaunchLibraryModal: React.FC<FirstLaunchLibraryModalProps> = ({
  isOpen,
  onClose,
  onCompleted,
  isFirstLaunch = false,
}) => {
  const [libraryStatus, setLibraryStatus] = useState<OfflineLibraryStatus>(() =>
    offlineLibraryService.getCachedStatus()
  );
  const [progress, setProgress] = useState<PackInstallProgress>(() =>
    englishPackService.getCachedProgress()
  );
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [isBusy, setIsBusy] = useState(false);
  const [isImportingArchive, setIsImportingArchive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isNativeAndroid = englishPackService.isNativeAndroid();

  useEffect(() => {
    if (!isOpen) return;
    const unsubLib = offlineLibraryService.subscribeStatus(setLibraryStatus);
    const unsubProg = englishPackService.subscribeProgress(setProgress);
    void offlineLibraryService.refreshStatus();
    return () => {
      unsubLib();
      unsubProg();
    };
  }, [isOpen]);

  const toggleKey = (key: string) => {
    setSelected((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const selectedPacks = useMemo<RequestedLibraryPack[]>(() => {
    const list: RequestedLibraryPack[] = [];
    for (const lang of libraryStatus.languages) {
      if (lang.core && selected[`${lang.code}:core`] && lang.core.locallyAvailable && !lang.core.installed) {
        list.push({ lang: lang.code as LanguageCode, packLayer: 'core' });
      }
      if (
        lang.extended &&
        selected[`${lang.code}:extended`] &&
        lang.extended.locallyAvailable &&
        !lang.extended.installed
      ) {
        list.push({ lang: lang.code as LanguageCode, packLayer: 'extended' });
      }
    }
    return list;
  }, [libraryStatus.languages, selected]);

  const estimatedBytes = useMemo(() => {
    let total = 0;
    for (const req of selectedPacks) {
      const langObj = libraryStatus.languages.find((l) => l.code === req.lang);
      const pack = req.packLayer === 'extended' ? langObj?.extended : langObj?.core;
      if (pack) total += pack.uncompressedSizeBytes;
    }
    return total;
  }, [libraryStatus.languages, selectedPacks]);

  const hasUnavailableLocalPacks = useMemo(
    () =>
      libraryStatus.languages.some(
        (l) =>
          (l.core && !l.core.locallyAvailable) ||
          (l.extended && !l.extended.locallyAvailable)
      ),
    [libraryStatus.languages]
  );

  const handleSelectAllAvailable = () => {
    const next: Record<string, boolean> = {};
    for (const lang of libraryStatus.languages) {
      if (lang.core?.locallyAvailable && !lang.core.installed) {
        next[`${lang.code}:core`] = true;
      }
      if (lang.extended?.locallyAvailable && !lang.extended.installed) {
        next[`${lang.code}:extended`] = true;
      }
    }
    setSelected(next);
  };

  const handleClearSelection = () => {
    setSelected({});
  };

  const handleImportCompanion = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setIsImportingArchive(true);
    try {
      const res = await offlineLibraryService.importCompanionArchive();
      setStatusMsg(
        `Companion archive v${res.libraryVersion} verified and imported (${res.importedPacksCount} compressed pack(s) ready offline).`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'LIBRARY_IMPORT_CANCELLED') {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to import companion dictionary archive.');
      }
    } finally {
      setIsImportingArchive(false);
    }
  };

  const handleInstallSelected = async () => {
    if (selectedPacks.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!isNativeAndroid) {
      setErrorMsg('Local SQLite extraction runs on the Android app. Select packs after installing the APK.');
      return;
    }
    setIsBusy(true);
    try {
      const res = await offlineLibraryService.extractBatch(selectedPacks);
      if (res.installedCount > 0) {
        setStatusMsg(
          `Extracted and verified ${res.installedCount} offline dictionary pack(s)${
            res.failedCount > 0 ? ` (${res.failedCount} failed)` : ''
          }.`
        );
      }
      if (res.failedCount > 0 && res.errors.length > 0) {
        setErrorMsg(res.errors.map((e) => `${e.lang.toUpperCase()} ${e.packLayer}: ${e.error}`).join(' · '));
      }
      if (res.installedCount > 0 && res.failedCount === 0 && !res.cancelled) {
        offlineLibraryService.markFirstLaunchWizardDismissed();
        onCompleted?.();
        setSelected({});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Offline extraction failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSkip = () => {
    if (isFirstLaunch) {
      offlineLibraryService.markFirstLaunchWizardDismissed();
    }
    onClose();
  };

  if (!isOpen) return null;

  const freeBytes = libraryStatus.availableStorageBytes || 0;
  const insufficientSpace = freeBytes > 0 && estimatedBytes > freeBytes;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-library-selector-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-[#FAF8F5] dark:bg-[#101C16] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-[#15231D] border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="offline-library-selector-title"
              className="text-lg font-bold font-serif-editorial text-slate-900 dark:text-slate-50 flex items-center gap-2"
            >
              <PackageOpen className="w-5 h-5 text-[#204031] dark:text-[#7E9E88]" />
              <span>Choose Offline Dictionaries</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select which Core and Extended dictionaries to unpack locally. Compressed library assets stay intact for instant offline reinstall and deduplicated backups.
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleSkip}
            aria-label="Close dictionary selector"
            className="p-1.5 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Toolbar */}
        <div className="px-5 py-3 bg-[#EEF4F0]/70 dark:bg-[#172B22] border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-200">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Archive className="w-3.5 h-3.5 text-[#204031] dark:text-[#7E9E88]" />
              Library v{libraryStatus.libraryVersion}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <Database className="w-3.5 h-3.5" />
              {libraryStatus.bundledPacksCount} in APK
              {libraryStatus.companionPacksCount > 0
                ? ` · ${libraryStatus.companionPacksCount} companion`
                : ''}
            </span>
            {freeBytes > 0 && (
              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                <HardDrive className="w-3.5 h-3.5" />
                {formatMb(freeBytes)} free
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSelectAllAvailable}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#101C16] border border-slate-200 dark:border-slate-700 font-semibold text-[#204031] dark:text-[#7E9E88] cursor-pointer disabled:opacity-50"
            >
              Select Available
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleClearSelection}
              className="px-2.5 py-1 rounded-lg text-slate-600 dark:text-slate-400 hover:underline cursor-pointer disabled:opacity-50"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Language Rows */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          {hasUnavailableLocalPacks && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <span>
                Arabic, French, and Chinese packs live in the optional Companion Offline Archive (~212 MB) to keep the APK compact.
              </span>
              {isNativeAndroid && (
                <button
                  type="button"
                  disabled={isBusy || isImportingArchive}
                  onClick={() => void handleImportCompanion()}
                  className="px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isImportingArchive ? 'Importing...' : 'Import Companion Archive'}</span>
                </button>
              )}
            </div>
          )}

          {libraryStatus.languages.map((lang) => {
            const coreKey = `${lang.code}:core`;
            const extKey = `${lang.code}:extended`;
            const corePack = lang.core;
            const extPack = lang.extended;
            return (
              <div
                key={lang.code}
                className="p-3.5 rounded-2xl bg-white dark:bg-[#15231D] border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {lang.name}{' '}
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        ({lang.nativeName})
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    {lang.code} · v{lang.schemaVersion}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {corePack ? (
                    <label
                      className={`p-2.5 rounded-xl border flex items-start gap-2 ${
                        corePack.installed
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50'
                          : corePack.locallyAvailable
                            ? 'bg-slate-50 dark:bg-[#172B22] border-slate-200 dark:border-slate-700 cursor-pointer'
                            : 'bg-slate-50/60 dark:bg-[#101C16] border-slate-200/70 dark:border-slate-800 opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isBusy || !corePack.locallyAvailable || Boolean(corePack.installed)}
                        checked={Boolean(corePack.installed || selected[coreKey])}
                        onChange={() => toggleKey(coreKey)}
                        className="mt-0.5 accent-[#1B382B]"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            Core ({corePack.acceptedEntries.toLocaleString()} entries)
                          </span>
                          {corePack.installed && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {formatMb(corePack.compressedSizeBytes)} gz → {formatMb(corePack.uncompressedSizeBytes)}
                        </div>
                        <div className="text-[10px] font-semibold text-[#204031] dark:text-[#7E9E88]">
                          {corePack.installed
                            ? 'Installed'
                            : corePack.localSource === 'bundled-apk'
                              ? 'In APK · Ready offline'
                              : corePack.localSource === 'companion-imported'
                                ? 'Companion · Ready offline'
                                : 'Requires Companion Archive'}
                        </div>
                      </div>
                    </label>
                  ) : null}

                  {extPack ? (
                    <label
                      className={`p-2.5 rounded-xl border flex items-start gap-2 ${
                        extPack.installed
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50'
                          : extPack.locallyAvailable
                            ? 'bg-slate-50 dark:bg-[#172B22] border-slate-200 dark:border-slate-700 cursor-pointer'
                            : 'bg-slate-50/60 dark:bg-[#101C16] border-slate-200/70 dark:border-slate-800 opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isBusy || !extPack.locallyAvailable || Boolean(extPack.installed)}
                        checked={Boolean(extPack.installed || selected[extKey])}
                        onChange={() => toggleKey(extKey)}
                        className="mt-0.5 accent-[#1B382B]"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            Extended ({extPack.totalSenses.toLocaleString()} senses)
                          </span>
                          {extPack.installed && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {formatMb(extPack.compressedSizeBytes)} gz → {formatMb(extPack.uncompressedSizeBytes)}
                        </div>
                        <div className="text-[10px] font-semibold text-[#204031] dark:text-[#7E9E88]">
                          {extPack.installed
                            ? 'Installed'
                            : extPack.localSource === 'bundled-apk'
                              ? 'In APK · Ready offline'
                              : extPack.localSource === 'companion-imported'
                                ? 'Companion · Ready offline'
                                : 'Requires Companion Archive'}
                        </div>
                      </div>
                    </label>
                  ) : (
                    <div className="p-2.5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center">
                      Extended pack unavailable (not published in releases).
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer & Progress */}
        <div className="px-5 py-4 bg-white dark:bg-[#15231D] border-t border-slate-200 dark:border-slate-800 space-y-3">
          {isBusy && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-[#204031] dark:text-[#7E9E88]">
                <span className="truncate pr-2">{progress.message || 'Extracting offline dictionary...'}</span>
                <span className="font-mono tabular-nums">{progress.percent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#EEF4F0] dark:bg-[#101C16] overflow-hidden">
                <div
                  className="h-full bg-[#204031] dark:bg-[#7E9E88] transition-all duration-200"
                  style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
                />
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-200">
              {statusMsg}
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              {selectedPacks.length > 0 ? (
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedPacks.length} pack(s)
                  </strong>{' '}
                  · est. <span className="font-mono">{formatMb(estimatedBytes)}</span> installed
                  {insufficientSpace && (
                    <span className="text-rose-600 dark:text-rose-400 font-semibold ml-1">
                      (Insufficient storage)
                    </span>
                  )}
                </span>
              ) : (
                <span>Select one or more available packs to unpack locally.</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isBusy ? (
                <button
                  type="button"
                  onClick={() => void offlineLibraryService.cancelExtraction()}
                  className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleSkip}
                    className="h-10 px-4 rounded-xl bg-slate-100 dark:bg-[#1F372C] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    {isFirstLaunch ? 'Skip for now' : 'Close'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedPacks.length === 0 || insufficientSpace}
                    onClick={() => void handleInstallSelected()}
                    className="h-10 px-4 rounded-xl bg-[#1B382B] hover:bg-[#142A20] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Install Selected Offline
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
