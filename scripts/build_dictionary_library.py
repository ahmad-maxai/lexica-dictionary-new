#!/usr/bin/env python3
"""
LEXICA Assignment 036 — Unified Offline Dictionary Library Builder & Verifier

Assembles, verifies, and manifests all genuinely available compressed SQLite
dictionary packs into the unified dictionary-library/ layout without
recompressing valid .db.gz files or creating placeholders.

Capabilities:
  - Discovers actual .db.gz files from repo root, dictionary-library/, or --extra-dir
  - Streams decompression to a temporary file to verify:
      * compressed byte size & SHA-256
      * uncompressed byte size & SHA-256
      * SQLite PRAGMA quick_check == 'ok'
      * actual lexical record counts (entries, senses, word_forms)
      * schema_version from pack_metadata (or fallback from verified config)
  - Generates dictionary-library/manifest.json strictly from verified artifacts
  - Stages Android APK assets (--stage-android compact|full|none)
  - Builds single Companion Offline Dictionary Archive (--companion-zip <path>)
    using ZIP_STORED so pre-compressed .db.gz files are never double-compressed
"""

import argparse
import gzip
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

LIBRARY_VERSION = "1.1.0"
MANIFEST_VERSION = 2
APP_MIN_VERSION = "1.3.0"
CHUNK_SIZE = 65536
APK_SAFE_SUFFIX = ".bin"

# Authoritative registry of genuinely published Lexica dictionary packs.
# NOTE: English Extended (0.4.0-extended) has downloadUrl=null and is NOT published,
# so it is intentionally marked absent rather than fabricated with a placeholder.
LANGUAGE_REGISTRY: List[Dict[str, Any]] = [
    {
        "code": "en",
        "dirName": "english",
        "name": "English",
        "nativeName": "English",
        "dir": "ltr",
        "schemaVersion": 3,
        "compactApkIncluded": True,
        "attribution": {
            "sourceName": "English Wiktionary via Kaikki.org",
            "license": "CC BY-SA 4.0 & GFDL",
            "sourceUrl": "https://kaikki.org/dictionary/English/",
        },
        "packs": {
            "core": {
                "packId": "en-wiktionary-sqlite",
                "packVersion": "0.4.0-core",
                "datasetVersion": "2026.11-wiktionary-en-v0.4.0",
                "filename": "lexica_english_core.db.gz",
                "installedFilename": "lexica_englishSQLite.db",
                "releaseTag": "prototype-en-core-v0.4.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-en-core-v0.4.0/lexica_english_core.db.gz",
            },
            "extended": None,
        },
    },
    {
        "code": "ha",
        "dirName": "hausa",
        "name": "Hausa",
        "nativeName": "Hausa",
        "dir": "ltr",
        "schemaVersion": 4,
        "compactApkIncluded": True,
        "attribution": {
            "sourceName": "Kaikki EN-Wiktionary Hausa, Wikidata Q56475 & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC0 1.0; CC BY 2.0 FR",
            "sourceUrl": "https://kaikki.org/dictionary/Hausa/",
        },
        "packs": {
            "core": {
                "packId": "ha-lexica-schema-v4",
                "packVersion": "0.5.0-core",
                "datasetVersion": "2026.11-hausa-schema-v4-v0.5.0",
                "filename": "lexica_hausa_core.db.gz",
                "installedFilename": "lexica_hausaSQLite.db",
                "releaseTag": "prototype-ha-core-v0.5.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ha-core-v0.5.0/lexica_hausa_core.db.gz",
            },
            "extended": {
                "packId": "ha-lexica-schema-v4-extended",
                "packVersion": "0.5.0-extended",
                "datasetVersion": "2026.11-hausa-schema-v4-v0.5.0",
                "filename": "lexica_hausa_extended.db.gz",
                "installedFilename": "lexica_hausa_extended.db",
                "releaseTag": "prototype-ha-core-v0.5.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ha-core-v0.5.0/lexica_hausa_extended.db.gz",
            },
        },
    },
    {
        "code": "yo",
        "dirName": "yoruba",
        "name": "Yoruba",
        "nativeName": "Yorùbá",
        "dir": "ltr",
        "schemaVersion": 4,
        "compactApkIncluded": True,
        "attribution": {
            "sourceName": "Kaikki EN-Wiktionary Yoruba, Wikidata Q34311 & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC0 1.0; CC BY 2.0 FR",
            "sourceUrl": "https://kaikki.org/dictionary/Yoruba/",
        },
        "packs": {
            "core": {
                "packId": "yo-lexica-schema-v4",
                "packVersion": "0.5.1-core",
                "datasetVersion": "2026.11-yoruba-schema-v4-v0.5.1",
                "filename": "lexica_yoruba_core.db.gz",
                "installedFilename": "lexica_yorubaSQLite.db",
                "releaseTag": "prototype-yo-core-v0.5.1",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-yo-core-v0.5.1/lexica_yoruba_core.db.gz",
            },
            "extended": {
                "packId": "yo-lexica-schema-v4-extended",
                "packVersion": "0.5.1-extended",
                "datasetVersion": "2026.11-yoruba-schema-v4-v0.5.1",
                "filename": "lexica_yoruba_extended.db.gz",
                "installedFilename": "lexica_yoruba_extended.db",
                "releaseTag": "prototype-yo-core-v0.5.1",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-yo-core-v0.5.1/lexica_yoruba_extended.db.gz",
            },
        },
    },
    {
        "code": "ff",
        "dirName": "fulfulde",
        "name": "Fulfulde",
        "nativeName": "Fulfulde",
        "dir": "ltr",
        "schemaVersion": 4,
        "compactApkIncluded": True,
        "attribution": {
            "sourceName": "Kaikki EN-Wiktionary Fula/Fulfulde, Wikidata, Tatoeba & Koelle 1854",
            "license": "CC BY-SA 4.0 & GFDL; CC0 1.0; CC BY 2.0 FR",
            "sourceUrl": "https://kaikki.org/dictionary/Fula/",
        },
        "packs": {
            "core": {
                "packId": "ff-lexica-schema-v4",
                "packVersion": "0.8.0-ff-core",
                "datasetVersion": "2026.12-fulfulde-schema-v4-v0.8.0",
                "filename": "lexica_fulfulde_core.db.gz",
                "installedFilename": "lexica_fulfuldeSQLite.db",
                "releaseTag": "prototype-ff-core-v0.8.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ff-core-v0.8.0/lexica_fulfulde_core.db.gz",
            },
            "extended": {
                "packId": "ff-lexica-schema-v4-extended",
                "packVersion": "0.8.0-ff-extended",
                "datasetVersion": "2026.12-fulfulde-schema-v4-v0.8.0",
                "filename": "lexica_fulfulde_extended.db.gz",
                "installedFilename": "lexica_fulfulde_extended.db",
                "releaseTag": "prototype-ff-core-v0.8.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ff-core-v0.8.0/lexica_fulfulde_extended.db.gz",
            },
        },
    },
    {
        "code": "ar",
        "dirName": "arabic",
        "name": "Arabic",
        "nativeName": "العربية",
        "dir": "rtl",
        "schemaVersion": 4,
        "compactApkIncluded": False,
        "attribution": {
            "sourceName": "Arabic Wiktionary, Kaikki EN-Wiktionary Arabic, Wikidata Q13955, OMW Arabic v2 & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC BY-SA 3.0; CC BY 2.0 FR; CC0 1.0; WordNet 3.0",
            "sourceUrl": "https://ar.wiktionary.org/",
        },
        "packs": {
            "core": {
                "packId": "ar-lexica-schema-v4",
                "packVersion": "0.6.0-ar-core",
                "datasetVersion": "2026.11-arabic-schema-v4-v0.6.0",
                "filename": "lexica_arabic_core.db.gz",
                "installedFilename": "lexica_arabicSQLite.db",
                "releaseTag": "prototype-ar-core-v0.6.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ar-core-v0.6.0/lexica_arabic_core.db.gz",
            },
            "extended": {
                "packId": "ar-lexica-schema-v4-extended",
                "packVersion": "0.6.0-ar-extended",
                "datasetVersion": "2026.11-arabic-schema-v4-v0.6.0",
                "filename": "lexica_arabic_extended.db.gz",
                "installedFilename": "lexica_arabic_extended.db",
                "releaseTag": "prototype-ar-core-v0.6.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-ar-core-v0.6.0/lexica_arabic_extended.db.gz",
            },
        },
    },
    {
        "code": "fr",
        "dirName": "french",
        "name": "French",
        "nativeName": "Français",
        "dir": "ltr",
        "schemaVersion": 4,
        "compactApkIncluded": False,
        "attribution": {
            "sourceName": "French Wiktionary, Kaikki EN-Wiktionary French, Wikidata Q150, WOLF/OMW French & Tatoeba",
            "license": "CC BY-SA 4.0 & GFDL; CC0 1.0; CeCILL-C; WordNet 3.0; CC BY 2.0 FR",
            "sourceUrl": "https://fr.wiktionary.org/",
        },
        "packs": {
            "core": {
                "packId": "fr-lexica-schema-v4",
                "packVersion": "0.7.0-fr-core",
                "datasetVersion": "2026.12-french-schema-v4-v0.7.0",
                "filename": "lexica_french_core.db.gz",
                "installedFilename": "lexica_frenchSQLite.db",
                "releaseTag": "prototype-fr-core-v0.7.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-fr-core-v0.7.0/lexica_french_core.db.gz",
            },
            "extended": {
                "packId": "fr-lexica-schema-v4-extended",
                "packVersion": "0.7.0-fr-extended",
                "datasetVersion": "2026.12-french-schema-v4-v0.7.0",
                "filename": "lexica_french_extended.db.gz",
                "installedFilename": "lexica_french_extended.db",
                "releaseTag": "prototype-fr-core-v0.7.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-fr-core-v0.7.0/lexica_french_extended.db.gz",
            },
        },
    },
    {
        "code": "zh",
        "dirName": "chinese",
        "name": "Chinese",
        "nativeName": "中文",
        "dir": "ltr",
        "schemaVersion": 4,
        "compactApkIncluded": False,
        "attribution": {
            "sourceName": "CC-CEDICT, Kaikki EN Wiktionary Chinese & Make Me a Hanzi",
            "license": "CC BY-SA 4.0 & GFDL; LGPL-3.0-or-later",
            "sourceUrl": "https://www.mdbg.net/chinese/dictionary?page=cc-cedict",
        },
        "packs": {
            "core": {
                "packId": "zh-lexica-schema-v4",
                "packVersion": "0.9.0-zh-core",
                "datasetVersion": "2026.12-chinese-schema-v4-v0.9.0",
                "filename": "lexica_chinese_core.db.gz",
                "installedFilename": "lexica_chineseSQLite.db",
                "releaseTag": "prototype-zh-core-v0.9.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-zh-core-v0.9.0/lexica_chinese_core.db.gz",
            },
            "extended": {
                "packId": "zh-lexica-schema-v4-extended",
                "packVersion": "0.9.0-zh-extended",
                "datasetVersion": "2026.12-chinese-schema-v4-v0.9.0",
                "filename": "lexica_chinese_extended.db.gz",
                "installedFilename": "lexica_chinese_extended.db",
                "releaseTag": "prototype-zh-core-v0.9.0",
                "downloadUrl": "https://github.com/ahmad-maxai/lexica-dictionary-new/releases/download/prototype-zh-core-v0.9.0/lexica_chinese_extended.db.gz",
            },
        },
    },
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def inspect_gzip_sqlite(gz_path: Path, tmp_dir: Path) -> Dict[str, Any]:
    """Stream-verify gzip, compute compressed/uncompressed SHA-256, quick_check, and row counts."""
    comp_size = gz_path.stat().st_size
    comp_hash = hashlib.sha256()
    raw_hash = hashlib.sha256()
    raw_size = 0
    tmp_db = tmp_dir / (gz_path.stem + ".verify.db")

    # Compute compressed SHA-256 via streaming read
    with gz_path.open("rb") as f:
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            comp_hash.update(chunk)

    # Stream-decompress into tmp_db and compute uncompressed SHA-256
    try:
        with gzip.open(gz_path, "rb") as zin, tmp_db.open("wb") as zout:
            while True:
                chunk = zin.read(CHUNK_SIZE)
                if not chunk:
                    break
                zout.write(chunk)
                raw_hash.update(chunk)
                raw_size += len(chunk)

        conn = sqlite3.connect(f"file:{tmp_db.resolve()}?mode=ro", uri=True)
        try:
            qc = conn.execute("PRAGMA quick_check;").fetchone()[0]
            if qc != "ok":
                raise RuntimeError(f"SQLite quick_check failed for {gz_path.name}: {qc}")

            tables = {
                row[0]
                for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table';").fetchall()
            }

            entries_count = 0
            senses_count = 0
            word_forms_count = 0
            distinct_headwords = 0
            conflict_count = 0
            schema_version_meta = None

            if "entries" in tables:
                entries_count = int(conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0])
                try:
                    distinct_headwords = int(
                        conn.execute("SELECT COUNT(DISTINCT headword) FROM entries;").fetchone()[0]
                    )
                except sqlite3.OperationalError:
                    distinct_headwords = entries_count
            if "senses_ext" in tables:
                senses_count = int(conn.execute("SELECT COUNT(*) FROM senses_ext;").fetchone()[0])
            elif "senses" in tables:
                senses_count = int(conn.execute("SELECT COUNT(*) FROM senses;").fetchone()[0])
            if "word_forms" in tables:
                word_forms_count = int(conn.execute("SELECT COUNT(*) FROM word_forms;").fetchone()[0])
            if "conflict_reviews" in tables:
                conflict_count = int(conn.execute("SELECT COUNT(*) FROM conflict_reviews;").fetchone()[0])
            for meta_table in ("metadata", "pack_metadata", "meta"):
                if meta_table in tables:
                    try:
                        row = conn.execute(
                            f"SELECT value FROM {meta_table} WHERE key = 'schema_version' LIMIT 1;"
                        ).fetchone()
                        if row and str(row[0]).isdigit():
                            schema_version_meta = int(row[0])
                            break
                    except sqlite3.OperationalError:
                        pass
        finally:
            conn.close()

        return {
            "compressedSizeBytes": comp_size,
            "compressedSha256": comp_hash.hexdigest(),
            "uncompressedSizeBytes": raw_size,
            "uncompressedSha256": raw_hash.hexdigest(),
            "sqliteQuickCheck": "ok",
            "tableCount": len(tables),
            "acceptedEntries": entries_count,
            "distinctHeadwords": distinct_headwords,
            "totalSenses": senses_count,
            "totalWordForms": word_forms_count,
            "conflictCount": conflict_count,
            "schemaVersionDetected": schema_version_meta,
        }
    finally:
        if tmp_db.exists():
            tmp_db.unlink()


def find_source_gz(repo_root: Path, dir_name: str, filename: str, extra_dirs: List[Path]) -> Optional[Path]:
    candidates = [
        repo_root / "dictionary-library" / dir_name / filename,
        repo_root / filename,
    ]
    for d in extra_dirs:
        candidates.append(d / dir_name / filename)
        candidates.append(d / filename)
    for c in candidates:
        if c.is_file() and c.stat().st_size > 0:
            return c
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Build & verify LEXICA unified offline dictionary-library/")
    parser.add_argument("--repo-root", default=".", help="Repository root path")
    parser.add_argument("--out-dir", default="dictionary-library", help="Unified library output directory")
    parser.add_argument("--extra-dir", action="append", default=[], help="Extra search dir(s) for .db.gz files")
    parser.add_argument("--copy-mode", choices=["hardlink", "copy", "none"], default="copy",
                        help="How to populate dictionary-library/<lang>/*.db.gz")
    parser.add_argument("--stage-android", choices=["none", "compact", "full"], default="none",
                        help="Stage compressed assets into android/app/src/main/assets/dictionary-library/ (use 'full' for all 13 packs)")
    parser.add_argument("--stage-only", action="store_true",
                        help="Stage Android assets strictly from existing manifest.json with SHA-256 verification (does not overwrite manifest.json)")
    parser.add_argument("--companion-zip", default="", help="Optional path to write Companion Offline Archive (.zip, ZIP_STORED)")
    parser.add_argument("--companion-release-tag", default="offline-library-v1.0.0", help="Companion release tag metadata")
    parser.add_argument("--skip-verify-cached", action="store_true", help="Reuse cached manifest stats when SHA matches")
    args = parser.parse_args()

    repo_root = Path(args.repo_root).resolve()
    out_dir = Path(args.out_dir).resolve()
    extra_dirs = [Path(d).resolve() for d in args.extra_dir]
    out_dir.mkdir(parents=True, exist_ok=True)

    # Fast CI staging mode: preserve existing verified manifest.json and stage/verify required packs
    if args.stage_only:
        manifest_path = out_dir / "manifest.json"
        if not manifest_path.is_file():
            raise RuntimeError(f"--stage-only requires existing manifest: {manifest_path}")
        if args.stage_android == "none":
            raise RuntimeError("--stage-only requires --stage-android compact or full")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        android_lib = repo_root / "android" / "app" / "src" / "main" / "assets" / "dictionary-library"
        if android_lib.exists():
            shutil.rmtree(android_lib)
        android_lib.mkdir(parents=True, exist_ok=True)
        shutil.copy2(manifest_path, android_lib / "manifest.json")
        staged_count = 0
        staged_bytes = 0
        for lang in manifest.get("languages", []):
            if args.stage_android == "compact" and not lang.get("compactApkIncluded"):
                continue
            for layer in ("core", "extended"):
                pack = lang.get(layer)
                if not pack:
                    continue
                src_gz = find_source_gz(repo_root, lang["dirName"], pack["filename"], extra_dirs)
                if src_gz is None:
                    raise RuntimeError(
                        f"Missing required {args.stage_android} pack: {lang['code']}:{layer} ({pack['filename']})"
                    )
                actual_sha = sha256_file(src_gz)
                if actual_sha != pack["compressedSha256"]:
                    raise RuntimeError(
                        f"SHA-256 mismatch for {pack['filename']}: expected {pack['compressedSha256']}, got {actual_sha}"
                    )
                # Append .bin suffix so Android AAPT2 NEVER strips .gz or decompresses the gzip stream
                apk_asset_rel = pack.get("apkAssetPath") or f"{pack['assetPath']}{APK_SAFE_SUFFIX}"
                dst_file = repo_root / "android" / "app" / "src" / "main" / "assets" / apk_asset_rel
                dst_file.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_gz, dst_file)
                staged_count += 1
                staged_bytes += src_gz.stat().st_size
                print(f"STAGED-OK: {apk_asset_rel} ({src_gz.stat().st_size:,} bytes, SHA-256 verified)")
        print(f"Staged Android assets ({args.stage_android}, stage-only): {staged_count} packs, {staged_bytes:,} bytes -> {android_lib}")
        return 0

    # Load previous manifest for optional fast cache (still checks compressed SHA-256)
    cached_by_asset: Dict[str, Dict[str, Any]] = {}
    prev_manifest_path = out_dir / "manifest.json"
    if args.skip_verify_cached and prev_manifest_path.is_file():
        prev = json.loads(prev_manifest_path.read_text(encoding="utf-8"))
        for lang in prev.get("languages", []):
            for layer in ("core", "extended"):
                p = lang.get(layer)
                if p and p.get("assetPath") and p.get("compressedSha256"):
                    cached_by_asset[p["assetPath"]] = p

    languages_out: List[Dict[str, Any]] = []
    total_compressed = 0
    total_uncompressed = 0
    total_packs = 0
    compact_compressed = 0
    compact_uncompressed = 0
    compact_packs = 0
    missing_packs: List[str] = []

    with tempfile.TemporaryDirectory(prefix="lexica_lib_verify_") as td:
        tmp_dir = Path(td)
        for lang_def in LANGUAGE_REGISTRY:
            lang_dir = out_dir / lang_def["dirName"]
            lang_entry: Dict[str, Any] = {
                "code": lang_def["code"],
                "dirName": lang_def["dirName"],
                "name": lang_def["name"],
                "nativeName": lang_def["nativeName"],
                "dir": lang_def["dir"],
                "schemaVersion": lang_def["schemaVersion"],
                "compactApkIncluded": bool(lang_def["compactApkIncluded"]),
                "attribution": lang_def["attribution"],
                "core": None,
                "extended": None,
            }

            for layer in ("core", "extended"):
                pack_def = lang_def["packs"][layer]
                if pack_def is None:
                    continue
                src_gz = find_source_gz(repo_root, lang_def["dirName"], pack_def["filename"], extra_dirs)
                if src_gz is None:
                    missing_packs.append(f"{lang_def['code']}:{layer} ({pack_def['filename']})")
                    print(f"MISSING: {lang_def['code']}:{layer} -> {pack_def['filename']}")
                    continue

                asset_rel = f"dictionary-library/{lang_def['dirName']}/{pack_def['filename']}"
                dst_gz = lang_dir / pack_def["filename"]
                if args.copy_mode != "none" and src_gz.resolve() != dst_gz.resolve():
                    lang_dir.mkdir(parents=True, exist_ok=True)
                    if dst_gz.exists():
                        dst_gz.unlink()
                    if args.copy_mode == "hardlink":
                        try:
                            os.link(src_gz, dst_gz)
                        except OSError:
                            shutil.copy2(src_gz, dst_gz)
                    else:
                        shutil.copy2(src_gz, dst_gz)

                target_for_check = dst_gz if dst_gz.is_file() else src_gz
                if args.skip_verify_cached and asset_rel in cached_by_asset:
                    cached = cached_by_asset[asset_rel]
                    if sha256_file(target_for_check) == cached["compressedSha256"]:
                        print(f"CACHED-VERIFIED: {asset_rel}")
                        cached = dict(cached)
                        cached["apkAssetPath"] = f"{asset_rel}{APK_SAFE_SUFFIX}"
                        cached["bundledInApk"] = True
                        lang_entry[layer] = cached
                        total_compressed += int(cached["compressedSizeBytes"])
                        total_uncompressed += int(cached["uncompressedSizeBytes"])
                        total_packs += 1
                        if lang_def["compactApkIncluded"]:
                            compact_compressed += int(cached["compressedSizeBytes"])
                            compact_uncompressed += int(cached["uncompressedSizeBytes"])
                            compact_packs += 1
                        continue

                print(f"VERIFYING: {lang_def['code']}:{layer} ({target_for_check.name}, {target_for_check.stat().st_size:,} bytes)...")
                metrics = inspect_gzip_sqlite(target_for_check, tmp_dir)
                schema_ver = metrics["schemaVersionDetected"] or lang_def["schemaVersion"]
                pack_record = {
                    "packId": pack_def["packId"],
                    "language": lang_def["code"],
                    "layer": layer,
                    "format": "sqlite-gzip",
                    "schemaVersion": schema_ver,
                    "packVersion": pack_def["packVersion"],
                    "datasetVersion": pack_def["datasetVersion"],
                    "filename": pack_def["filename"],
                    "installedFilename": pack_def["installedFilename"],
                    "assetPath": asset_rel,
                    "apkAssetPath": f"{asset_rel}{APK_SAFE_SUFFIX}",
                    "releaseTag": pack_def["releaseTag"],
                    "downloadUrl": pack_def["downloadUrl"],
                    "compressedSizeBytes": metrics["compressedSizeBytes"],
                    "compressedSha256": metrics["compressedSha256"],
                    "uncompressedSizeBytes": metrics["uncompressedSizeBytes"],
                    "uncompressedSha256": metrics["uncompressedSha256"],
                    "sqliteQuickCheck": metrics["sqliteQuickCheck"],
                    "tableCount": metrics["tableCount"],
                    "acceptedEntries": metrics["acceptedEntries"],
                    "distinctHeadwords": metrics["distinctHeadwords"],
                    "totalSenses": metrics["totalSenses"],
                    "totalWordForms": metrics["totalWordForms"],
                    "conflictCount": metrics["conflictCount"],
                    "bundledInApk": True,
                    "bundledInCompactApk": bool(lang_def["compactApkIncluded"]),
                    "availableInCompanionArchive": True,
                    "requiredFreeBytes": int(metrics["uncompressedSizeBytes"] * 1.15) + 8 * 1024 * 1024,
                }
                lang_entry[layer] = pack_record
                total_compressed += metrics["compressedSizeBytes"]
                total_uncompressed += metrics["uncompressedSizeBytes"]
                total_packs += 1
                if lang_def["compactApkIncluded"]:
                    compact_compressed += metrics["compressedSizeBytes"]
                    compact_uncompressed += metrics["uncompressedSizeBytes"]
                    compact_packs += 1
                print(
                    f"  OK: {lang_def['code']}:{layer} gz={metrics['compressedSizeBytes']:,}B "
                    f"raw={metrics['uncompressedSizeBytes']:,}B entries={metrics['acceptedEntries']:,} "
                    f"senses={metrics['totalSenses']:,} schema=v{schema_ver}"
                )

            languages_out.append(lang_entry)

    manifest = {
        "format": "lexica-offline-dictionary-library",
        "manifestVersion": MANIFEST_VERSION,
        "libraryVersion": LIBRARY_VERSION,
        "appMinVersion": APP_MIN_VERSION,
        "generatedAtIso": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "compressionFormat": "gzip",
        "apkAssetSuffix": APK_SAFE_SUFFIX,
        "distributionStrategy": {
            "recommended": "full-apk",
            "fullApkBundled": True,
            "bundledLanguages": [l["code"] for l in languages_out],
            "compactApkLanguages": [l["code"] for l in languages_out if l["compactApkIncluded"]],
            "requiresCompanionArchive": False,
        },
        "totals": {
            "languagesCount": len(languages_out),
            "totalAvailablePacks": total_packs,
            "totalCompressedBytes": total_compressed,
            "totalUncompressedBytes": total_uncompressed,
            "bundledApkPacks": total_packs,
            "bundledApkCompressedBytes": total_compressed,
            "compactApkPacks": compact_packs,
            "compactApkCompressedBytes": compact_compressed,
            "compactApkUncompressedBytes": compact_uncompressed,
        },
        "unavailablePacks": [
            {
                "language": "en",
                "layer": "extended",
                "packId": "en-wiktionary-sqlite-extended",
                "reason": "Not published to GitHub Releases (downloadUrl is null in englishDictionaryConfig.ts).",
            }
        ],
        "languages": languages_out,
    }

    manifest_path = out_dir / "manifest.json"
    manifest_text = json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
    manifest_path.write_text(manifest_text, encoding="utf-8")
    print(f"\nWrote manifest: {manifest_path} ({total_packs} packs, gz={total_compressed:,}B, raw={total_uncompressed:,}B)")

    # Optionally stage Android APK assets using .bin suffix to bypass AAPT2 .gz stripping
    if args.stage_android != "none":
        android_lib = repo_root / "android" / "app" / "src" / "main" / "assets" / "dictionary-library"
        if android_lib.exists():
            shutil.rmtree(android_lib)
        android_lib.mkdir(parents=True, exist_ok=True)
        (android_lib / "manifest.json").write_text(manifest_text, encoding="utf-8")
        staged_count = 0
        staged_bytes = 0
        for lang in languages_out:
            if args.stage_android == "compact" and not lang["compactApkIncluded"]:
                continue
            for layer in ("core", "extended"):
                pack = lang.get(layer)
                if not pack:
                    continue
                src_file = out_dir / lang["dirName"] / pack["filename"]
                if not src_file.is_file():
                    raise RuntimeError(f"Cannot stage missing pack: {src_file}")
                apk_asset_rel = pack.get("apkAssetPath") or f"{pack['assetPath']}{APK_SAFE_SUFFIX}"
                dst_file = repo_root / "android" / "app" / "src" / "main" / "assets" / apk_asset_rel
                dst_file.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_file, dst_file)
                staged_count += 1
                staged_bytes += src_file.stat().st_size
        print(f"Staged Android assets ({args.stage_android}): {staged_count} packs, {staged_bytes:,} bytes -> {android_lib}")

    # Optionally build single Companion Offline Dictionary Archive (ZIP_STORED = zero double-compression)
    if args.companion_zip:
        czip_path = Path(args.companion_zip).resolve()
        czip_path.parent.mkdir(parents=True, exist_ok=True)
        if czip_path.exists():
            czip_path.unlink()
        with zipfile.ZipFile(czip_path, "w", compression=zipfile.ZIP_STORED) as zf:
            zf.write(manifest_path, arcname="dictionary-library/manifest.json")
            for lang in languages_out:
                for layer in ("core", "extended"):
                    pack = lang.get(layer)
                    if not pack:
                        continue
                    src_file = out_dir / lang["dirName"] / pack["filename"]
                    if not src_file.is_file():
                        raise RuntimeError(f"Missing pack for companion archive: {src_file}")
                    zf.write(src_file, arcname=pack["assetPath"])
        czip_size = czip_path.stat().st_size
        czip_sha = sha256_file(czip_path)
        print(f"Built Companion Archive: {czip_path} ({czip_size:,} bytes, SHA-256={czip_sha})")

    if missing_packs:
        print(f"\nWARNING: {len(missing_packs)} expected pack(s) missing:")
        for m in missing_packs:
            print(f"  - {m}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
