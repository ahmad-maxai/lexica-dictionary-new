#!/usr/bin/env python3
"""
LEXICA Assignment 037 — Compiled APK Dictionary Bundle Verifier

Independently opens a compiled Android APK (ZIP archive) and proves that every
verified compressed dictionary pack declared in manifest.json is physically
bundled inside assets/dictionary-library/ as an untouched, stored (compress_type=0)
GZIP stream with exact byte size and SHA-256 match.
"""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

CHUNK = 65536


def verify_apk(apk_path: Path, expected_manifest_path: Path) -> int:
    if not apk_path.is_file():
        print(f"FAIL: APK not found: {apk_path}", file=sys.stderr)
        return 1

    apk_size = apk_path.stat().st_size
    expected_manifest = json.loads(expected_manifest_path.read_text(encoding="utf-8"))

    errors = []
    verified = []
    total_bundled_bytes = 0

    with zipfile.ZipFile(apk_path, "r") as apk:
        entries = {info.filename: info for info in apk.infolist()}

        # Check manifest inside APK
        manifest_entry_name = "assets/dictionary-library/manifest.json"
        if manifest_entry_name not in entries:
            print(f"FAIL: Missing {manifest_entry_name} inside APK", file=sys.stderr)
            return 1

        apk_manifest = json.loads(apk.read(manifest_entry_name).decode("utf-8"))
        if apk_manifest.get("libraryVersion") != expected_manifest.get("libraryVersion"):
            errors.append(
                f"Manifest libraryVersion mismatch: APK={apk_manifest.get('libraryVersion')} "
                f"vs expected={expected_manifest.get('libraryVersion')}"
            )

        # Ensure zero accidentally decompressed .db files live under assets/dictionary-library/
        raw_dbs = [
            name for name in entries
            if name.startswith("assets/dictionary-library/") and name.endswith(".db")
        ]
        if raw_dbs:
            errors.append(f"AAPT2 decompressed .db files found inside APK: {raw_dbs}")

        # Verify every single declared pack physically exists, is ZIP_STORED, has gzip magic, exact size & SHA-256
        for lang in expected_manifest.get("languages", []):
            for layer in ("core", "extended"):
                pack = lang.get(layer)
                if not pack:
                    continue
                apk_asset_rel = pack.get("apkAssetPath") or f"{pack['assetPath']}.bin"
                zip_name = f"assets/{apk_asset_rel}"
                if zip_name not in entries:
                    errors.append(f"MISSING in APK: {zip_name} ({lang['code']}:{layer})")
                    continue

                info = entries[zip_name]
                if info.compress_type != zipfile.ZIP_STORED:
                    errors.append(
                        f"NOT STORED (double-compressed/deflated): {zip_name} compress_type={info.compress_type}"
                    )

                expected_size = int(pack["compressedSizeBytes"])
                if info.file_size != expected_size:
                    errors.append(
                        f"SIZE MISMATCH: {zip_name} actual={info.file_size} expected={expected_size}"
                    )

                h = hashlib.sha256()
                magic = b""
                read_bytes = 0
                with apk.open(info, "r") as zf:
                    while True:
                        chunk = zf.read(CHUNK)
                        if not chunk:
                            break
                        if len(magic) < 2:
                            magic += chunk[: 2 - len(magic)]
                        h.update(chunk)
                        read_bytes += len(chunk)

                if magic != b"\x1f\x8b":
                    errors.append(f"INVALID GZIP MAGIC: {zip_name} magic={magic.hex()}")

                actual_sha = h.hexdigest()
                expected_sha = pack["compressedSha256"].lower()
                if actual_sha != expected_sha:
                    errors.append(
                        f"SHA-256 MISMATCH: {zip_name} actual={actual_sha} expected={expected_sha}"
                    )
                else:
                    verified.append((lang["code"], layer, zip_name, read_bytes, info.compress_type, actual_sha))
                    total_bundled_bytes += read_bytes

    print(f"=== LEXICA APK Dictionary Bundle Verification ===")
    print(f"APK: {apk_path} ({apk_size:,} bytes / {apk_size / (1024 * 1024):.2f} MiB)")
    print(f"Verified packs: {len(verified)} / {expected_manifest['totals']['totalAvailablePacks']}")
    print(f"Total bundled compressed bytes: {total_bundled_bytes:,} ({total_bundled_bytes / (1024 * 1024):.2f} MiB)")
    for code, layer, name, size, ctype, sha in verified:
        print(f"  OK [{code}:{layer:8s}] {name} size={size:,}B type={ctype} sha256={sha[:16]}...")

    if errors:
        print("\nVERIFICATION FAILED:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print("\nALL BUNDLED DICTIONARY PACKS VERIFIED INSIDE APK.")
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: verify_apk_dictionary_bundle.py <path-to-app-debug.apk> [manifest.json]", file=sys.stderr)
        return 2
    apk = Path(sys.argv[1])
    manifest = Path(sys.argv[2]) if len(sys.argv) >= 3 else Path("dictionary-library/manifest.json")
    return verify_apk(apk, manifest)


if __name__ == "__main__":
    sys.exit(main())
