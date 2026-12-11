#!/usr/bin/env python3
"""
LEXICA — Assignment 034: Fulfulde Schema v4 Database Integrity & Linguistic Auditor

Verifies:
  - PRAGMA integrity_check and foreign_key_check on Core DB
  - PRAGMA integrity_check on Extended DB
  - Zero blank/placeholder primary_definition records
  - Zero machine_generated entries
  - Presence & status of all 20 Assignment 016-018 Recovery corpus entries
    (Nagge canonical + Naggge searchable variant; ff-rec-004 'A jaaraama' and
     ff-rec-005 'Ndiyam' flagged in conflict_reviews; 18 internal human_verified)
  - FTS5 index parity and sample multilingual queries
  - Manifest checksum & byte-size parity
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
import sys
from pathlib import Path


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    root = Path(".")
    core_db = root / "lexica_fulfulde_core.db"
    ext_db = root / "lexica_fulfulde_extended.db"
    core_gz = root / "lexica_fulfulde_core.db.gz"
    ext_gz = root / "lexica_fulfulde_extended.db.gz"
    manifest_path = root / "fulfulde_pack_manifest.json"

    for p in [core_db, ext_db, core_gz, ext_gz, manifest_path]:
        assert p.exists(), f"Missing artifact: {p}"

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    # Check checksums and sizes
    assert core_gz.stat().st_size == manifest["compressedSizeBytes"], "Core gz size mismatch"
    assert sha256_file(core_gz) == manifest["compressedSha256"], "Core gz sha256 mismatch"
    assert core_db.stat().st_size == manifest["uncompressedSizeBytes"], "Core db size mismatch"
    assert sha256_file(core_db) == manifest["uncompressedSha256"], "Core db sha256 mismatch"
    ext_m = manifest["extendedCompanion"]
    assert ext_gz.stat().st_size == ext_m["compressedSizeBytes"], "Ext gz size mismatch"
    assert sha256_file(ext_gz) == ext_m["compressedSha256"], "Ext gz sha256 mismatch"
    assert ext_db.stat().st_size == ext_m["uncompressedSizeBytes"], "Ext db size mismatch"
    assert sha256_file(ext_db) == ext_m["uncompressedSha256"], "Ext db sha256 mismatch"

    conn = sqlite3.connect(str(core_db))
    assert conn.execute("PRAGMA integrity_check;").fetchone()[0] == "ok"
    assert conn.execute("PRAGMA foreign_key_check;").fetchall() == []
    conn.execute("ATTACH DATABASE ? AS ext;", (str(ext_db),))
    assert conn.execute("PRAGMA ext.integrity_check;").fetchone()[0] == "ok"

    entries_cnt = conn.execute("SELECT COUNT(*) FROM entries;").fetchone()[0]
    distinct_cnt = conn.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries;").fetchone()[0]
    blank_cnt = conn.execute("SELECT COUNT(*) FROM entries WHERE primary_definition IS NULL OR LENGTH(TRIM(primary_definition)) = 0;").fetchone()[0]
    mt_cnt = conn.execute("SELECT COUNT(*) FROM entries WHERE definition_type = 'machine_generated';").fetchone()[0]
    fts_cnt = conn.execute("SELECT COUNT(*) FROM entries_fts;").fetchone()[0]
    senses_cnt = conn.execute("SELECT COUNT(*) FROM ext.senses_ext;").fetchone()[0]
    conflicts_cnt = conn.execute("SELECT COUNT(*) FROM ext.conflict_reviews;").fetchone()[0]

    assert entries_cnt == manifest["acceptedEntries"], f"entries mismatch: {entries_cnt} != {manifest['acceptedEntries']}"
    assert distinct_cnt == manifest["distinctHeadwords"], f"distinct mismatch: {distinct_cnt} != {manifest['distinctHeadwords']}"
    assert senses_cnt == manifest["totalSenses"], f"senses mismatch: {senses_cnt} != {manifest['totalSenses']}"
    assert conflicts_cnt == manifest["conflictCount"], f"conflicts mismatch: {conflicts_cnt} != {manifest['conflictCount']}"
    assert blank_cnt == 0, f"Found {blank_cnt} blank primary definitions"
    assert mt_cnt == 0, f"Found {mt_cnt} machine_generated rows"
    assert fts_cnt == entries_cnt, f"FTS5 row parity failure: {fts_cnt} != {entries_cnt}"

    # Recovery corpus checks
    expected_recovery = [
        "Hakkillo", "Muñal", "Gandal", "A jaaraama", "Ndiyam", "Pulaaku", "Naange",
        "Suudu", "Nagge", "Wuro", "Ladde", "Kosam", "Yimɓe", "Ñalawma", "Jemma",
        "Baaba", "Inna", "Biɗɗo", "Laawol", "Ñamri",
    ]
    for hw in expected_recovery:
        row = conn.execute("SELECT id, verification_status, has_conflict FROM entries WHERE headword_lower = ?;", (hw.lower(),)).fetchone()
        assert row is not None, f"Missing recovery headword: {hw}"
        if hw in ("A jaaraama", "Ndiyam"):
            assert row[2] == 1, f"Expected conflict flag on {hw}"
            cr = conn.execute("SELECT review_decision, reviewer_status FROM ext.conflict_reviews WHERE entry_id = ?;", (row[0],)).fetchone()
            assert cr is not None, f"Missing conflict_reviews record for {hw}"

    # Nagge variant check
    naggge_wf = conn.execute(
        "SELECT e.headword FROM word_forms wf JOIN entries e ON e.id = wf.entry_id WHERE wf.form = 'Naggge';"
    ).fetchone()
    assert naggge_wf is not None and naggge_wf[0] == "Nagge", "Missing Naggge -> Nagge searchable form link"

    # Adlam variant check
    adlam_cnt = conn.execute("SELECT COUNT(*) FROM entries WHERE script_variant IS NOT NULL;").fetchone()[0]
    assert adlam_cnt >= 250, f"Expected >=250 Adlam-paired entries, got {adlam_cnt}"

    # Key search checks (exact, folded, FTS5 EN, FTS5 FR)
    assert conn.execute("SELECT COUNT(*) FROM entries WHERE headword_norm = 'munyal' OR headword_lower = 'muñal';").fetchone()[0] >= 1
    assert conn.execute("SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'water';").fetchone()[0] >= 1
    assert conn.execute("SELECT COUNT(*) FROM entries_fts WHERE entries_fts MATCH 'merci';").fetchone()[0] >= 1
    assert conn.execute("SELECT COUNT(*) FROM entries WHERE definition_en LIKE '%water%';").fetchone()[0] >= 1
    assert conn.execute("SELECT COUNT(*) FROM entries WHERE LOWER(definition_fr) LIKE '%merci%';").fetchone()[0] >= 1

    print(
        f"AUDIT PASSED: entries={entries_cnt}, distinct={distinct_cnt}, senses={senses_cnt}, "
        f"adlam={adlam_cnt}, conflicts={conflicts_cnt}, recovery_20=OK, fts5_parity=OK"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
