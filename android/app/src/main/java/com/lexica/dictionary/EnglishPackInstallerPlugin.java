package com.lexica.dictionary;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Debug;
import android.os.StatFs;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;
import java.util.zip.Deflater;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "EnglishPackInstaller")
public class EnglishPackInstallerPlugin extends Plugin {

    private static final String PACKS_SUBDIR = "lexica_packs";
    private static final String LIBRARY_SUBDIR = "lexica_library";
    private static final String LIBRARY_MANIFEST_ASSET = "dictionary-library/manifest.json";
    private static final String LIBRARY_STAGE_SUBDIR = "library_stage";
    private static final String BACKUP_STAGE_SUBDIR = "backup_stage";
    private static final String ACTIVE_DB_NAME = "lexica_englishSQLite.db";
    private static final String TMP_DB_NAME = "lexica_englishSQLite.db.tmp";
    private static final String BACKUP_DB_NAME = "lexica_englishSQLite.db.bak";
    private static final String PART_GZ_NAME = "lexica_english.db.gz.part";
    private static final String META_FILE_NAME = "lexica_english.db.gz.meta.json";
    private static final String EXTENDED_DB_NAME = "lexica_english_extended.db";

    private static final String BACKUP_ENTRY_MANIFEST = "manifest.json";
    private static final String BACKUP_ENTRY_STATE = "bundled_state.json";
    private static final String BACKUP_ENTRY_ENGLISH_DB = "packs/lexica_englishSQLite.db";
    private static final String BACKUP_FORMAT = "lexica-offline-backup";
    private static final int BACKUP_FORMAT_VERSION_V1 = 1;
    private static final int BACKUP_FORMAT_VERSION_V2 = 2;
    private static final int BACKUP_FORMAT_VERSION = 3;
    private static final int MAX_JSON_ENTRY_BYTES = 8 * 1024 * 1024;

    private static final class PackSpec {
        final String lang;
        final String packId;
        final String packLayer;
        final String filename;
        final String archiveEntry;
        final String label;

        PackSpec(String lang, String packId, String packLayer, String filename, String label) {
            this.lang = lang;
            this.packId = packId;
            this.packLayer = packLayer;
            this.filename = filename;
            this.archiveEntry = "packs/" + filename;
            this.label = label;
        }
    }

    private static final PackSpec[] ALL_PACK_SPECS = new PackSpec[] {
        new PackSpec("en", "en-wiktionary-sqlite", "core", "lexica_englishSQLite.db", "English Core"),
        new PackSpec("en", "en-wiktionary-sqlite", "extended", "lexica_english_extended.db", "English Extended"),
        new PackSpec("ha", "ha-wiktionary-sqlite", "core", "lexica_hausaSQLite.db", "Hausa Core"),
        new PackSpec("ha", "ha-wiktionary-sqlite", "extended", "lexica_hausa_extended.db", "Hausa Extended"),
        new PackSpec("yo", "yo-wiktionary-sqlite", "core", "lexica_yorubaSQLite.db", "Yoruba Core"),
        new PackSpec("yo", "yo-wiktionary-sqlite", "extended", "lexica_yoruba_extended.db", "Yoruba Extended"),
        new PackSpec("ff", "ff-wiktionary-sqlite", "core", "lexica_fulfuldeSQLite.db", "Fulfulde Core"),
        new PackSpec("ff", "ff-wiktionary-sqlite", "extended", "lexica_fulfulde_extended.db", "Fulfulde Extended"),
        new PackSpec("ar", "ar-wiktionary-sqlite", "core", "lexica_arabicSQLite.db", "Arabic Core"),
        new PackSpec("ar", "ar-wiktionary-sqlite", "extended", "lexica_arabic_extended.db", "Arabic Extended"),
        new PackSpec("fr", "fr-wiktionary-sqlite", "core", "lexica_frenchSQLite.db", "French Core"),
        new PackSpec("fr", "fr-wiktionary-sqlite", "extended", "lexica_french_extended.db", "French Extended"),
        new PackSpec("zh", "zh-cedict-kaikki-sqlite", "core", "lexica_chineseSQLite.db", "Chinese Core"),
        new PackSpec("zh", "zh-cedict-kaikki-sqlite", "extended", "lexica_chinese_extended.db", "Chinese Extended"),
    };

    private static final long STORAGE_SAFETY_MARGIN_BYTES = 20L * 1024L * 1024L;
    private static final int IO_BUFFER_SIZE = 32768;
    private static final int MAX_REDIRECTS = 8;
    private static final Pattern SHA256_HEX_PATTERN = Pattern.compile("^[0-9a-fA-F]{64}$");

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService statusExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean installInProgress = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private final AtomicBoolean backupInProgress = new AtomicBoolean(false);

    private volatile String pendingExportStateJson = "";
    private volatile boolean pendingExportIncludeEnglish = true;
    private volatile boolean pendingExportIncludeExtended = true;
    private volatile boolean pendingExportForceEmbedAll = false;
    private volatile String pendingExportAppVersion = "1.2.0";
    private volatile String pendingExportScope = "full";
    private volatile Set<String> pendingExportSelectedLangs = null;
    private volatile boolean pendingImportReplaceExisting = false;
    private volatile Set<String> pendingImportRestoreLangs = null;

    private File getPacksDir() {
        File dir = new File(getContext().getNoBackupFilesDir(), PACKS_SUBDIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private long getAvailableStorageBytes(File dir) {
        StatFs stat = new StatFs(dir.getAbsolutePath());
        return stat.getAvailableBytes();
    }

    private boolean isHausa(PluginCall call) {
        if (call == null) return false;
        String lang = call.getString("lang", "");
        String packId = call.getString("packId", "");
        return "ha".equalsIgnoreCase(lang) || (packId != null && packId.startsWith("ha-"));
    }

    private boolean isYoruba(PluginCall call) {
        if (call == null) return false;
        String lang = call.getString("lang", "");
        String packId = call.getString("packId", "");
        return "yo".equalsIgnoreCase(lang) || (packId != null && packId.startsWith("yo-"));
    }

    private boolean isArabic(PluginCall call) {
        if (call == null) return false;
        String lang = call.getString("lang", "");
        String packId = call.getString("packId", "");
        return "ar".equalsIgnoreCase(lang) || (packId != null && packId.startsWith("ar-"));
    }

    private boolean isFrench(PluginCall call) {
        if (call == null) return false;
        String lang = call.getString("lang", "");
        String packId = call.getString("packId", "");
        return "fr".equalsIgnoreCase(lang) || (packId != null && packId.startsWith("fr-"));
    }

    private boolean isFulfulde(PluginCall call) {
        if (call == null) return false;
        String lang = call.getString("lang", "");
        String packId = call.getString("packId", "");
        return "ff".equalsIgnoreCase(lang) || (packId != null && packId.startsWith("ff-"));
    }

    private boolean isChinese(PluginCall call) {
        if (call == null) return false;
        String lang = call.getString("lang", "");
        String packId = call.getString("packId", "");
        return "zh".equalsIgnoreCase(lang) || (packId != null && packId.startsWith("zh-"));
    }

    private boolean isExtendedLayer(PluginCall call) {
        if (call == null) return false;
        String layer = call.getString("packLayer", "core");
        return "extended".equalsIgnoreCase(layer);
    }

    private String getPackDisplayLabel(PluginCall call) {
        if (isHausa(call)) return "Hausa";
        if (isYoruba(call)) return "Yoruba";
        if (isArabic(call)) return "Arabic";
        if (isFrench(call)) return "French";
        if (isFulfulde(call)) return "Fulfulde";
        if (isChinese(call)) return "Chinese";
        return "English";
    }

    private File getActiveDb(File dir, PluginCall call) {
        if (isHausa(call)) return new File(dir, "lexica_hausaSQLite.db");
        if (isYoruba(call)) return new File(dir, "lexica_yorubaSQLite.db");
        if (isArabic(call)) return new File(dir, "lexica_arabicSQLite.db");
        if (isFrench(call)) return new File(dir, "lexica_frenchSQLite.db");
        if (isFulfulde(call)) return new File(dir, "lexica_fulfuldeSQLite.db");
        if (isChinese(call)) return new File(dir, "lexica_chineseSQLite.db");
        return new File(dir, ACTIVE_DB_NAME);
    }

    private File getTargetDb(File dir, PluginCall call) {
        if (isExtendedLayer(call)) {
            return getExtendedDb(dir, call);
        }
        return getActiveDb(dir, call);
    }

    private File getTmpDb(File dir, PluginCall call) {
        if (isExtendedLayer(call)) {
            if (isHausa(call)) return new File(dir, "lexica_hausa_extended.db.tmp");
            if (isYoruba(call)) return new File(dir, "lexica_yoruba_extended.db.tmp");
            if (isArabic(call)) return new File(dir, "lexica_arabic_extended.db.tmp");
            if (isFrench(call)) return new File(dir, "lexica_french_extended.db.tmp");
            if (isFulfulde(call)) return new File(dir, "lexica_fulfulde_extended.db.tmp");
            if (isChinese(call)) return new File(dir, "lexica_chinese_extended.db.tmp");
            return new File(dir, "lexica_english_extended.db.tmp");
        }
        if (isHausa(call)) return new File(dir, "lexica_hausaSQLite.db.tmp");
        if (isYoruba(call)) return new File(dir, "lexica_yorubaSQLite.db.tmp");
        if (isArabic(call)) return new File(dir, "lexica_arabicSQLite.db.tmp");
        if (isFrench(call)) return new File(dir, "lexica_frenchSQLite.db.tmp");
        if (isFulfulde(call)) return new File(dir, "lexica_fulfuldeSQLite.db.tmp");
        if (isChinese(call)) return new File(dir, "lexica_chineseSQLite.db.tmp");
        return new File(dir, TMP_DB_NAME);
    }

    private File getBakDb(File dir, PluginCall call) {
        if (isExtendedLayer(call)) {
            if (isHausa(call)) return new File(dir, "lexica_hausa_extended.db.bak");
            if (isYoruba(call)) return new File(dir, "lexica_yoruba_extended.db.bak");
            if (isArabic(call)) return new File(dir, "lexica_arabic_extended.db.bak");
            if (isFrench(call)) return new File(dir, "lexica_french_extended.db.bak");
            if (isFulfulde(call)) return new File(dir, "lexica_fulfulde_extended.db.bak");
            if (isChinese(call)) return new File(dir, "lexica_chinese_extended.db.bak");
            return new File(dir, "lexica_english_extended.db.bak");
        }
        if (isHausa(call)) return new File(dir, "lexica_hausaSQLite.db.bak");
        if (isYoruba(call)) return new File(dir, "lexica_yorubaSQLite.db.bak");
        if (isArabic(call)) return new File(dir, "lexica_arabicSQLite.db.bak");
        if (isFrench(call)) return new File(dir, "lexica_frenchSQLite.db.bak");
        if (isFulfulde(call)) return new File(dir, "lexica_fulfuldeSQLite.db.bak");
        if (isChinese(call)) return new File(dir, "lexica_chineseSQLite.db.bak");
        return new File(dir, BACKUP_DB_NAME);
    }

    private File getPartGz(File dir, PluginCall call) {
        if (isExtendedLayer(call)) {
            if (isHausa(call)) return new File(dir, "lexica_hausa_extended.db.gz.part");
            if (isYoruba(call)) return new File(dir, "lexica_yoruba_extended.db.gz.part");
            if (isArabic(call)) return new File(dir, "lexica_arabic_extended.db.gz.part");
            if (isFrench(call)) return new File(dir, "lexica_french_extended.db.gz.part");
            if (isFulfulde(call)) return new File(dir, "lexica_fulfulde_extended.db.gz.part");
            if (isChinese(call)) return new File(dir, "lexica_chinese_extended.db.gz.part");
            return new File(dir, "lexica_english_extended.db.gz.part");
        }
        if (isHausa(call)) return new File(dir, "lexica_hausa.db.gz.part");
        if (isYoruba(call)) return new File(dir, "lexica_yoruba.db.gz.part");
        if (isArabic(call)) return new File(dir, "lexica_arabic.db.gz.part");
        if (isFrench(call)) return new File(dir, "lexica_french.db.gz.part");
        if (isFulfulde(call)) return new File(dir, "lexica_fulfulde.db.gz.part");
        if (isChinese(call)) return new File(dir, "lexica_chinese.db.gz.part");
        return new File(dir, PART_GZ_NAME);
    }

    private File getMetaFile(File dir, PluginCall call) {
        if (isExtendedLayer(call)) {
            if (isHausa(call)) return new File(dir, "lexica_hausa_extended.db.gz.meta.json");
            if (isYoruba(call)) return new File(dir, "lexica_yoruba_extended.db.gz.meta.json");
            if (isArabic(call)) return new File(dir, "lexica_arabic_extended.db.gz.meta.json");
            if (isFrench(call)) return new File(dir, "lexica_french_extended.db.gz.meta.json");
            if (isFulfulde(call)) return new File(dir, "lexica_fulfulde_extended.db.gz.meta.json");
            if (isChinese(call)) return new File(dir, "lexica_chinese_extended.db.gz.meta.json");
            return new File(dir, "lexica_english_extended.db.gz.meta.json");
        }
        if (isHausa(call)) return new File(dir, "lexica_hausa.db.gz.meta.json");
        if (isYoruba(call)) return new File(dir, "lexica_yoruba.db.gz.meta.json");
        if (isArabic(call)) return new File(dir, "lexica_arabic.db.gz.meta.json");
        if (isFrench(call)) return new File(dir, "lexica_french.db.gz.meta.json");
        if (isFulfulde(call)) return new File(dir, "lexica_fulfulde.db.gz.meta.json");
        if (isChinese(call)) return new File(dir, "lexica_chinese.db.gz.meta.json");
        return new File(dir, META_FILE_NAME);
    }

    private File getExtendedDb(File dir, PluginCall call) {
        if (isHausa(call)) return new File(dir, "lexica_hausa_extended.db");
        if (isYoruba(call)) return new File(dir, "lexica_yoruba_extended.db");
        if (isArabic(call)) return new File(dir, "lexica_arabic_extended.db");
        if (isFrench(call)) return new File(dir, "lexica_french_extended.db");
        if (isFulfulde(call)) return new File(dir, "lexica_fulfulde_extended.db");
        if (isChinese(call)) return new File(dir, "lexica_chinese_extended.db");
        return new File(dir, EXTENDED_DB_NAME);
    }

    private PackSpec findPackSpecByArchiveEntry(String entryName) {
        if (entryName == null || entryName.isEmpty()) return null;
        for (PackSpec spec : ALL_PACK_SPECS) {
            if (spec.archiveEntry.equals(entryName)) {
                return spec;
            }
        }
        return null;
    }

    private PackSpec findPackSpecByFilename(String filename) {
        if (filename == null || filename.isEmpty()) return null;
        for (PackSpec spec : ALL_PACK_SPECS) {
            if (spec.filename.equals(filename)) {
                return spec;
            }
        }
        return null;
    }

    private Set<String> parseLanguageSet(PluginCall call, String key) {
        try {
            JSONArray arr = call.getArray(key);
            if (arr == null || arr.length() == 0) return null;
            Set<String> set = new HashSet<>();
            for (int i = 0; i < arr.length(); i++) {
                String code = arr.optString(i, "").trim().toLowerCase(Locale.US);
                if (!code.isEmpty()) set.add(code);
            }
            return set.isEmpty() ? null : set;
        } catch (Exception ignored) {
            return null;
        }
    }

    private void deleteDirectoryRecursive(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File c : children) {
                if (c.isDirectory()) {
                    deleteDirectoryRecursive(c);
                } else {
                    deleteIfExists(c);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        dir.delete();
    }

    @PluginMethod
    public void getPackStatus(PluginCall call) {
        statusExecutor.execute(() -> {
            try {
                File dir = getPacksDir();
                File activeDb = getActiveDb(dir, call);
                File partGz = getPartGz(dir, call);
                long availableBytes = getAvailableStorageBytes(dir);

                JSObject res = new JSObject();
                res.put("dbPath", activeDb.getAbsolutePath());
                res.put("availableBytes", availableBytes);
                res.put("partialBytes", partGz.exists() ? partGz.length() : 0L);
                res.put("inProgress", installInProgress.get());

                if (activeDb.exists() && activeDb.length() > 0) {
                    res.put("dbSizeBytes", activeDb.length());
                    try {
                        JSObject meta = validateStagingDatabaseFast(activeDb);
                        res.put("installed", meta.optInt("accepted_entries", 0) > 0);
                        populateLayerSummary(res, meta, dir, false);
                    } catch (Exception dbErr) {
                        res.put("installed", false);
                        res.put("extendedInstalled", false);
                        res.put("extendedDbPath", "");
                        res.put("extendedDbSizeBytes", 0L);
                        res.put("error", dbErr.getMessage());
                    }
                } else {
                    res.put("installed", false);
                    res.put("dbSizeBytes", 0L);
                    res.put("extendedInstalled", false);
                    res.put("extendedDbPath", "");
                    res.put("extendedDbSizeBytes", 0L);
                }

                call.resolve(res);
            } catch (Exception e) {
                call.reject("PACK_STATUS_ERROR: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void installPack(PluginCall call) {
        String downloadUrl = headerOrEmpty(call.getString("url", ""));
        String compressedSha256 = headerOrEmpty(call.getString("compressedSha256", ""));
        String uncompressedSha256 = headerOrEmpty(call.getString("uncompressedSha256", ""));
        String expectedPackVersion = headerOrEmpty(call.getString("packVersion", ""));
        boolean forceReinstall = Boolean.TRUE.equals(call.getBoolean("forceReinstall", false));
        // Note: Capacitor PluginCall.getLong() returns defaultValue when org.json parses <=2GB integers as Integer.
        long compressedSizeBytes = extractPositiveLong(call, "compressedSizeBytes");
        long uncompressedSizeBytes = extractPositiveLong(call, "uncompressedSizeBytes");

        List<String> invalidFields = new ArrayList<>();
        if (downloadUrl.isEmpty() || !downloadUrl.toLowerCase(Locale.US).startsWith("https://")) {
            invalidFields.add("url");
        }
        if (!SHA256_HEX_PATTERN.matcher(compressedSha256).matches()) {
            invalidFields.add("compressedSha256");
        }
        if (!SHA256_HEX_PATTERN.matcher(uncompressedSha256).matches()) {
            invalidFields.add("uncompressedSha256");
        }
        if (compressedSizeBytes <= 0L) {
            invalidFields.add("compressedSizeBytes");
        }
        if (uncompressedSizeBytes <= 0L) {
            invalidFields.add("uncompressedSizeBytes");
        }
        if (!invalidFields.isEmpty()) {
            call.reject(
                "INVALID_MANIFEST: Invalid or missing pack manifest field(s): " + String.join(", ", invalidFields) + ".",
                "INVALID_MANIFEST"
            );
            return;
        }

        if (backupInProgress.get()) {
            call.reject("BACKUP_IN_PROGRESS: Wait for the active backup/restore operation to finish.", "BACKUP_IN_PROGRESS");
            return;
        }

        if (!installInProgress.compareAndSet(false, true)) {
            call.reject("INSTALL_IN_PROGRESS: Another dictionary pack installation is already running.", "INSTALL_IN_PROGRESS");
            return;
        }
        cancelRequested.set(false);

        executor.execute(() -> {
            File dir = getPacksDir();
            boolean extendedLayer = isExtendedLayer(call);
            String label = getPackDisplayLabel(call);
            File coreDb = getActiveDb(dir, call);
            File targetDb = getTargetDb(dir, call);
            File tmpDb = getTmpDb(dir, call);
            File bakDb = getBakDb(dir, call);
            File partGz = getPartGz(dir, call);
            File metaFile = getMetaFile(dir, call);

            try {
                // Step 0: Duplicate-version download guard — reuse verified local DB without network I/O
                if (!forceReinstall
                        && targetDb.exists()
                        && targetDb.length() == uncompressedSizeBytes
                        && !expectedPackVersion.isEmpty()) {
                    try {
                        JSObject existingSummary = extendedLayer
                            ? validateExtendedDatabase(targetDb)
                            : validateStagingDatabase(targetDb);
                        String installedVersion = existingSummary.optString("pack_version", "");
                        boolean hasContent = extendedLayer
                            ? existingSummary.optInt("total_senses", 0) > 0 || existingSummary.optInt("schema_version", 0) >= 3
                            : existingSummary.optInt("accepted_entries", 0) > 0;
                        if (expectedPackVersion.equals(installedVersion) && hasContent) {
                            JSObject result = new JSObject();
                            JSObject coreSummary = extendedLayer && coreDb.exists()
                                ? readDbSummary(coreDb)
                                : existingSummary;
                            result.put("installed", coreDb.exists() && coreDb.length() > 0);
                            result.put("alreadyInstalled", true);
                            result.put("dbPath", coreDb.getAbsolutePath());
                            result.put("dbSizeBytes", coreDb.exists() ? coreDb.length() : 0L);
                            populateLayerSummary(result, coreSummary, dir);
                            call.resolve(result);
                            return;
                        }
                    } catch (Exception ignored) {
                        // Existing DB failed verification or differed; proceed cleanly to staged upgrade/reinstall.
                    }
                }

                // Step 1: Check available storage before starting/resuming
                long existingPartBytes = partGz.exists() ? partGz.length() : 0L;
                long remainingDownload = Math.max(0L, compressedSizeBytes - existingPartBytes);
                long requiredBytes = remainingDownload + uncompressedSizeBytes + STORAGE_SAFETY_MARGIN_BYTES;
                long availableBytes = getAvailableStorageBytes(dir);

                if (availableBytes < requiredBytes) {
                    JSObject errData = new JSObject();
                    errData.put("availableBytes", availableBytes);
                    errData.put("requiredBytes", requiredBytes);
                    call.reject(
                        String.format(
                            Locale.US,
                            "Insufficient storage space. Available: %.1f MB, Required: %.1f MB.",
                            availableBytes / (1024.0 * 1024.0),
                            requiredBytes / (1024.0 * 1024.0)
                        ),
                        "INSUFFICIENT_STORAGE",
                        errData
                    );
                    return;
                }

                // Step 2: Resumable streaming download with HTTP Range + ETag validation
                emitProgress("downloading", existingPartBytes, compressedSizeBytes, "Preparing " + label + " download...");
                downloadWithResume(downloadUrl, compressedSizeBytes, partGz, metaFile, label);

                if (cancelRequested.get()) {
                    call.reject("Download paused. Partial file kept for safe resume.", "DOWNLOAD_CANCELLED");
                    return;
                }

                // Step 3: Verify compressed archive SHA-256
                emitProgress("verifying_archive", compressedSizeBytes, compressedSizeBytes, "Verifying compressed archive checksum...");
                String actualCompressedSha = computeFileSha256(partGz);
                if (!actualCompressedSha.equalsIgnoreCase(compressedSha256)) {
                    deleteIfExists(partGz);
                    deleteIfExists(metaFile);
                    call.reject(
                        "Downloaded archive SHA-256 verification failed. Expected " + compressedSha256 + " but got " + actualCompressedSha,
                        "CHECKSUM_MISMATCH_COMPRESSED"
                    );
                    return;
                }

                // Step 4: Native streaming gunzip directly to staging file + compute uncompressed SHA-256
                deleteIfExists(tmpDb);
                emitProgress("extracting", 0L, uncompressedSizeBytes, "Extracting SQLite dictionary...");
                String actualUncompressedSha;
                try {
                    actualUncompressedSha = extractGzipAndHash(partGz, tmpDb, uncompressedSizeBytes);
                } catch (Exception extractErr) {
                    deleteIfExists(tmpDb);
                    deleteIfExists(partGz);
                    deleteIfExists(metaFile);
                    throw extractErr;
                }

                // Step 5: Verify uncompressed SQLite SHA-256
                emitProgress("verifying_database", uncompressedSizeBytes, uncompressedSizeBytes, "Verifying database SHA-256 checksum...");
                if (!actualUncompressedSha.equalsIgnoreCase(uncompressedSha256)) {
                    deleteIfExists(tmpDb);
                    deleteIfExists(partGz);
                    deleteIfExists(metaFile);
                    call.reject(
                        "Extracted SQLite database SHA-256 verification failed.",
                        "CHECKSUM_MISMATCH_UNCOMPRESSED"
                    );
                    return;
                }

                // Step 6: Run SQLite integrity & schema validation on staging DB before activation
                emitProgress("verifying_integrity", uncompressedSizeBytes, uncompressedSizeBytes, "Running SQLite integrity checks...");
                JSObject dbSummary;
                try {
                    dbSummary = extendedLayer ? validateExtendedDatabase(tmpDb) : validateStagingDatabase(tmpDb);
                } catch (Exception integrityErr) {
                    deleteIfExists(tmpDb);
                    deleteIfExists(partGz);
                    deleteIfExists(metaFile);
                    throw integrityErr;
                }

                // Step 7: Atomic swap preserving active DB until tmpDb replaces it cleanly
                emitProgress(
                    "activating",
                    uncompressedSizeBytes,
                    uncompressedSizeBytes,
                    "Activating offline " + label + (extendedLayer ? " Extended" : "") + " dictionary..."
                );
                atomicReplaceDatabase(tmpDb, targetDb, bakDb);

                // Clean up temporary/compressed staging files after confirmed activation
                deleteIfExists(partGz);
                deleteIfExists(metaFile);

                JSObject result = new JSObject();
                JSObject coreSummary = extendedLayer && coreDb.exists() ? readDbSummary(coreDb) : dbSummary;
                result.put("installed", coreDb.exists() && coreDb.length() > 0);
                result.put("alreadyInstalled", false);
                result.put("dbPath", coreDb.getAbsolutePath());
                result.put("dbSizeBytes", coreDb.exists() ? coreDb.length() : 0L);
                populateLayerSummary(result, coreSummary, dir);
                call.resolve(result);
            } catch (CancelledException ce) {
                call.reject("Download paused. Partial file kept for safe resume.", "DOWNLOAD_CANCELLED");
            } catch (Exception e) {
                deleteIfExists(tmpDb);
                call.reject("PACK_INSTALL_FAILED: " + e.getMessage(), "PACK_INSTALL_FAILED", e);
            } finally {
                installInProgress.set(false);
            }
        });
    }

    @PluginMethod
    public void cancelInstall(PluginCall call) {
        cancelRequested.set(true);
        JSObject res = new JSObject();
        res.put("cancelled", true);
        call.resolve(res);
    }

    @PluginMethod
    public void removePack(PluginCall call) {
        if (installInProgress.get() || backupInProgress.get()) {
            call.reject("Cannot remove pack while installation or backup is active.", "INSTALL_IN_PROGRESS");
            return;
        }
        executor.execute(() -> {
            try {
                File dir = getPacksDir();
                if (isExtendedLayer(call)) {
                    deleteIfExists(getExtendedDb(dir, call));
                    deleteIfExists(getTmpDb(dir, call));
                    deleteIfExists(getBakDb(dir, call));
                    deleteIfExists(getPartGz(dir, call));
                    deleteIfExists(getMetaFile(dir, call));
                } else {
                    deleteIfExists(getActiveDb(dir, call));
                    deleteIfExists(getTmpDb(dir, call));
                    deleteIfExists(getBakDb(dir, call));
                    deleteIfExists(getPartGz(dir, call));
                    deleteIfExists(getMetaFile(dir, call));
                    deleteIfExists(getExtendedDb(dir, call));
                }
                JSObject res = new JSObject();
                res.put("removed", true);
                res.put("availableBytes", getAvailableStorageBytes(dir));
                call.resolve(res);
            } catch (Exception e) {
                call.reject("PACK_REMOVE_FAILED: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void verifyInstalledPack(PluginCall call) {
        executor.execute(() -> {
            try {
                File dir = getPacksDir();
                boolean extendedLayer = isExtendedLayer(call);
                File coreDb = getActiveDb(dir, call);
                File targetDb = getTargetDb(dir, call);
                if (!targetDb.exists()) {
                    call.reject("Dictionary pack database is not installed.", "NOT_INSTALLED");
                    return;
                }
                JSObject targetSummary = extendedLayer
                    ? validateExtendedDatabase(targetDb)
                    : validateStagingDatabase(targetDb);
                JSObject coreSummary = extendedLayer && coreDb.exists()
                    ? readDbSummary(coreDb)
                    : targetSummary;
                JSObject summary = new JSObject();
                summary.put("installed", coreDb.exists() && coreDb.length() > 0);
                summary.put("dbPath", coreDb.getAbsolutePath());
                summary.put("dbSizeBytes", coreDb.exists() ? coreDb.length() : 0L);
                populateLayerSummary(summary, coreSummary, dir);
                call.resolve(summary);
            } catch (Exception e) {
                call.reject("INTEGRITY_CHECK_FAILED: " + e.getMessage(), "SQLITE_INTEGRITY_FAILED", e);
            }
        });
    }

    @PluginMethod
    public void getMemoryMetrics(PluginCall call) {
        try {
            Runtime rt = Runtime.getRuntime();
            ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo memInfo = new ActivityManager.MemoryInfo();
            if (am != null) {
                am.getMemoryInfo(memInfo);
            }
            JSObject res = new JSObject();
            res.put("javaHeapUsedBytes", rt.totalMemory() - rt.freeMemory());
            res.put("javaHeapMaxBytes", rt.maxMemory());
            res.put("nativeHeapAllocatedBytes", Debug.getNativeHeapAllocatedSize());
            res.put("systemAvailMemBytes", memInfo.availMem);
            res.put("systemTotalMemBytes", memInfo.totalMem);
            res.put("lowMemory", memInfo.lowMemory);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("MEMORY_METRICS_ERROR: " + e.getMessage(), e);
        }
    }

    private File getLibraryDir() {
        File dir = new File(getContext().getNoBackupFilesDir(), LIBRARY_SUBDIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private String readAssetTextIfExists(String assetPath) {
        try (InputStream is = getContext().getAssets().open(assetPath);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            int total = 0;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > MAX_JSON_ENTRY_BYTES) {
                    return null;
                }
                baos.write(buf, 0, n);
            }
            return new String(baos.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException ignored) {
            return null;
        }
    }

    private JSONObject loadLibraryManifest() {
        // Assignment 037: The APK's own bundled dictionary-library/manifest.json is authoritative.
        String assetJson = readAssetTextIfExists(LIBRARY_MANIFEST_ASSET);
        if (assetJson != null && !assetJson.trim().isEmpty()) {
            try {
                return new JSONObject(assetJson);
            } catch (Exception ignored) {
            }
        }
        File importedManifest = new File(getLibraryDir(), "manifest.json");
        if (importedManifest.exists() && importedManifest.length() > 0L) {
            try {
                return new JSONObject(readTextFile(importedManifest));
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private String resolvePackApkAssetPath(JSONObject packObj) {
        if (packObj == null) return "";
        String apkAssetPath = packObj.optString("apkAssetPath", "");
        if (!apkAssetPath.isEmpty()) return apkAssetPath;
        String assetPath = packObj.optString("assetPath", "");
        if (!assetPath.isEmpty()) {
            return assetPath.endsWith(".bin") ? assetPath : assetPath + ".bin";
        }
        return "";
    }

    private boolean isValidGzipStream(InputStream is) {
        try {
            int b0 = is.read();
            int b1 = is.read();
            return b0 == 0x1f && b1 == 0x8b;
        } catch (IOException e) {
            return false;
        }
    }

    private String findExistingApkAssetPath(String preferredPath, String fallbackPath) {
        String[] candidates = new String[] { preferredPath, fallbackPath };
        for (String candidate : candidates) {
            if (candidate == null || candidate.isEmpty()) continue;
            if (candidate.contains("..") || candidate.contains("\\") || candidate.startsWith("/")) continue;
            try (InputStream is = getContext().getAssets().open(candidate)) {
                if (is != null && isValidGzipStream(is)) {
                    return candidate;
                }
            } catch (IOException ignored) {
            }
        }
        return null;
    }

    /**
     * Checks whether a library asset is physically bundled in the APK (verified by GZIP magic bytes)
     * or optionally present in lexica_library/. Always prioritizes bundled APK assets.
     * Returns "bundled-apk", "companion-imported", or null.
     */
    private String getLibraryAssetSource(String assetPath) {
        if (assetPath == null || assetPath.isEmpty()) return null;
        if (assetPath.contains("..") || assetPath.contains("\\") || assetPath.startsWith("/")) return null;
        String altPath = assetPath.endsWith(".bin")
            ? assetPath.substring(0, assetPath.length() - 4)
            : assetPath + ".bin";
        if (findExistingApkAssetPath(assetPath, altPath) != null) {
            return "bundled-apk";
        }
        String rel = assetPath.startsWith("dictionary-library/")
            ? assetPath.substring("dictionary-library/".length())
            : assetPath;
        String relGz = rel.endsWith(".bin") ? rel.substring(0, rel.length() - 4) : rel;
        for (String r : new String[] { relGz, rel }) {
            File companionFile = new File(getLibraryDir(), r);
            if (companionFile.isFile() && companionFile.length() > 0L) {
                return "companion-imported";
            }
        }
        return null;
    }

    private InputStream openLibraryAssetStream(String assetPath, String sourceKind) throws IOException {
        if (assetPath == null || assetPath.contains("..") || assetPath.contains("\\") || assetPath.startsWith("/")) {
            throw new IOException("Unsafe library asset path: " + assetPath);
        }
        if ("companion-imported".equals(sourceKind)) {
            String rel = assetPath.startsWith("dictionary-library/")
                ? assetPath.substring("dictionary-library/".length())
                : assetPath;
            String relGz = rel.endsWith(".bin") ? rel.substring(0, rel.length() - 4) : rel;
            File companionFile = new File(getLibraryDir(), relGz);
            if (!companionFile.isFile()) {
                companionFile = new File(getLibraryDir(), rel);
            }
            return new BufferedInputStream(new FileInputStream(companionFile), IO_BUFFER_SIZE);
        }
        String altPath = assetPath.endsWith(".bin")
            ? assetPath.substring(0, assetPath.length() - 4)
            : assetPath + ".bin";
        String resolved = findExistingApkAssetPath(assetPath, altPath);
        if (resolved == null) {
            throw new IOException("Bundled APK asset not found or invalid gzip: " + assetPath);
        }
        return new BufferedInputStream(getContext().getAssets().open(resolved), IO_BUFFER_SIZE);
    }

    private JSONObject findLibraryPackRecord(JSONObject libManifest, String lang, String layer) {
        if (libManifest == null) return null;
        JSONArray langs = libManifest.optJSONArray("languages");
        if (langs == null) return null;
        for (int i = 0; i < langs.length(); i++) {
            JSONObject langObj = langs.optJSONObject(i);
            if (langObj == null) continue;
            if (lang.equalsIgnoreCase(langObj.optString("code", ""))) {
                return langObj.optJSONObject(layer);
            }
        }
        return null;
    }

    private JSONObject findLibraryPackByInstalledFilename(JSONObject libManifest, String installedFilename) {
        if (libManifest == null || installedFilename == null) return null;
        JSONArray langs = libManifest.optJSONArray("languages");
        if (langs == null) return null;
        for (int i = 0; i < langs.length(); i++) {
            JSONObject langObj = langs.optJSONObject(i);
            if (langObj == null) continue;
            for (String layer : new String[] { "core", "extended" }) {
                JSONObject p = langObj.optJSONObject(layer);
                if (p != null && installedFilename.equals(p.optString("installedFilename", ""))) {
                    return p;
                }
            }
        }
        return null;
    }

    /**
     * Streams a compressed .db.gz asset directly from APK assets or lexica_library/ into outFile
     * via a 32 KB buffer, verifying compressed SHA-256 and uncompressed SHA-256 on the fly.
     * Never loads the database into RAM.
     */
    private long streamDecompressLibraryAsset(
        String assetPath,
        String sourceKind,
        String expectedCompressedSha,
        long expectedUncompressedBytes,
        String expectedUncompressedSha,
        File outFile,
        String label
    ) throws Exception {
        MessageDigest compDigest = MessageDigest.getInstance("SHA-256");
        MessageDigest rawDigest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[IO_BUFFER_SIZE];
        long totalOut = 0L;
        long lastEmitMs = 0L;
        long progressTotal = expectedUncompressedBytes > 0L ? expectedUncompressedBytes : 10_000_000L;

        try (InputStream baseIn = openLibraryAssetStream(assetPath, sourceKind)) {
            InputStream hashingIn = new InputStream() {
                @Override
                public int read() throws IOException {
                    int b = baseIn.read();
                    if (b >= 0) compDigest.update((byte) b);
                    return b;
                }

                @Override
                public int read(byte[] b, int off, int len) throws IOException {
                    int n = baseIn.read(b, off, len);
                    if (n > 0) compDigest.update(b, off, n);
                    return n;
                }
            };
            try (GZIPInputStream gzin = new GZIPInputStream(hashingIn, IO_BUFFER_SIZE);
                 FileOutputStream fos = new FileOutputStream(outFile, false)) {
                int n;
                while ((n = gzin.read(buf)) != -1) {
                    if (cancelRequested.get()) {
                        throw new InterruptedException("Extraction cancelled by user.");
                    }
                    rawDigest.update(buf, 0, n);
                    fos.write(buf, 0, n);
                    totalOut += n;
                    long now = System.currentTimeMillis();
                    if (now - lastEmitMs >= 160 || totalOut >= progressTotal) {
                        lastEmitMs = now;
                        emitProgress(
                            "extracting",
                            Math.min(totalOut, progressTotal),
                            progressTotal,
                            "Extracting " + label + " offline..."
                        );
                    }
                }
                fos.getFD().sync();
            }
        }

        String actualCompSha = toHex(compDigest.digest());
        String actualRawSha = toHex(rawDigest.digest());
        if (expectedCompressedSha != null && !expectedCompressedSha.isEmpty()
                && !expectedCompressedSha.equalsIgnoreCase(actualCompSha)) {
            throw new IOException("Compressed SHA-256 mismatch for " + label + ".");
        }
        if (expectedUncompressedBytes > 0L && totalOut != expectedUncompressedBytes) {
            throw new IOException("Uncompressed size mismatch for " + label + ": got " + totalOut + ", expected " + expectedUncompressedBytes);
        }
        if (expectedUncompressedSha != null && !expectedUncompressedSha.isEmpty()
                && !expectedUncompressedSha.equalsIgnoreCase(actualRawSha)) {
            throw new IOException("Uncompressed SHA-256 mismatch for " + label + ".");
        }
        return totalOut;
    }

    /**
     * Reports the unified offline dictionary library status across all 7 languages,
     * distinguishing "bundled-apk", "companion-imported", and "download-required" packs
     * alongside actual installed SQLite DB sizes on disk.
     */
    @PluginMethod
    public void getOfflineLibraryStatus(PluginCall call) {
        statusExecutor.execute(() -> {
            try {
                File packsDir = getPacksDir();
                JSONObject libManifest = loadLibraryManifest();
                File companionManifestFile = new File(getLibraryDir(), "manifest.json");
                boolean hasCompanionManifest = companionManifestFile.isFile() && companionManifestFile.length() > 0L;

                JSONArray langsOut = new JSONArray();
                long totalInstalledBytes = 0L;
                long totalLocalCompressedBytes = 0L;
                long bundledCompressedBytes = 0L;
                int totalLibraryPacks = 0;
                int bundledCount = 0;
                int companionCount = 0;

                if (libManifest != null) {
                    JSONArray langs = libManifest.optJSONArray("languages");
                    if (langs != null) {
                        for (int i = 0; i < langs.length(); i++) {
                            JSONObject langObj = langs.optJSONObject(i);
                            if (langObj == null) continue;
                            JSONObject outLang = new JSONObject(langObj.toString());
                            for (String layer : new String[] { "core", "extended" }) {
                                JSONObject p = outLang.optJSONObject(layer);
                                if (p == null) continue;
                                totalLibraryPacks += 1;
                                String assetPath = resolvePackApkAssetPath(p);
                                String sourceKind = getLibraryAssetSource(assetPath);
                                String installedFilename = p.optString("installedFilename", "");
                                File activeDb = new File(packsDir, installedFilename);
                                boolean installed = activeDb.isFile() && activeDb.length() > 0L;
                                long installedBytes = installed ? activeDb.length() : 0L;
                                long compBytes = p.optLong("compressedSizeBytes", 0L);

                                p.put("localSource", sourceKind != null ? sourceKind : "unavailable");
                                p.put("locallyAvailable", sourceKind != null);
                                p.put("installed", installed);
                                p.put("installedBytes", installedBytes);
                                if (installed) totalInstalledBytes += installedBytes;
                                if (sourceKind != null) {
                                    totalLocalCompressedBytes += compBytes;
                                    if ("bundled-apk".equals(sourceKind)) {
                                        bundledCount += 1;
                                        bundledCompressedBytes += compBytes;
                                    }
                                    if ("companion-imported".equals(sourceKind)) companionCount += 1;
                                }
                            }
                            langsOut.put(outLang);
                        }
                    }
                }

                JSObject res = new JSObject();
                res.put("manifestLoaded", libManifest != null);
                res.put("libraryVersion", libManifest != null ? libManifest.optString("libraryVersion", "") : "");
                res.put("hasCompanionLibrary", hasCompanionManifest);
                res.put("totalLibraryPacks", totalLibraryPacks);
                res.put("bundledPacksCount", bundledCount);
                res.put("bundledCompressedBytes", bundledCompressedBytes);
                res.put("isFullBundle", totalLibraryPacks > 0 && bundledCount == totalLibraryPacks);
                res.put("companionPacksCount", companionCount);
                res.put("totalInstalledBytes", totalInstalledBytes);
                res.put("totalLocalCompressedBytes", totalLocalCompressedBytes);
                res.put("availableStorageBytes", getAvailableStorageBytes(packsDir));
                res.put("languages", langsOut);
                if (libManifest != null) {
                    res.put("distributionStrategy", libManifest.optJSONObject("distributionStrategy"));
                    res.put("totals", libManifest.optJSONObject("totals"));
                    res.put("unavailablePacks", libManifest.optJSONArray("unavailablePacks"));
                }
                call.resolve(res);
            } catch (Exception e) {
                call.reject("LIBRARY_STATUS_FAILED: " + e.getMessage(), "LIBRARY_STATUS_FAILED", e);
            }
        });
    }

    /**
     * Imports a single Companion Offline Dictionary Archive (lexica-dictionary-library-v*.zip)
     * into private no_backup/lexica_library/ via SAF streaming copy + SHA-256 verification.
     */
    @PluginMethod
    public void importLibraryArchive(PluginCall call) {
        if (installInProgress.get()) {
            call.reject("INSTALL_IN_PROGRESS: Wait for active extraction/download to finish.", "INSTALL_IN_PROGRESS");
            return;
        }
        if (!backupInProgress.compareAndSet(false, true)) {
            call.reject("BACKUP_IN_PROGRESS: Another archive operation is already in progress.", "BACKUP_IN_PROGRESS");
            return;
        }
        cancelRequested.set(false);
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(
                Intent.EXTRA_MIME_TYPES,
                new String[] { "application/zip", "application/x-zip-compressed", "application/octet-stream", "*/*" }
            );
            startActivityForResult(call, intent, "handleImportLibraryArchiveResult");
        } catch (Exception e) {
            backupInProgress.set(false);
            call.reject("LIBRARY_PICKER_FAILED: " + e.getMessage(), "LIBRARY_PICKER_FAILED", e);
        }
    }

    @ActivityCallback
    private void handleImportLibraryArchiveResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            backupInProgress.set(false);
            return;
        }
        if (result == null
                || result.getResultCode() != Activity.RESULT_OK
                || result.getData() == null
                || result.getData().getData() == null) {
            backupInProgress.set(false);
            call.reject("Library archive import cancelled.", "LIBRARY_IMPORT_CANCELLED");
            return;
        }
        final Uri sourceUri = result.getData().getData();
        executor.execute(() -> {
            File libDir = getLibraryDir();
            File stageDir = new File(libDir, LIBRARY_STAGE_SUBDIR);
            try {
                deleteDirectoryRecursive(stageDir);
                if (!stageDir.mkdirs() && !stageDir.exists()) {
                    throw new IOException("Unable to create library staging directory.");
                }
                emitProgress("importing_library", 0L, 100L, "Reading Companion Offline Dictionary Archive...");

                String manifestJson = null;
                Map<String, String> extractedShaByAsset = new HashMap<>();
                byte[] buf = new byte[IO_BUFFER_SIZE];

                try (InputStream rawIn = getContext().getContentResolver().openInputStream(sourceUri)) {
                    if (rawIn == null) {
                        throw new IOException("Unable to open selected companion archive.");
                    }
                    try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(rawIn, IO_BUFFER_SIZE))) {
                        ZipEntry entry;
                        while ((entry = zis.getNextEntry()) != null) {
                            String name = entry.getName();
                            if (entry.isDirectory()) {
                                zis.closeEntry();
                                continue;
                            }
                            if (name.contains("..") || name.contains("\\") || name.startsWith("/")) {
                                throw new IOException("Unsafe path in companion archive: " + name);
                            }
                            if ("dictionary-library/manifest.json".equals(name)) {
                                manifestJson = new String(readSmallZipEntry(zis, MAX_JSON_ENTRY_BYTES), StandardCharsets.UTF_8);
                            } else if (name.startsWith("dictionary-library/") && name.endsWith(".db.gz")) {
                                String rel = name.substring("dictionary-library/".length());
                                File dst = new File(stageDir, rel);
                                File parent = dst.getParentFile();
                                if (parent != null && !parent.exists()) {
                                    //noinspection ResultOfMethodCallIgnored
                                    parent.mkdirs();
                                }
                                long avail = getAvailableStorageBytes(libDir);
                                long expectedSize = entry.getSize();
                                if (expectedSize > 0L && avail < expectedSize + STORAGE_SAFETY_MARGIN_BYTES) {
                                    throw new IOException("Insufficient storage space to import " + rel + ".");
                                }
                                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                                long written = 0L;
                                long lastEmitMs = 0L;
                                try (FileOutputStream fos = new FileOutputStream(dst, false)) {
                                    int n;
                                    while ((n = zis.read(buf)) != -1) {
                                        if (cancelRequested.get()) {
                                            throw new InterruptedException("Library import cancelled.");
                                        }
                                        digest.update(buf, 0, n);
                                        fos.write(buf, 0, n);
                                        written += n;
                                        long now = System.currentTimeMillis();
                                        if (now - lastEmitMs >= 200) {
                                            lastEmitMs = now;
                                            long denom = expectedSize > 0L ? expectedSize : 60_000_000L;
                                            emitProgress("importing_library", Math.min(written, denom), denom, "Importing " + dst.getName() + "...");
                                        }
                                    }
                                    fos.getFD().sync();
                                }
                                extractedShaByAsset.put(name, toHex(digest.digest()));
                            }
                            zis.closeEntry();
                        }
                    }
                }

                if (manifestJson == null) {
                    throw new IOException("Selected archive is missing dictionary-library/manifest.json.");
                }
                JSONObject manifest = new JSONObject(manifestJson);
                if (!"lexica-offline-dictionary-library".equals(manifest.optString("format", ""))) {
                    throw new IOException("Unrecognized companion library archive format.");
                }

                // Verify every declared asset's SHA-256 before moving anything into lexica_library/
                JSONArray langs = manifest.optJSONArray("languages");
                int verifiedCount = 0;
                if (langs != null) {
                    for (int i = 0; i < langs.length(); i++) {
                        JSONObject lObj = langs.optJSONObject(i);
                        if (lObj == null) continue;
                        for (String layer : new String[] { "core", "extended" }) {
                            JSONObject p = lObj.optJSONObject(layer);
                            if (p == null) continue;
                            String assetPath = p.optString("assetPath", "");
                            String expectedSha = p.optString("compressedSha256", "");
                            String actualSha = extractedShaByAsset.get(assetPath);
                            if (actualSha == null) {
                                continue;
                            }
                            if (!expectedSha.equalsIgnoreCase(actualSha)) {
                                throw new IOException("SHA-256 verification failed for " + assetPath + ".");
                            }
                            verifiedCount += 1;
                        }
                    }
                }

                if (verifiedCount == 0) {
                    throw new IOException("No verified dictionary packs were found inside the archive.");
                }

                // Move verified files atomically into lexica_library/
                for (String assetPath : extractedShaByAsset.keySet()) {
                    String rel = assetPath.substring("dictionary-library/".length());
                    File staged = new File(stageDir, rel);
                    File target = new File(libDir, rel);
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        parent.mkdirs();
                    }
                    deleteIfExists(target);
                    if (!staged.renameTo(target)) {
                        throw new IOException("Failed to activate imported library asset: " + rel);
                    }
                }
                writeTextFile(new File(libDir, "manifest.json"), manifestJson);

                JSObject res = new JSObject();
                res.put("imported", true);
                res.put("libraryVersion", manifest.optString("libraryVersion", ""));
                res.put("importedPacksCount", verifiedCount);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("LIBRARY_IMPORT_FAILED: " + e.getMessage(), "LIBRARY_IMPORT_FAILED", e);
            } finally {
                deleteDirectoryRecursive(stageDir);
                backupInProgress.set(false);
            }
        });
    }

    /**
     * Streams a single pack (Core or Extended) directly from the bundled APK assets or
     * imported Companion Archive into lexica_packs/, with SHA-256 verification, SQLite
     * PRAGMA quick_check, atomic activation, rollback, and cancellation support.
     * Never deletes the original compressed library asset.
     */
    @PluginMethod
    public void extractLibraryPack(PluginCall call) {
        String lang = headerOrEmpty(call.getString("lang", "")).toLowerCase(Locale.US);
        String packLayer = headerOrEmpty(call.getString("packLayer", "core")).toLowerCase(Locale.US);
        if (lang.isEmpty()) {
            call.reject("INVALID_ARGS: Missing lang parameter.", "INVALID_ARGS");
            return;
        }
        if (!"core".equals(packLayer) && !"extended".equals(packLayer)) {
            call.reject("INVALID_ARGS: packLayer must be 'core' or 'extended'.", "INVALID_ARGS");
            return;
        }
        if (!installInProgress.compareAndSet(false, true)) {
            call.reject("INSTALL_IN_PROGRESS: Another installation is already in progress.", "INSTALL_IN_PROGRESS");
            return;
        }
        cancelRequested.set(false);
        executor.execute(() -> {
            File tmpDb = null;
            try {
                JSONObject libManifest = loadLibraryManifest();
                JSONObject packObj = findLibraryPackRecord(libManifest, lang, packLayer);
                if (packObj == null) {
                    call.reject("PACK_NOT_IN_LIBRARY: " + lang + " " + packLayer + " is not in the offline library.", "PACK_NOT_IN_LIBRARY");
                    return;
                }
                String assetPath = resolvePackApkAssetPath(packObj);
                String sourceKind = getLibraryAssetSource(assetPath);
                if (sourceKind == null) {
                    call.reject(
                        "LIBRARY_ASSET_MISSING: " + lang + " " + packLayer + " is not available inside the installed APK.",
                        "LIBRARY_ASSET_MISSING"
                    );
                    return;
                }
                String installedFilename = packObj.optString("installedFilename", "");
                long expectedUncompressed = packObj.optLong("uncompressedSizeBytes", 0L);
                String expectedCompSha = packObj.optString("compressedSha256", "");
                String expectedRawSha = packObj.optString("uncompressedSha256", "");
                long requiredBytes = packObj.optLong("requiredFreeBytes", expectedUncompressed + STORAGE_SAFETY_MARGIN_BYTES);

                File dir = getPacksDir();
                long avail = getAvailableStorageBytes(dir);
                if (avail < requiredBytes) {
                    call.reject(
                        "INSUFFICIENT_STORAGE: Need at least " + (requiredBytes / (1024L * 1024L)) + " MB free to extract " + installedFilename + ".",
                        "INSUFFICIENT_STORAGE"
                    );
                    return;
                }

                String label = lang.toUpperCase(Locale.US) + " " + ("extended".equals(packLayer) ? "Extended" : "Core");
                File activeDb = new File(dir, installedFilename);
                tmpDb = new File(dir, installedFilename + ".extract.tmp");
                File bakDb = new File(dir, installedFilename + ".extract.bak");
                deleteIfExists(tmpDb);

                long extractedBytes = streamDecompressLibraryAsset(
                    assetPath,
                    sourceKind,
                    expectedCompSha,
                    expectedUncompressed,
                    expectedRawSha,
                    tmpDb,
                    label
                );

                emitProgress("verifying", extractedBytes, Math.max(1L, extractedBytes), "Verifying SQLite integrity for " + label + "...");
                JSObject summary = "extended".equals(packLayer)
                    ? validateExtendedDatabase(tmpDb)
                    : validateStagingDatabase(tmpDb);

                atomicReplaceDatabase(tmpDb, activeDb, bakDb);
                deleteIfExists(bakDb);
                emitProgress("complete", extractedBytes, Math.max(1L, extractedBytes), label + " installed offline.");

                JSObject res = new JSObject();
                res.put("installed", true);
                res.put("lang", lang);
                res.put("packLayer", packLayer);
                res.put("localSource", sourceKind);
                res.put("dbPath", activeDb.getAbsolutePath());
                res.put("dbSizeBytes", activeDb.length());
                populateLayerSummary(res, summary, dir);
                call.resolve(res);
            } catch (InterruptedException ie) {
                call.reject("Extraction cancelled.", "INSTALL_CANCELLED");
            } catch (Exception e) {
                call.reject("EXTRACTION_FAILED: " + e.getMessage(), "EXTRACTION_FAILED", e);
            } finally {
                if (tmpDb != null) deleteIfExists(tmpDb);
                installInProgress.set(false);
                cancelRequested.set(false);
            }
        });
    }

    /**
     * Batch sequential extraction of user-selected packs from the local offline library
     * (used by the First-Launch Dictionary Selection wizard).
     */
    @PluginMethod
    public void extractLibraryPacks(PluginCall call) {
        JSONArray requested = call.getArray("packs");
        if (requested == null || requested.length() == 0) {
            call.reject("INVALID_ARGS: Missing packs array.", "INVALID_ARGS");
            return;
        }
        if (!installInProgress.compareAndSet(false, true)) {
            call.reject("INSTALL_IN_PROGRESS: Another installation is already in progress.", "INSTALL_IN_PROGRESS");
            return;
        }
        cancelRequested.set(false);
        executor.execute(() -> {
            JSONArray resultsArr = new JSONArray();
            JSONArray errorsArr = new JSONArray();
            File dir = getPacksDir();
            try {
                JSONObject libManifest = loadLibraryManifest();
                for (int i = 0; i < requested.length(); i++) {
                    if (cancelRequested.get()) break;
                    JSONObject item = requested.optJSONObject(i);
                    if (item == null) continue;
                    String lang = item.optString("lang", "").toLowerCase(Locale.US);
                    String packLayer = item.optString("packLayer", "core").toLowerCase(Locale.US);
                    File tmpDb = null;
                    try {
                        JSONObject packObj = findLibraryPackRecord(libManifest, lang, packLayer);
                        if (packObj == null) {
                            throw new IOException("Not found in library manifest: " + lang + " " + packLayer);
                        }
                        String assetPath = resolvePackApkAssetPath(packObj);
                        String sourceKind = getLibraryAssetSource(assetPath);
                        if (sourceKind == null) {
                            throw new IOException("Asset not bundled in APK: " + lang + " " + packLayer);
                        }
                        String installedFilename = packObj.optString("installedFilename", "");
                        long expectedUncompressed = packObj.optLong("uncompressedSizeBytes", 0L);
                        long requiredBytes = packObj.optLong("requiredFreeBytes", expectedUncompressed + STORAGE_SAFETY_MARGIN_BYTES);
                        if (getAvailableStorageBytes(dir) < requiredBytes) {
                            throw new IOException("Insufficient storage space for " + installedFilename);
                        }
                        String label = lang.toUpperCase(Locale.US) + " " + ("extended".equals(packLayer) ? "Extended" : "Core");
                        File activeDb = new File(dir, installedFilename);
                        tmpDb = new File(dir, installedFilename + ".extract.tmp");
                        File bakDb = new File(dir, installedFilename + ".extract.bak");
                        deleteIfExists(tmpDb);

                        streamDecompressLibraryAsset(
                            assetPath,
                            sourceKind,
                            packObj.optString("compressedSha256", ""),
                            expectedUncompressed,
                            packObj.optString("uncompressedSha256", ""),
                            tmpDb,
                            label + " (" + (i + 1) + "/" + requested.length() + ")"
                        );
                        if ("extended".equals(packLayer)) {
                            validateExtendedDatabase(tmpDb);
                        } else {
                            validateStagingDatabase(tmpDb);
                        }
                        atomicReplaceDatabase(tmpDb, activeDb, bakDb);
                        deleteIfExists(bakDb);

                        JSONObject ok = new JSONObject();
                        ok.put("lang", lang);
                        ok.put("packLayer", packLayer);
                        ok.put("installedBytes", activeDb.length());
                        ok.put("localSource", sourceKind);
                        resultsArr.put(ok);
                    } catch (Exception itemErr) {
                        JSONObject fail = new JSONObject();
                        fail.put("lang", lang);
                        fail.put("packLayer", packLayer);
                        fail.put("error", itemErr.getMessage());
                        errorsArr.put(fail);
                    } finally {
                        if (tmpDb != null) deleteIfExists(tmpDb);
                    }
                }

                JSObject res = new JSObject();
                res.put("installedCount", resultsArr.length());
                res.put("failedCount", errorsArr.length());
                res.put("installed", resultsArr);
                res.put("errors", errorsArr);
                res.put("cancelled", cancelRequested.get());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("BATCH_EXTRACTION_FAILED: " + e.getMessage(), "BATCH_EXTRACTION_FAILED", e);
            } finally {
                installInProgress.set(false);
                cancelRequested.set(false);
            }
        });
    }

    /**
     * Phase 5: User-controlled offline backup export using Android Storage Access Framework (ACTION_CREATE_DOCUMENT).
     * Universal Backup Format v3 (backward-compatible restore for v1, v2 & v3):
     * - Dynamically scans ALL_PACK_SPECS (all 7 languages, Core & Extended).
     * - Deduplicates packs matching an available local offline library asset (storageMode="library-ref")
     *   so backups are dramatically faster and smaller without duplicating bundled DB contents.
     * - Embeds actual SQLite DB bytes (storageMode="embedded") for any pack NOT recoverable from the local library.
     */
    @PluginMethod
    public void exportBackup(PluginCall call) {
        String bundledStateJson = call.getString("bundledStateJson", "");
        if (bundledStateJson == null || bundledStateJson.trim().isEmpty()) {
            call.reject("BACKUP_INVALID_PAYLOAD: Missing bundled dictionary state payload.", "BACKUP_INVALID_PAYLOAD");
            return;
        }
        boolean includeEnglishPack = Boolean.TRUE.equals(call.getBoolean("includeEnglishPack", true));
        boolean includeExtended = Boolean.TRUE.equals(call.getBoolean("includeExtended", true));
        boolean forceEmbedAll = Boolean.TRUE.equals(call.getBoolean("forceEmbedAll", false));
        String appVersion = headerOrEmpty(call.getString("appVersion", "1.2.0"));
        if (appVersion.isEmpty()) appVersion = "1.2.0";
        Set<String> selectedLangs = parseLanguageSet(call, "selectedLanguages");
        String requestedScope = headerOrEmpty(call.getString("backupScope", ""));
        if (requestedScope.isEmpty()) {
            requestedScope = selectedLangs != null ? "selective" : "full";
        }
        String suggestedFileName = headerOrEmpty(call.getString("suggestedFileName", ""));
        if (suggestedFileName.isEmpty()) {
            SimpleDateFormat fmt = new SimpleDateFormat("yyyyMMdd", Locale.US);
            fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
            suggestedFileName = "lexica-universal-backup-" + fmt.format(new Date()) + ".lexicabackup";
        }

        if (installInProgress.get()) {
            call.reject("INSTALL_IN_PROGRESS: Wait for the active pack download to finish before exporting.", "INSTALL_IN_PROGRESS");
            return;
        }
        if (!backupInProgress.compareAndSet(false, true)) {
            call.reject("BACKUP_IN_PROGRESS: Another backup operation is already in progress.", "BACKUP_IN_PROGRESS");
            return;
        }

        pendingExportStateJson = bundledStateJson;
        pendingExportIncludeEnglish = includeEnglishPack;
        pendingExportIncludeExtended = includeExtended;
        pendingExportForceEmbedAll = forceEmbedAll;
        pendingExportAppVersion = appVersion;
        pendingExportScope = requestedScope;
        pendingExportSelectedLangs = selectedLangs;

        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/zip");
            intent.putExtra(Intent.EXTRA_TITLE, suggestedFileName);
            startActivityForResult(call, intent, "handleExportBackupResult");
        } catch (Exception e) {
            backupInProgress.set(false);
            call.reject("BACKUP_PICKER_FAILED: " + e.getMessage(), "BACKUP_PICKER_FAILED", e);
        }
    }

    @ActivityCallback
    private void handleExportBackupResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            backupInProgress.set(false);
            return;
        }
        if (result == null
                || result.getResultCode() != Activity.RESULT_OK
                || result.getData() == null
                || result.getData().getData() == null) {
            backupInProgress.set(false);
            call.reject("Backup export cancelled.", "BACKUP_CANCELLED");
            return;
        }

        final Uri targetUri = result.getData().getData();
        final String stateJson = pendingExportStateJson;
        final boolean includeEnglishRequested = pendingExportIncludeEnglish;
        final boolean includeExtended = pendingExportIncludeExtended;
        final boolean forceEmbedAll = pendingExportForceEmbedAll;
        final String appVersion = pendingExportAppVersion;
        final String backupScope = pendingExportScope;
        final Set<String> selectedLangs = pendingExportSelectedLangs;

        executor.execute(() -> {
            try {
                File dir = getPacksDir();
                JSONObject libManifest = loadLibraryManifest();
                List<PackSpec> specsToExport = new ArrayList<>();
                Map<String, JSObject> summariesByEntry = new HashMap<>();
                Map<String, JSONObject> matchedLibPackByEntry = new HashMap<>();
                Map<String, String> activeShaByEntry = new HashMap<>();
                long totalDbBytes = 0L;
                long embeddedBytesPlanned = 0L;

                for (PackSpec spec : ALL_PACK_SPECS) {
                    if (selectedLangs != null && !selectedLangs.contains(spec.lang)) {
                        continue;
                    }
                    if ("en".equals(spec.lang) && !includeEnglishRequested && selectedLangs == null) {
                        continue;
                    }
                    if ("extended".equals(spec.packLayer) && !includeExtended) {
                        continue;
                    }
                    File dbFile = new File(dir, spec.filename);
                    if (!dbFile.exists() || dbFile.length() <= 0L) {
                        continue;
                    }
                    emitProgress("exporting_backup", 0L, Math.max(1L, dbFile.length()), "Verifying " + spec.label + " before export...");
                    JSObject summary = "extended".equals(spec.packLayer)
                        ? validateExtendedDatabase(dbFile)
                        : validateStagingDatabase(dbFile);
                    specsToExport.add(spec);
                    summariesByEntry.put(spec.archiveEntry, summary);
                    totalDbBytes += dbFile.length();

                    // Deduplication check: if an identical DB (exact SHA-256) exists locally in APK or imported Companion Library,
                    // store a lightweight "library-ref" instead of copying megabytes into every backup.
                    JSONObject libPack = !forceEmbedAll
                        ? findLibraryPackByInstalledFilename(libManifest, spec.filename)
                        : null;
                    if (libPack != null) {
                        String assetPath = resolvePackApkAssetPath(libPack);
                        String sourceKind = getLibraryAssetSource(assetPath);
                        if (sourceKind != null) {
                            String actualSha = computeFileSha256(dbFile);
                            activeShaByEntry.put(spec.archiveEntry, actualSha);
                            String libRawSha = libPack.optString("uncompressedSha256", "");
                            if (!libRawSha.isEmpty() && libRawSha.equalsIgnoreCase(actualSha)) {
                                matchedLibPackByEntry.put(spec.archiveEntry, libPack);
                                continue;
                            }
                        }
                    }
                    embeddedBytesPlanned += dbFile.length();
                }

                byte[] stateBytes = stateJson.getBytes(StandardCharsets.UTF_8);
                String stateSha256 = computeBytesSha256(stateBytes);

                long progressTotal = Math.max(1L, embeddedBytesPlanned + stateBytes.length);
                emitProgress("exporting_backup", 0L, progressTotal, "Writing universal offline backup archive...");

                JSONArray packsManifestArr = new JSONArray();
                List<String> exportedLangsOrdered = new ArrayList<>();
                Set<String> exportedLangSet = new HashSet<>();
                boolean includesEnglishCore = false;
                long englishDbBytes = 0L;
                String englishDbSha256 = "";
                JSONObject legacyEnglishPackObj = null;
                int embeddedCount = 0;
                int libraryRefCount = 0;
                long savedBytesByDedup = 0L;

                long totalWritten = 0L;
                byte[] buf = new byte[IO_BUFFER_SIZE];

                try (OutputStream rawOut = openDocumentOutputStream(targetUri);
                     ZipOutputStream zos = new ZipOutputStream(rawOut)) {
                    zos.setLevel(Deflater.BEST_SPEED);

                    // 1. Write bundled_state.json
                    ZipEntry stateEntry = new ZipEntry(BACKUP_ENTRY_STATE);
                    zos.putNextEntry(stateEntry);
                    zos.write(stateBytes);
                    zos.closeEntry();
                    totalWritten += stateBytes.length;

                    // 2. Write either lightweight library-ref metadata OR stream actual DB bytes if not recoverable from local library
                    for (PackSpec spec : specsToExport) {
                        File dbFile = new File(dir, spec.filename);
                        long dbLen = dbFile.length();
                        JSONObject matchedLib = matchedLibPackByEntry.get(spec.archiveEntry);
                        String sha256;
                        String storageMode;

                        if (matchedLib != null) {
                            storageMode = "library-ref";
                            sha256 = activeShaByEntry.get(spec.archiveEntry);
                            libraryRefCount += 1;
                            savedBytesByDedup += dbLen;
                            emitProgress("exporting_backup", Math.min(totalWritten, progressTotal), progressTotal, "Referencing bundled " + spec.label + " (no copy)...");
                        } else {
                            storageMode = "embedded";
                            embeddedCount += 1;
                            ZipEntry dbEntry = new ZipEntry(spec.archiveEntry);
                            zos.putNextEntry(dbEntry);

                            MessageDigest digest = MessageDigest.getInstance("SHA-256");
                            long lastEmitMs = 0L;
                            try (InputStream in = new BufferedInputStream(new FileInputStream(dbFile), IO_BUFFER_SIZE)) {
                                int n;
                                while ((n = in.read(buf)) != -1) {
                                    digest.update(buf, 0, n);
                                    zos.write(buf, 0, n);
                                    totalWritten += n;
                                    long now = System.currentTimeMillis();
                                    if (now - lastEmitMs >= 200 || totalWritten >= progressTotal) {
                                        lastEmitMs = now;
                                        emitProgress("exporting_backup", Math.min(totalWritten, progressTotal), progressTotal, "Archiving " + spec.label + "...");
                                    }
                                }
                            }
                            zos.closeEntry();
                            sha256 = toHex(digest.digest());
                        }

                        JSObject dbSummary = summariesByEntry.get(spec.archiveEntry);
                        JSONObject packObj = new JSONObject();
                        packObj.put("lang", spec.lang);
                        packObj.put("packId", spec.packId);
                        packObj.put("packLayer", spec.packLayer);
                        packObj.put("filename", spec.filename);
                        packObj.put("archiveEntry", spec.archiveEntry);
                        packObj.put("storageMode", storageMode);
                        if (matchedLib != null) {
                            packObj.put("assetPath", matchedLib.optString("assetPath", ""));
                            packObj.put("apkAssetPath", resolvePackApkAssetPath(matchedLib));
                            packObj.put("compressedSha256", matchedLib.optString("compressedSha256", ""));
                            packObj.put("packVersion", matchedLib.optString("packVersion", ""));
                        } else {
                            packObj.put("packVersion", dbSummary != null ? dbSummary.optString("pack_version", "") : "");
                        }
                        packObj.put("schemaVersion", dbSummary != null ? dbSummary.optInt("schema_version", 1) : 1);
                        packObj.put("acceptedEntries", dbSummary != null ? dbSummary.optInt("accepted_entries", 0) : 0);
                        packObj.put("distinctHeadwords", dbSummary != null ? dbSummary.optInt("distinct_headwords", 0) : 0);
                        packObj.put("totalSenses", dbSummary != null ? dbSummary.optInt("total_senses", 0) : 0);
                        packObj.put("corePrimarySenses", dbSummary != null ? dbSummary.optInt("core_primary_senses", dbSummary.optInt("accepted_entries", 0)) : 0);
                        packObj.put("totalWordForms", dbSummary != null ? dbSummary.optInt("total_word_forms", 0) : 0);
                        packObj.put("uncompressedBytes", dbLen);
                        packObj.put("sha256", sha256);
                        packsManifestArr.put(packObj);

                        if (exportedLangSet.add(spec.lang)) {
                            exportedLangsOrdered.add(spec.lang);
                        }

                        if ("en".equals(spec.lang) && "core".equals(spec.packLayer) && dbSummary != null) {
                            includesEnglishCore = "embedded".equals(storageMode);
                            englishDbBytes = dbLen;
                            englishDbSha256 = sha256;
                            if (includesEnglishCore) {
                                legacyEnglishPackObj = new JSONObject();
                                legacyEnglishPackObj.put("packId", spec.packId);
                                legacyEnglishPackObj.put("packLayer", dbSummary.optString("pack_layer", "core"));
                                legacyEnglishPackObj.put("datasetVersion", dbSummary.optString("pack_version", ""));
                                legacyEnglishPackObj.put("schemaVersion", dbSummary.optInt("schema_version", 1));
                                legacyEnglishPackObj.put("acceptedEntries", dbSummary.optInt("accepted_entries", 0));
                                legacyEnglishPackObj.put("distinctHeadwords", dbSummary.optInt("distinct_headwords", 0));
                                legacyEnglishPackObj.put("totalSenses", dbSummary.optInt("total_senses", 0));
                                legacyEnglishPackObj.put("corePrimarySenses", dbSummary.optInt("core_primary_senses", dbSummary.optInt("accepted_entries", 0)));
                                legacyEnglishPackObj.put("totalWordForms", dbSummary.optInt("total_word_forms", 0));
                                legacyEnglishPackObj.put("dbBytes", dbLen);
                                legacyEnglishPackObj.put("dbSha256", sha256);
                            }
                        }
                    }

                    // 3. Write versioned manifest.json (Format v3)
                    JSONObject manifest = new JSONObject();
                    manifest.put("format", BACKUP_FORMAT);
                    manifest.put("formatVersion", BACKUP_FORMAT_VERSION);
                    manifest.put("appVersion", appVersion);
                    manifest.put("libraryVersion", libManifest != null ? libManifest.optString("libraryVersion", "") : "");
                    SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
                    isoFmt.setTimeZone(TimeZone.getTimeZone("UTC"));
                    manifest.put("createdAtIso", isoFmt.format(new Date()));
                    manifest.put("backupScope", backupScope);
                    JSONArray selectedArr = new JSONArray();
                    if (selectedLangs != null) {
                        for (String code : selectedLangs) selectedArr.put(code);
                    } else {
                        for (String code : new String[] { "en", "ha", "yo", "ff", "ar", "fr", "zh" }) selectedArr.put(code);
                    }
                    manifest.put("selectedLanguages", selectedArr);
                    JSONArray langInvArr = new JSONArray();
                    for (String code : exportedLangsOrdered) langInvArr.put(code);
                    manifest.put("languageInventory", langInvArr);
                    manifest.put("bundledStateBytes", stateBytes.length);
                    manifest.put("bundledStateSha256", stateSha256);
                    manifest.put("packsCount", packsManifestArr.length());
                    manifest.put("embeddedPacksCount", embeddedCount);
                    manifest.put("libraryRefPacksCount", libraryRefCount);
                    manifest.put("deduplicatedSavedBytes", savedBytesByDedup);
                    manifest.put("totalUncompressedBytes", totalDbBytes);
                    manifest.put("totalEmbeddedBytes", embeddedBytesPlanned);
                    manifest.put("packs", packsManifestArr);
                    manifest.put("includesEnglishSqlite", includesEnglishCore);
                    if (includesEnglishCore && legacyEnglishPackObj != null) {
                        manifest.put("englishPack", legacyEnglishPackObj);
                    }

                    ZipEntry manifestEntry = new ZipEntry(BACKUP_ENTRY_MANIFEST);
                    zos.putNextEntry(manifestEntry);
                    zos.write(manifest.toString(2).getBytes(StandardCharsets.UTF_8));
                    zos.closeEntry();
                    zos.finish();
                }

                emitProgress("exporting_backup", progressTotal, progressTotal, "Universal offline backup v3 exported.");

                JSObject res = new JSObject();
                res.put("exported", true);
                res.put("formatVersion", BACKUP_FORMAT_VERSION);
                res.put("backupScope", backupScope);
                res.put("packsCount", packsManifestArr.length());
                res.put("embeddedPacksCount", embeddedCount);
                res.put("libraryRefPacksCount", libraryRefCount);
                res.put("deduplicatedSavedBytes", savedBytesByDedup);
                res.put("totalUncompressedBytes", totalDbBytes);
                res.put("totalEmbeddedBytes", embeddedBytesPlanned);
                res.put("languageInventory", new JSONArray(exportedLangsOrdered));
                res.put("packs", packsManifestArr);
                res.put("includesEnglishSqlite", includesEnglishCore);
                res.put("englishDbBytes", englishDbBytes);
                res.put("englishDbSha256", englishDbSha256);
                res.put("bundledStateSha256", stateSha256);
                res.put("uri", targetUri.toString());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("BACKUP_EXPORT_FAILED: " + e.getMessage(), "BACKUP_EXPORT_FAILED", e);
            } finally {
                pendingExportStateJson = "";
                pendingExportSelectedLangs = null;
                pendingExportForceEmbedAll = false;
                backupInProgress.set(false);
            }
        });
    }

    /**
     * Read-only inspection of a .lexicabackup archive (v1 or v2) via ACTION_OPEN_DOCUMENT.
     * Reads only manifest.json without modifying or extracting any database files.
     */
    @PluginMethod
    public void inspectBackup(PluginCall call) {
        if (!backupInProgress.compareAndSet(false, true)) {
            call.reject("BACKUP_IN_PROGRESS: Another backup operation is already in progress.", "BACKUP_IN_PROGRESS");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(
                Intent.EXTRA_MIME_TYPES,
                new String[] { "application/zip", "application/x-zip-compressed", "application/octet-stream", "*/*" }
            );
            startActivityForResult(call, intent, "handleInspectBackupResult");
        } catch (Exception e) {
            backupInProgress.set(false);
            call.reject("BACKUP_PICKER_FAILED: " + e.getMessage(), "BACKUP_PICKER_FAILED", e);
        }
    }

    @ActivityCallback
    private void handleInspectBackupResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            backupInProgress.set(false);
            return;
        }
        if (result == null
                || result.getResultCode() != Activity.RESULT_OK
                || result.getData() == null
                || result.getData().getData() == null) {
            backupInProgress.set(false);
            call.reject("Backup inspection cancelled.", "BACKUP_CANCELLED");
            return;
        }

        final Uri sourceUri = result.getData().getData();
        executor.execute(() -> {
            try {
                String manifestStr = null;
                try (InputStream rawIn = getContext().getContentResolver().openInputStream(sourceUri)) {
                    if (rawIn == null) {
                        throw new IOException("Unable to open selected backup document.");
                    }
                    try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(rawIn, IO_BUFFER_SIZE))) {
                        ZipEntry entry;
                        while ((entry = zis.getNextEntry()) != null) {
                            String entryName = entry.getName();
                            if (!entry.isDirectory() && BACKUP_ENTRY_MANIFEST.equals(entryName)) {
                                manifestStr = new String(readSmallZipEntry(zis, MAX_JSON_ENTRY_BYTES), StandardCharsets.UTF_8);
                                zis.closeEntry();
                                break;
                            }
                            zis.closeEntry();
                        }
                    }
                }
                if (manifestStr == null) {
                    call.reject("BACKUP_CORRUPTED: Archive is missing manifest.json.", "BACKUP_CORRUPTED");
                    return;
                }
                JSONObject manifest = new JSONObject(manifestStr);
                int fmtVer = manifest.optInt("formatVersion", 0);
                if (!BACKUP_FORMAT.equals(manifest.optString("format", ""))
                        || (fmtVer != BACKUP_FORMAT_VERSION_V1
                            && fmtVer != BACKUP_FORMAT_VERSION_V2
                            && fmtVer != BACKUP_FORMAT_VERSION)) {
                    call.reject("BACKUP_CORRUPTED: Unsupported or invalid Lexica backup format.", "BACKUP_CORRUPTED");
                    return;
                }

                JSONArray normalizedPacks = new JSONArray();
                JSONArray langInv = new JSONArray();
                Set<String> seenLangs = new HashSet<>();
                long totalBytes = 0L;
                int embeddedCount = 0;
                int libraryRefCount = 0;

                if (fmtVer == BACKUP_FORMAT_VERSION_V2 || fmtVer == BACKUP_FORMAT_VERSION) {
                    JSONArray rawPacks = manifest.optJSONArray("packs");
                    if (rawPacks != null) {
                        for (int i = 0; i < rawPacks.length(); i++) {
                            JSONObject p = rawPacks.optJSONObject(i);
                            if (p == null) continue;
                            normalizedPacks.put(p);
                            totalBytes += p.optLong("uncompressedBytes", 0L);
                            String lang = p.optString("lang", "");
                            if (!lang.isEmpty() && seenLangs.add(lang)) {
                                langInv.put(lang);
                            }
                        }
                    }
                } else if (manifest.optBoolean("includesEnglishSqlite", false)) {
                    JSONObject enObj = manifest.optJSONObject("englishPack");
                    if (enObj != null) {
                        JSONObject p = new JSONObject();
                        p.put("lang", "en");
                        p.put("packId", enObj.optString("packId", "en-wiktionary-sqlite"));
                        p.put("packLayer", "core");
                        p.put("filename", ACTIVE_DB_NAME);
                        p.put("archiveEntry", BACKUP_ENTRY_ENGLISH_DB);
                        p.put("packVersion", enObj.optString("datasetVersion", ""));
                        p.put("schemaVersion", enObj.optInt("schemaVersion", 1));
                        p.put("acceptedEntries", enObj.optInt("acceptedEntries", 0));
                        p.put("distinctHeadwords", enObj.optInt("distinctHeadwords", 0));
                        p.put("totalSenses", enObj.optInt("totalSenses", 0));
                        p.put("corePrimarySenses", enObj.optInt("corePrimarySenses", 0));
                        p.put("totalWordForms", enObj.optInt("totalWordForms", 0));
                        p.put("uncompressedBytes", enObj.optLong("dbBytes", 0L));
                        p.put("sha256", enObj.optString("dbSha256", ""));
                        normalizedPacks.put(p);
                        totalBytes += enObj.optLong("dbBytes", 0L);
                        langInv.put("en");
                    }
                }

                for (int i = 0; i < normalizedPacks.length(); i++) {
                    JSONObject np = normalizedPacks.optJSONObject(i);
                    if (np == null) continue;
                    if ("library-ref".equals(np.optString("storageMode", "embedded"))) {
                        libraryRefCount += 1;
                    } else {
                        embeddedCount += 1;
                    }
                }

                JSObject res = new JSObject();
                res.put("format", manifest.optString("format", BACKUP_FORMAT));
                res.put("formatVersion", fmtVer);
                res.put("appVersion", manifest.optString("appVersion", "1.1.0"));
                res.put("createdAtIso", manifest.optString("createdAtIso", ""));
                res.put("backupScope", manifest.optString("backupScope", fmtVer == 1 ? "legacy-v1" : "full"));
                res.put("includesEnglishSqlite", manifest.optBoolean("includesEnglishSqlite", false));
                res.put("languageInventory", langInv);
                res.put("packs", normalizedPacks);
                res.put("packsCount", normalizedPacks.length());
                res.put("embeddedPacksCount", embeddedCount);
                res.put("libraryRefPacksCount", libraryRefCount);
                res.put("deduplicatedSavedBytes", manifest.optLong("deduplicatedSavedBytes", 0L));
                res.put("totalUncompressedBytes", totalBytes);
                res.put("uri", sourceUri.toString());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("BACKUP_INSPECT_FAILED: " + e.getMessage(), "BACKUP_INSPECT_FAILED", e);
            } finally {
                backupInProgress.set(false);
            }
        });
    }

    /**
     * Universal Backup Restore (v1 & v2): user-controlled offline restore via ACTION_OPEN_DOCUMENT.
     * Supports full and selective restoration across all 7 languages (Core & Extended),
     * verifies manifest + SHA-256 + byte size + SQLite PRAGMA quick_check before touching any active DB,
     * and performs an atomic multi-file swap with full .bak rollback on any failure.
     */
    @PluginMethod
    public void importBackup(PluginCall call) {
        boolean replaceExisting = Boolean.TRUE.equals(call.getBoolean("replaceExisting", false));
        Set<String> restoreLangs = parseLanguageSet(call, "restoreLanguages");

        if (installInProgress.get()) {
            call.reject("INSTALL_IN_PROGRESS: Wait for the active pack download to finish before restoring.", "INSTALL_IN_PROGRESS");
            return;
        }
        if (!backupInProgress.compareAndSet(false, true)) {
            call.reject("BACKUP_IN_PROGRESS: Another backup operation is already in progress.", "BACKUP_IN_PROGRESS");
            return;
        }

        pendingImportReplaceExisting = replaceExisting;
        pendingImportRestoreLangs = restoreLangs;

        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(
                Intent.EXTRA_MIME_TYPES,
                new String[] { "application/zip", "application/x-zip-compressed", "application/octet-stream", "*/*" }
            );
            startActivityForResult(call, intent, "handleImportBackupResult");
        } catch (Exception e) {
            backupInProgress.set(false);
            call.reject("BACKUP_PICKER_FAILED: " + e.getMessage(), "BACKUP_PICKER_FAILED", e);
        }
    }

    private static final class ExtractedEntryInfo {
        final File stagedFile;
        final long bytes;
        final String sha256;

        ExtractedEntryInfo(File stagedFile, long bytes, String sha256) {
            this.stagedFile = stagedFile;
            this.bytes = bytes;
            this.sha256 = sha256;
        }
    }

    private static final class VerifiedPackToRestore {
        final PackSpec spec;
        final File stagedFile;
        final File activeDb;
        final File bakDb;
        final long bytes;
        final String sha256;
        final JSObject summary;

        VerifiedPackToRestore(PackSpec spec, File stagedFile, File activeDb, File bakDb, long bytes, String sha256, JSObject summary) {
            this.spec = spec;
            this.stagedFile = stagedFile;
            this.activeDb = activeDb;
            this.bakDb = bakDb;
            this.bytes = bytes;
            this.sha256 = sha256;
            this.summary = summary;
        }
    }

    @ActivityCallback
    private void handleImportBackupResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            backupInProgress.set(false);
            return;
        }
        if (result == null
                || result.getResultCode() != Activity.RESULT_OK
                || result.getData() == null
                || result.getData().getData() == null) {
            backupInProgress.set(false);
            call.reject("Backup restore cancelled.", "BACKUP_CANCELLED");
            return;
        }

        final Uri sourceUri = result.getData().getData();
        final boolean replaceExisting = pendingImportReplaceExisting;
        final Set<String> restoreLangs = pendingImportRestoreLangs;

        executor.execute(() -> {
            File dir = getPacksDir();
            File stageDir = new File(dir, BACKUP_STAGE_SUBDIR);

            try {
                deleteDirectoryRecursive(stageDir);
                if (!stageDir.mkdirs() && !stageDir.exists()) {
                    throw new IOException("Unable to create isolated backup staging directory.");
                }
                emitProgress("reading_backup", 0L, 100L, "Reading offline backup archive...");

                String manifestStr = null;
                byte[] bundledStateBytes = null;
                Map<String, ExtractedEntryInfo> extractedMap = new HashMap<>();

                try (InputStream rawIn = getContext().getContentResolver().openInputStream(sourceUri)) {
                    if (rawIn == null) {
                        throw new IOException("Unable to open selected backup document.");
                    }
                    try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(rawIn, IO_BUFFER_SIZE))) {
                        ZipEntry entry;
                        while ((entry = zis.getNextEntry()) != null) {
                            String entryName = entry.getName();
                            if (entry.isDirectory()) {
                                zis.closeEntry();
                                continue;
                            }
                            if (entryName.contains("..") || entryName.contains("\\") || entryName.startsWith("/")) {
                                throw new IOException("Unsafe path in backup archive: " + entryName);
                            }

                            if (BACKUP_ENTRY_MANIFEST.equals(entryName)) {
                                byte[] bytes = readSmallZipEntry(zis, MAX_JSON_ENTRY_BYTES);
                                manifestStr = new String(bytes, StandardCharsets.UTF_8);
                            } else if (BACKUP_ENTRY_STATE.equals(entryName)) {
                                bundledStateBytes = readSmallZipEntry(zis, MAX_JSON_ENTRY_BYTES);
                            } else {
                                PackSpec spec = findPackSpecByArchiveEntry(entryName);
                                if (spec != null && (restoreLangs == null || restoreLangs.contains(spec.lang))) {
                                    long avail = getAvailableStorageBytes(dir);
                                    long expectedEntrySize = entry.getSize();
                                    if (expectedEntrySize > 0 && avail < expectedEntrySize + STORAGE_SAFETY_MARGIN_BYTES) {
                                        throw new IOException("Insufficient storage space to restore " + spec.label + ".");
                                    }
                                    File stagedFile = new File(stageDir, spec.filename);
                                    MessageDigest digest = MessageDigest.getInstance("SHA-256");
                                    byte[] buf = new byte[IO_BUFFER_SIZE];
                                    long written = 0L;
                                    long lastEmitMs = 0L;
                                    long progressDenominator = expectedEntrySize > 0 ? expectedEntrySize : 60_000_000L;

                                    try (FileOutputStream fos = new FileOutputStream(stagedFile, false)) {
                                        int n;
                                        while ((n = zis.read(buf)) != -1) {
                                            digest.update(buf, 0, n);
                                            fos.write(buf, 0, n);
                                            written += n;
                                            long now = System.currentTimeMillis();
                                            if (now - lastEmitMs >= 200) {
                                                lastEmitMs = now;
                                                emitProgress(
                                                    "reading_backup",
                                                    Math.min(written, progressDenominator),
                                                    progressDenominator,
                                                    "Extracting " + spec.label + "..."
                                                );
                                            }
                                        }
                                        fos.getFD().sync();
                                    }
                                    extractedMap.put(spec.archiveEntry, new ExtractedEntryInfo(stagedFile, written, toHex(digest.digest())));
                                }
                            }
                            zis.closeEntry();
                        }
                    }
                }

                if (manifestStr == null || bundledStateBytes == null) {
                    call.reject(
                        "BACKUP_CORRUPTED: Archive is missing manifest.json or bundled_state.json.",
                        "BACKUP_CORRUPTED"
                    );
                    return;
                }

                emitProgress("verifying_backup", 35L, 100L, "Verifying backup manifest and checksums...");
                JSONObject manifest = new JSONObject(manifestStr);
                int fmtVer = manifest.optInt("formatVersion", 0);
                if (!BACKUP_FORMAT.equals(manifest.optString("format", ""))
                        || (fmtVer != BACKUP_FORMAT_VERSION_V1
                            && fmtVer != BACKUP_FORMAT_VERSION_V2
                            && fmtVer != BACKUP_FORMAT_VERSION)) {
                    call.reject("BACKUP_CORRUPTED: Unsupported or invalid Lexica backup format.", "BACKUP_CORRUPTED");
                    return;
                }

                String expectedStateSha = headerOrEmpty(manifest.optString("bundledStateSha256", ""));
                long expectedStateBytes = manifest.optLong("bundledStateBytes", -1L);
                String actualStateSha = computeBytesSha256(bundledStateBytes);
                if (!SHA256_HEX_PATTERN.matcher(expectedStateSha).matches()
                        || expectedStateBytes != bundledStateBytes.length
                        || !expectedStateSha.equalsIgnoreCase(actualStateSha)) {
                    call.reject("BACKUP_CORRUPTED: Bundled language state checksum verification failed.", "BACKUP_CORRUPTED");
                    return;
                }

                String bundledStateJson = new String(bundledStateBytes, StandardCharsets.UTF_8);
                new JSONObject(bundledStateJson);

                // Normalize v1, v2, or v3 pack descriptors
                List<JSONObject> declaredPacks = new ArrayList<>();
                if (fmtVer == BACKUP_FORMAT_VERSION_V2 || fmtVer == BACKUP_FORMAT_VERSION) {
                    JSONArray rawPacks = manifest.optJSONArray("packs");
                    if (rawPacks != null) {
                        for (int i = 0; i < rawPacks.length(); i++) {
                            JSONObject p = rawPacks.optJSONObject(i);
                            if (p != null) declaredPacks.add(p);
                        }
                    }
                } else if (manifest.optBoolean("includesEnglishSqlite", false)) {
                    JSONObject enObj = manifest.optJSONObject("englishPack");
                    if (enObj == null) {
                        call.reject("BACKUP_CORRUPTED: Legacy v1 manifest declares English pack without metadata.", "BACKUP_CORRUPTED");
                        return;
                    }
                    JSONObject normalized = new JSONObject();
                    normalized.put("lang", "en");
                    normalized.put("packId", enObj.optString("packId", "en-wiktionary-sqlite"));
                    normalized.put("packLayer", "core");
                    normalized.put("filename", ACTIVE_DB_NAME);
                    normalized.put("archiveEntry", BACKUP_ENTRY_ENGLISH_DB);
                    normalized.put("uncompressedBytes", enObj.optLong("dbBytes", -1L));
                    normalized.put("sha256", enObj.optString("dbSha256", ""));
                    declaredPacks.add(normalized);
                }

                List<VerifiedPackToRestore> verifiedPacks = new ArrayList<>();
                JSONArray missingLibraryPacksArr = new JSONArray();
                JSONObject localLibManifest = loadLibraryManifest();
                int existingConflictCount = 0;
                int duplicateMatchCount = 0;
                List<String> conflictLabels = new ArrayList<>();

                for (JSONObject pObj : declaredPacks) {
                    String archiveEntry = pObj.optString("archiveEntry", "");
                    if (archiveEntry.isEmpty()) {
                        String fn = pObj.optString("filename", "");
                        PackSpec byFn = findPackSpecByFilename(fn);
                        if (byFn != null) archiveEntry = byFn.archiveEntry;
                    }
                    PackSpec spec = findPackSpecByArchiveEntry(archiveEntry);
                    if (spec == null) {
                        call.reject("BACKUP_CORRUPTED: Unrecognized pack entry in backup manifest (" + archiveEntry + ").", "BACKUP_CORRUPTED");
                        return;
                    }
                    if (restoreLangs != null && !restoreLangs.contains(spec.lang)) {
                        continue;
                    }

                    String storageMode = pObj.optString("storageMode", "embedded");
                    long expectedBytes = pObj.optLong("uncompressedBytes", -1L);
                    String expectedSha = headerOrEmpty(pObj.optString("sha256", ""));
                    ExtractedEntryInfo extracted = extractedMap.get(spec.archiveEntry);

                    if ("library-ref".equals(storageMode) && extracted == null) {
                        String assetPath = pObj.optString("apkAssetPath", "");
                        if (assetPath.isEmpty()) {
                            assetPath = pObj.optString("assetPath", "");
                        }
                        if (assetPath.isEmpty()) {
                            JSONObject libRec = findLibraryPackByInstalledFilename(localLibManifest, spec.filename);
                            if (libRec != null) assetPath = resolvePackApkAssetPath(libRec);
                        }
                        String sourceKind = getLibraryAssetSource(assetPath);
                        if (sourceKind == null) {
                            // Never mark installed if the referenced bundled/companion asset isn't available locally!
                            JSONObject miss = new JSONObject();
                            miss.put("lang", spec.lang);
                            miss.put("packLayer", spec.packLayer);
                            miss.put("label", spec.label);
                            miss.put("assetPath", assetPath);
                            miss.put("packVersion", pObj.optString("packVersion", ""));
                            missingLibraryPacksArr.put(miss);
                            continue;
                        }
                        long avail = getAvailableStorageBytes(dir);
                        if (expectedBytes > 0L && avail < expectedBytes + STORAGE_SAFETY_MARGIN_BYTES) {
                            call.reject("INSUFFICIENT_STORAGE: Not enough space to extract " + spec.label + " from offline library.", "INSUFFICIENT_STORAGE");
                            return;
                        }
                        File stagedFile = new File(stageDir, spec.filename);
                        String expectedCompSha = pObj.optString("compressedSha256", "");
                        long extractedLen = streamDecompressLibraryAsset(
                            assetPath,
                            sourceKind,
                            expectedCompSha,
                            expectedBytes,
                            expectedSha,
                            stagedFile,
                            spec.label
                        );
                        extracted = new ExtractedEntryInfo(stagedFile, extractedLen, expectedSha);
                    }

                    if (extracted == null || !extracted.stagedFile.exists()) {
                        call.reject("BACKUP_CORRUPTED: Archive is missing declared database " + spec.label + ".", "BACKUP_CORRUPTED");
                        return;
                    }
                    if (!SHA256_HEX_PATTERN.matcher(expectedSha).matches()
                            || expectedBytes != extracted.bytes
                            || !expectedSha.equalsIgnoreCase(extracted.sha256)) {
                        call.reject(
                            "BACKUP_CORRUPTED: SHA-256 verification failed for " + spec.label + ". Existing dictionaries were left untouched.",
                            "BACKUP_CORRUPTED"
                        );
                        return;
                    }

                    emitProgress("verifying_backup", 65L, 100L, "Checking SQLite integrity for " + spec.label + "...");
                    JSObject summary;
                    try {
                        summary = "extended".equals(spec.packLayer)
                            ? validateExtendedDatabase(extracted.stagedFile)
                            : validateStagingDatabase(extracted.stagedFile);
                    } catch (Exception integrityErr) {
                        call.reject(
                            "BACKUP_CORRUPTED: " + spec.label + " failed PRAGMA quick_check (" + integrityErr.getMessage() + "). Existing dictionaries were left untouched.",
                            "BACKUP_CORRUPTED"
                        );
                        return;
                    }

                    File activeDb = new File(dir, spec.filename);
                    File bakDb = new File(stageDir, spec.filename + ".bak");
                    if (activeDb.exists() && activeDb.length() > 0L && !replaceExisting) {
                        existingConflictCount += 1;
                        conflictLabels.add(spec.label);
                        try {
                            String existingSha = computeFileSha256(activeDb);
                            if (existingSha.equalsIgnoreCase(extracted.sha256)) {
                                duplicateMatchCount += 1;
                            }
                        } catch (Exception ignored) {
                        }
                    }

                    verifiedPacks.add(new VerifiedPackToRestore(spec, extracted.stagedFile, activeDb, bakDb, extracted.bytes, extracted.sha256, summary));
                }

                if (existingConflictCount > 0 && !replaceExisting) {
                    if (duplicateMatchCount == verifiedPacks.size() && !verifiedPacks.isEmpty()) {
                        call.reject(
                            "BACKUP_DUPLICATE_PACK: The selected backup matches your already installed dictionary packs.",
                            "BACKUP_DUPLICATE_PACK"
                        );
                        return;
                    }
                    call.reject(
                        "BACKUP_CONFLICT_EXISTS: Existing packs already installed (" + String.join(", ", conflictLabels) + "). Confirm Replace Existing to overwrite them.",
                        "BACKUP_CONFLICT_EXISTS"
                    );
                    return;
                }

                // Atomic multi-file swap with full .bak rollback on ANY failure
                emitProgress("restoring_backup", 85L, 100L, "Activating verified dictionary packs atomically...");
                List<VerifiedPackToRestore> backedUp = new ArrayList<>();
                List<VerifiedPackToRestore> activated = new ArrayList<>();
                try {
                    for (VerifiedPackToRestore vp : verifiedPacks) {
                        if (vp.activeDb.exists()) {
                            deleteIfExists(vp.bakDb);
                            if (!vp.activeDb.renameTo(vp.bakDb)) {
                                throw new IOException("Failed to stage existing " + vp.spec.label + " for rollback.");
                            }
                            backedUp.add(vp);
                        }
                    }
                    for (VerifiedPackToRestore vp : verifiedPacks) {
                        if (!vp.stagedFile.renameTo(vp.activeDb)) {
                            throw new IOException("Failed to activate restored " + vp.spec.label + ".");
                        }
                        activated.add(vp);
                    }
                } catch (Exception swapErr) {
                    // Roll back every activated and backed-up DB in reverse order
                    for (int i = activated.size() - 1; i >= 0; i--) {
                        VerifiedPackToRestore vp = activated.get(i);
                        deleteIfExists(vp.activeDb);
                    }
                    for (int i = backedUp.size() - 1; i >= 0; i--) {
                        VerifiedPackToRestore vp = backedUp.get(i);
                        if (vp.bakDb.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            vp.bakDb.renameTo(vp.activeDb);
                        }
                    }
                    call.reject(
                        "BACKUP_IMPORT_FAILED: Atomic restore rolled back safely (" + swapErr.getMessage() + "). Existing dictionaries were preserved.",
                        "BACKUP_IMPORT_FAILED",
                        swapErr
                    );
                    return;
                }

                // Clean up .bak files only after all packs succeeded
                for (VerifiedPackToRestore vp : backedUp) {
                    deleteIfExists(vp.bakDb);
                }

                emitProgress("restoring_backup", 100L, 100L, "Offline backup restored and verified.");

                JSONArray restoredPacksArr = new JSONArray();
                List<String> restoredLangsOrdered = new ArrayList<>();
                Set<String> restoredLangSet = new HashSet<>();
                boolean restoredEnglishCore = false;
                VerifiedPackToRestore englishCorePack = null;

                for (VerifiedPackToRestore vp : verifiedPacks) {
                    JSONObject item = new JSONObject();
                    item.put("lang", vp.spec.lang);
                    item.put("packId", vp.spec.packId);
                    item.put("packLayer", vp.spec.packLayer);
                    item.put("filename", vp.spec.filename);
                    item.put("uncompressedBytes", vp.bytes);
                    item.put("sha256", vp.sha256);
                    item.put("datasetVersion", vp.summary.optString("pack_version", ""));
                    item.put("schemaVersion", vp.summary.optInt("schema_version", 1));
                    item.put("acceptedEntries", vp.summary.optInt("accepted_entries", 0));
                    item.put("distinctHeadwords", vp.summary.optInt("distinct_headwords", 0));
                    item.put("totalSenses", vp.summary.optInt("total_senses", 0));
                    restoredPacksArr.put(item);
                    if (restoredLangSet.add(vp.spec.lang)) {
                        restoredLangsOrdered.add(vp.spec.lang);
                    }
                    if ("en".equals(vp.spec.lang) && "core".equals(vp.spec.packLayer)) {
                        restoredEnglishCore = true;
                        englishCorePack = vp;
                    }
                }

                JSObject res = new JSObject();
                res.put("restored", true);
                res.put("formatVersion", fmtVer);
                res.put("includesEnglishSqlite", restoredEnglishCore);
                res.put("restoredPacks", restoredPacksArr);
                res.put("restoredLanguages", new JSONArray(restoredLangsOrdered));
                res.put("restoredPacksCount", verifiedPacks.size());
                res.put("missingLibraryPacks", missingLibraryPacksArr);
                res.put("bundledStateJson", bundledStateJson);
                res.put("uri", sourceUri.toString());
                if (restoredEnglishCore && englishCorePack != null) {
                    res.put("dbPath", englishCorePack.activeDb.getAbsolutePath());
                    res.put("dbSizeBytes", englishCorePack.activeDb.length());
                    populateLayerSummary(res, englishCorePack.summary, dir);
                }
                call.resolve(res);
            } catch (Exception e) {
                call.reject("BACKUP_IMPORT_FAILED: " + e.getMessage(), "BACKUP_IMPORT_FAILED", e);
            } finally {
                deleteDirectoryRecursive(stageDir);
                pendingImportRestoreLangs = null;
                backupInProgress.set(false);
            }
        });
    }

    private OutputStream openDocumentOutputStream(Uri uri) throws IOException {
        try {
            OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt");
            if (out != null) return out;
        } catch (IllegalArgumentException ignored) {
            // Some OEM document providers accept only default write mode
        }
        OutputStream fallback = getContext().getContentResolver().openOutputStream(uri);
        if (fallback == null) {
            throw new IOException("Unable to open target document for writing.");
        }
        return fallback;
    }

    private byte[] readSmallZipEntry(ZipInputStream zis, int maxBytes) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = zis.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) {
                throw new IOException("Backup metadata entry exceeded safety size limit.");
            }
            baos.write(buf, 0, n);
        }
        return baos.toByteArray();
    }

    private void atomicReplaceDatabase(File stagingDb, File activeDb, File bakDb) throws IOException {
        boolean hadExisting = activeDb.exists();
        deleteIfExists(bakDb);
        if (hadExisting && !activeDb.renameTo(bakDb)) {
            deleteIfExists(stagingDb);
            throw new IOException("Failed to stage existing database backup before replacement.");
        }
        if (!stagingDb.renameTo(activeDb)) {
            if (hadExisting && bakDb.exists()) {
                //noinspection ResultOfMethodCallIgnored
                bakDb.renameTo(activeDb);
            }
            deleteIfExists(stagingDb);
            throw new IOException("Failed to activate verified English SQLite database.");
        }
        deleteIfExists(bakDb);
    }

    private void deleteIfExists(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private void emitProgress(String stage, long processedBytes, long totalBytes, String message) {
        JSObject data = new JSObject();
        data.put("stage", stage);
        data.put("processedBytes", processedBytes);
        data.put("totalBytes", totalBytes);
        int percent = totalBytes > 0 ? (int) Math.min(100L, (processedBytes * 100L) / totalBytes) : 0;
        data.put("percent", percent);
        data.put("message", message);
        notifyListeners("packInstallProgress", data);
    }

    private void downloadWithResume(String initialUrl, long expectedTotalBytes, File partFile, File metaFile, String label)
            throws Exception {
        long existingLen = partFile.exists() ? partFile.length() : 0L;
        if (existingLen == expectedTotalBytes) {
            return;
        }
        if (existingLen > expectedTotalBytes) {
            deleteIfExists(partFile);
            deleteIfExists(metaFile);
            existingLen = 0L;
        }

        String savedEtag = "";
        boolean canResume = false;
        if (existingLen > 0 && metaFile.exists()) {
            try {
                String metaText = readTextFile(metaFile);
                JSONObject meta = new JSONObject(metaText);
                String metaUrl = meta.optString("url", "");
                savedEtag = meta.optString("etag", "");
                if (initialUrl.equals(metaUrl) && !savedEtag.isEmpty()) {
                    canResume = true;
                }
            } catch (Exception ignored) {
                canResume = false;
            }
        }

        if (!canResume && existingLen > 0) {
            deleteIfExists(partFile);
            deleteIfExists(metaFile);
            existingLen = 0L;
        }

        HttpURLConnection conn = openConnectionWithRedirects(initialUrl, existingLen);
        try {
            int status = conn.getResponseCode();
            String respEtag = headerOrEmpty(conn.getHeaderField("ETag"));
            String contentRange = headerOrEmpty(conn.getHeaderField("Content-Range"));

            boolean appendMode = false;
            long bytesAlready = 0L;

            if (existingLen > 0 && status == HttpURLConnection.HTTP_PARTIAL) {
                boolean rangeValid = contentRange.toLowerCase(Locale.US).startsWith("bytes " + existingLen + "-");
                boolean etagMatches = savedEtag.isEmpty() || respEtag.isEmpty() || savedEtag.equals(respEtag);
                if (rangeValid && etagMatches) {
                    appendMode = true;
                    bytesAlready = existingLen;
                } else {
                    conn.disconnect();
                    deleteIfExists(partFile);
                    deleteIfExists(metaFile);
                    conn = openConnectionWithRedirects(initialUrl, 0L);
                    status = conn.getResponseCode();
                    respEtag = headerOrEmpty(conn.getHeaderField("ETag"));
                }
            } else if (existingLen > 0 && status == 416) {
                conn.disconnect();
                deleteIfExists(partFile);
                deleteIfExists(metaFile);
                conn = openConnectionWithRedirects(initialUrl, 0L);
                status = conn.getResponseCode();
                respEtag = headerOrEmpty(conn.getHeaderField("ETag"));
            } else if (existingLen > 0 && status == HttpURLConnection.HTTP_OK) {
                deleteIfExists(partFile);
                deleteIfExists(metaFile);
                appendMode = false;
                bytesAlready = 0L;
            }

            if (status != HttpURLConnection.HTTP_OK && status != HttpURLConnection.HTTP_PARTIAL) {
                throw new IOException("HTTP download failed with status code " + status);
            }

            JSONObject meta = new JSONObject();
            meta.put("url", initialUrl);
            meta.put("etag", respEtag.isEmpty() ? savedEtag : respEtag);
            meta.put("totalBytes", expectedTotalBytes);
            writeTextFile(metaFile, meta.toString());

            long downloaded = bytesAlready;
            long lastEmitMs = 0L;
            byte[] buffer = new byte[IO_BUFFER_SIZE];

            try (InputStream in = new BufferedInputStream(conn.getInputStream(), IO_BUFFER_SIZE);
                 FileOutputStream out = new FileOutputStream(partFile, appendMode)) {
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (cancelRequested.get()) {
                        out.flush();
                        throw new CancelledException();
                    }
                    out.write(buffer, 0, read);
                    downloaded += read;

                    long now = System.currentTimeMillis();
                    if (now - lastEmitMs >= 200 || downloaded >= expectedTotalBytes) {
                        lastEmitMs = now;
                        emitProgress("downloading", downloaded, expectedTotalBytes, "Downloading " + label + " dictionary pack...");
                    }
                }
                out.getFD().sync();
            }
            long actualPartLen = partFile.exists() ? partFile.length() : 0L;
            if (actualPartLen < expectedTotalBytes) {
                throw new IOException(
                    "Download interrupted at " + actualPartLen + " of " + expectedTotalBytes + " bytes. Tap Retry to resume."
                );
            }
            if (actualPartLen > expectedTotalBytes) {
                deleteIfExists(partFile);
                deleteIfExists(metaFile);
                throw new IOException("Downloaded archive exceeded expected size; cleared partial file for clean retry.");
            }
        } finally {
            conn.disconnect();
        }
    }

    private long extractPositiveLong(PluginCall call, String key) {
        Object raw = call.getData().opt(key);
        if (raw == null || raw == JSONObject.NULL) {
            return 0L;
        }
        if (raw instanceof Number) {
            long val = ((Number) raw).longValue();
            return val > 0L ? val : 0L;
        }
        if (raw instanceof String) {
            try {
                long val = Long.parseLong(((String) raw).trim());
                return val > 0L ? val : 0L;
            } catch (NumberFormatException ignored) {
                return 0L;
            }
        }
        return 0L;
    }

    private HttpURLConnection openConnectionWithRedirects(String urlStr, long rangeStart) throws IOException {
        String currentUrl = urlStr;
        for (int hop = 0; hop < MAX_REDIRECTS; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "Lexica-Android/1.1.0");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (rangeStart > 0) {
                conn.setRequestProperty("Range", "bytes=" + rangeStart + "-");
            }
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IOException("Redirect without Location header");
                }
                currentUrl = new URL(new URL(currentUrl), location).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("Too many redirects while downloading English pack");
    }

    private String headerOrEmpty(String val) {
        return val == null ? "" : val.trim();
    }

    private String computeBytesSha256(byte[] data) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        digest.update(data);
        return toHex(digest.digest());
    }

    private String computeFileSha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[IO_BUFFER_SIZE];
        try (InputStream in = new BufferedInputStream(new FileInputStream(file), IO_BUFFER_SIZE)) {
            int n;
            while ((n = in.read(buf)) != -1) {
                digest.update(buf, 0, n);
            }
        }
        return toHex(digest.digest());
    }

    private String extractGzipAndHash(File gzFile, File outFile, long expectedBytes) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[IO_BUFFER_SIZE];
        long written = 0L;
        long lastEmitMs = 0L;

        try (GZIPInputStream gzipIn = new GZIPInputStream(new BufferedInputStream(new FileInputStream(gzFile), IO_BUFFER_SIZE), IO_BUFFER_SIZE);
             FileOutputStream out = new FileOutputStream(outFile, false)) {
            int n;
            while ((n = gzipIn.read(buf)) != -1) {
                digest.update(buf, 0, n);
                out.write(buf, 0, n);
                written += n;
                long now = System.currentTimeMillis();
                if (now - lastEmitMs >= 250 || written >= expectedBytes) {
                    lastEmitMs = now;
                    emitProgress("extracting", written, expectedBytes, "Extracting SQLite database...");
                }
            }
            out.getFD().sync();
        }
        return toHex(digest.digest());
    }

    private void populateLayerSummary(JSObject target, JSObject metaSummary, File packsDir) {
        populateLayerSummary(target, metaSummary, packsDir, true);
    }

    private void populateLayerSummary(JSObject target, JSObject metaSummary, File packsDir, boolean deepCheckExtended) {
        target.put("datasetVersion", metaSummary.optString("pack_version", ""));
        int schemaVer = metaSummary.optInt("schema_version", 1);
        target.put("schemaVersion", schemaVer);
        String packLayer = metaSummary.optString("pack_layer", schemaVer >= 3 ? "core" : "full");
        target.put("packLayer", packLayer);
        int acceptedEntries = metaSummary.optInt("accepted_entries", 0);
        target.put("acceptedEntries", acceptedEntries);
        target.put("distinctHeadwords", metaSummary.optInt("distinct_headwords", 0));
        int corePrimarySenses = metaSummary.optInt("core_primary_senses", acceptedEntries);
        target.put("corePrimarySenses", corePrimarySenses);
        target.put("totalWordForms", metaSummary.optInt("total_word_forms", 0));

        String dbPath = target.optString("dbPath", "");
        boolean isHa = dbPath.contains("hausa");
        boolean isYo = dbPath.contains("yoruba");
        boolean isAr = dbPath.contains("arabic");
        boolean isFr = dbPath.contains("french");
        boolean isFf = dbPath.contains("fulfulde");
        boolean isZh = dbPath.contains("chinese");
        File extDb = new File(
            packsDir,
            isHa
                ? "lexica_hausa_extended.db"
                : (isYo
                    ? "lexica_yoruba_extended.db"
                    : (isAr
                        ? "lexica_arabic_extended.db"
                        : (isFr
                            ? "lexica_french_extended.db"
                            : (isFf
                                ? "lexica_fulfulde_extended.db"
                                : (isZh ? "lexica_chinese_extended.db" : EXTENDED_DB_NAME)))))
        );
        boolean extInstalled = false;
        int resolvedTotalSenses = "core".equals(packLayer) ? corePrimarySenses : metaSummary.optInt("total_senses", corePrimarySenses);
        if (extDb.exists() && extDb.length() > 0L) {
            try {
                JSObject extSummary = deepCheckExtended
                    ? validateExtendedDatabase(extDb)
                    : validateExtendedDatabaseFast(extDb);
                int extSenses = extSummary.optInt("total_senses", 0);
                if (extSenses > 0) {
                    resolvedTotalSenses = extSenses;
                }
                extInstalled = true;
            } catch (Exception ignored) {
                extInstalled = false;
            }
        }
        target.put("totalSenses", resolvedTotalSenses);
        target.put("extendedInstalled", extInstalled);
        target.put("extendedDbPath", extInstalled ? extDb.getAbsolutePath() : "");
        target.put("extendedDbSizeBytes", extInstalled ? extDb.length() : 0L);
    }

    private JSObject validateStagingDatabaseFast(File dbFile) throws Exception {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(dbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
            try (Cursor tables = db.rawQuery(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('entries','word_forms','entries_fts','metadata','sources');",
                null
            )) {
                if (!tables.moveToFirst() || tables.getInt(0) < 5) {
                    throw new IOException("Missing required dictionary base tables");
                }
            }
            try (Cursor anyRow = db.rawQuery("SELECT 1 FROM entries LIMIT 1;", null)) {
                if (!anyRow.moveToFirst()) {
                    throw new IOException("Dictionary entries table is empty");
                }
            }
            return readDbMetadataSummary(db);
        } finally {
            if (db != null) {
                db.close();
            }
        }
    }

    private JSObject validateExtendedDatabaseFast(File dbFile) throws Exception {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(dbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
            try (Cursor tables = db.rawQuery(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('metadata','senses_ext','entry_extensions');",
                null
            )) {
                if (!tables.moveToFirst() || tables.getInt(0) < 3) {
                    throw new IOException("Missing required Extended dictionary schema tables");
                }
            }
            try (Cursor anyRow = db.rawQuery("SELECT 1 FROM senses_ext LIMIT 1;", null)) {
                if (!anyRow.moveToFirst()) {
                    throw new IOException("Extended dictionary senses_ext table is empty");
                }
            }
            return readDbMetadataSummary(db);
        } finally {
            if (db != null) {
                db.close();
            }
        }
    }

    private JSObject readDbMetadataSummary(SQLiteDatabase db) {
        JSObject obj = new JSObject();
        try (Cursor c = db.rawQuery("SELECT key, value FROM metadata;", null)) {
            while (c.moveToNext()) {
                String k = c.getString(0);
                String v = c.getString(1);
                if ("accepted_entries".equals(k)
                        || "distinct_headwords".equals(k)
                        || "total_senses".equals(k)
                        || "schema_version".equals(k)
                        || "core_primary_senses".equals(k)
                        || "total_word_forms".equals(k)) {
                    try {
                        obj.put(k, Integer.parseInt(v));
                    } catch (NumberFormatException ignored) {
                        obj.put(k, "schema_version".equals(k) ? 1 : 0);
                    }
                } else {
                    obj.put(k, v);
                }
            }
        }
        if (obj.optInt("accepted_entries", 0) <= 0 && tableExists(db, "entries")) {
            obj.put("accepted_entries", queryIntScalar(db, "SELECT COUNT(*) FROM entries;"));
        }
        return obj;
    }

    private JSObject validateStagingDatabase(File dbFile) throws Exception {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(dbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
            try (Cursor qc = db.rawQuery("PRAGMA quick_check;", null)) {
                if (!qc.moveToFirst() || !"ok".equalsIgnoreCase(qc.getString(0))) {
                    throw new IOException("PRAGMA quick_check failed");
                }
            }
            try (Cursor tables = db.rawQuery(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('entries','word_forms','entries_fts','metadata','sources');",
                null
            )) {
                if (!tables.moveToFirst() || tables.getInt(0) < 5) {
                    throw new IOException("Missing required dictionary base tables");
                }
            }
            boolean hasSensesTable = false;
            try (Cursor sensesCur = db.rawQuery(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='senses';",
                null
            )) {
                hasSensesTable = sensesCur.moveToFirst() && sensesCur.getInt(0) > 0;
            }
            boolean hasPosTable = false;
            try (Cursor posCur = db.rawQuery(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='parts_of_speech';",
                null
            )) {
                hasPosTable = posCur.moveToFirst() && posCur.getInt(0) > 0;
            }
            if (!hasSensesTable && !hasPosTable) {
                throw new IOException("Missing senses or Core parts_of_speech schema table");
            }
            try (Cursor countCur = db.rawQuery("SELECT COUNT(*) FROM entries;", null)) {
                if (!countCur.moveToFirst() || countCur.getInt(0) <= 0) {
                    throw new IOException("Dictionary entries table is empty");
                }
            }
            if (!hasSensesTable && hasPosTable) {
                try (Cursor defCur = db.rawQuery(
                    "SELECT COUNT(*) FROM entries WHERE primary_definition IS NOT NULL AND length(primary_definition) > 0;",
                    null
                )) {
                    if (!defCur.moveToFirst() || defCur.getInt(0) <= 0) {
                        throw new IOException("Core dictionary entries lack primary definitions");
                    }
                }
            }
            return readDbSummaryFromOpenDb(db);
        } finally {
            if (db != null) {
                db.close();
            }
        }
    }

    private JSObject validateExtendedDatabase(File dbFile) throws Exception {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(dbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
            try (Cursor qc = db.rawQuery("PRAGMA quick_check;", null)) {
                if (!qc.moveToFirst() || !"ok".equalsIgnoreCase(qc.getString(0))) {
                    throw new IOException("Extended DB PRAGMA quick_check failed");
                }
            }
            try (Cursor tables = db.rawQuery(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('metadata','senses_ext','entry_extensions');",
                null
            )) {
                if (!tables.moveToFirst() || tables.getInt(0) < 3) {
                    throw new IOException("Missing required Extended dictionary schema tables");
                }
            }
            try (Cursor countCur = db.rawQuery("SELECT COUNT(*) FROM senses_ext;", null)) {
                if (!countCur.moveToFirst() || countCur.getInt(0) <= 0) {
                    throw new IOException("Extended dictionary senses_ext table is empty");
                }
            }
            return readDbSummaryFromOpenDb(db);
        } finally {
            if (db != null) {
                db.close();
            }
        }
    }

    private JSObject readDbSummary(File dbFile) throws Exception {
        SQLiteDatabase db = null;
        try {
            db = SQLiteDatabase.openDatabase(dbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
            return readDbSummaryFromOpenDb(db);
        } finally {
            if (db != null) {
                db.close();
            }
        }
    }

    private boolean tableExists(SQLiteDatabase db, String tableName) {
        try (Cursor c = db.rawQuery(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?;",
            new String[] { tableName }
        )) {
            return c.moveToFirst() && c.getInt(0) > 0;
        }
    }

    private int queryIntScalar(SQLiteDatabase db, String sql) {
        try (Cursor c = db.rawQuery(sql, null)) {
            if (c.moveToFirst()) {
                return c.getInt(0);
            }
        } catch (Exception ignored) {
        }
        return 0;
    }

    private JSObject readDbSummaryFromOpenDb(SQLiteDatabase db) {
        JSObject obj = new JSObject();
        try (Cursor c = db.rawQuery("SELECT key, value FROM metadata;", null)) {
            while (c.moveToNext()) {
                String k = c.getString(0);
                String v = c.getString(1);
                if ("accepted_entries".equals(k)
                        || "distinct_headwords".equals(k)
                        || "total_senses".equals(k)
                        || "schema_version".equals(k)
                        || "core_primary_senses".equals(k)
                        || "total_word_forms".equals(k)) {
                    try {
                        obj.put(k, Integer.parseInt(v));
                    } catch (NumberFormatException ignored) {
                        obj.put(k, "schema_version".equals(k) ? 1 : 0);
                    }
                } else {
                    obj.put(k, v);
                }
            }
        }

        // Always compute live SQLite table counts as source of truth alongside metadata
        if (tableExists(db, "entries")) {
            int liveEntries = queryIntScalar(db, "SELECT COUNT(*) FROM entries;");
            int liveDistinct = queryIntScalar(db, "SELECT COUNT(DISTINCT headword_lower) FROM entries;");
            obj.put("accepted_entries", liveEntries);
            if (liveDistinct > 0) {
                obj.put("distinct_headwords", liveDistinct);
            }
            if (tableExists(db, "senses")) {
                int liveSenses = queryIntScalar(db, "SELECT COUNT(*) FROM senses;");
                if (liveSenses > 0) {
                    obj.put("total_senses", liveSenses);
                }
            } else {
                obj.put("core_primary_senses", liveEntries);
                if (obj.optInt("total_senses", 0) <= 0) {
                    obj.put("total_senses", liveEntries);
                }
            }
        }
        if (tableExists(db, "word_forms")) {
            int liveForms = queryIntScalar(db, "SELECT COUNT(*) FROM word_forms;");
            obj.put("total_word_forms", liveForms);
        }
        if (tableExists(db, "senses_ext")) {
            int liveExtSenses = queryIntScalar(db, "SELECT COUNT(*) FROM senses_ext;");
            if (liveExtSenses > 0) {
                obj.put("total_senses", liveExtSenses);
            }
        }
        return obj;
    }

    private String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private String readTextFile(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] data = new byte[(int) file.length()];
            int total = 0;
            while (total < data.length) {
                int r = fis.read(data, total, data.length - total);
                if (r < 0) break;
                total += r;
            }
            return new String(data, 0, total, StandardCharsets.UTF_8);
        }
    }

    private void writeTextFile(File file, String content) throws IOException {
        try (FileOutputStream fos = new FileOutputStream(file, false)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        }
    }

    private static class CancelledException extends Exception {}
}
