#!/usr/bin/env python3
"""
LEXICA — Assignment 033: Independent French Corpus Quality Audit Script
Target: Schema v4 French Core & Extended SQLite Databases
"""

import gzip
import hashlib
import json
import os
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path

CORE_DB_DEFAULT = "lexica_french_core.db"
EXT_DB_DEFAULT = "lexica_french_extended.db"


def sha256_file(filepath: str) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def run_audit(core_db_path: str, ext_db_path: str, json_out: str | None = None) -> None:
    print("=" * 70)
    print("LEXICA — ASSIGNMENT 033: INDEPENDENT FRENCH CORPUS QUALITY AUDIT")
    print("=" * 70)

    if not os.path.exists(core_db_path) or not os.path.exists(ext_db_path):
        print(f"ERROR: Database files not found at {core_db_path} or {ext_db_path}")
        sys.exit(1)

    core_size = os.path.getsize(core_db_path)
    ext_size = os.path.getsize(ext_db_path)
    core_sha = sha256_file(core_db_path)
    ext_sha = sha256_file(ext_db_path)

    conn_core = sqlite3.connect(core_db_path)
    conn_ext = sqlite3.connect(ext_db_path)

    core_integ = conn_core.execute("PRAGMA integrity_check").fetchall()
    core_fk = conn_core.execute("PRAGMA foreign_key_check").fetchall()
    ext_integ = conn_ext.execute("PRAGMA integrity_check").fetchall()
    ext_fk = conn_ext.execute("PRAGMA foreign_key_check").fetchall()

    assert core_integ[0][0] == "ok", f"Core integrity failed: {core_integ}"
    assert len(core_fk) == 0, f"Core FK violations: {core_fk}"
    assert ext_integ[0][0] == "ok", f"Extended integrity failed: {ext_integ}"
    assert len(ext_fk) == 0, f"Extended FK violations: {ext_fk}"

    entry_count = conn_core.execute("SELECT COUNT(*) FROM entries").fetchone()[0]
    fts_count = conn_core.execute("SELECT COUNT(*) FROM entries_fts").fetchone()[0]
    assert entry_count == fts_count, f"FTS5 mismatch: {entry_count} != {fts_count}"

    distinct_hw = conn_core.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries").fetchone()[0]
    distinct_hw_norm = conn_core.execute("SELECT COUNT(DISTINCT COALESCE(headword_norm, headword_lower)) FROM entries").fetchone()[0]
    total_word_forms = conn_core.execute("SELECT COUNT(*) FROM word_forms").fetchone()[0]
    total_senses_ext = conn_ext.execute("SELECT COUNT(*) FROM senses_ext").fetchone()[0]
    conflict_count = conn_ext.execute("SELECT COUNT(*) FROM conflict_reviews").fetchone()[0]
    with_gender = conn_core.execute("SELECT COUNT(*) FROM entries WHERE gender_or_class IS NOT NULL").fetchone()[0]
    with_vgroup = conn_core.execute("SELECT COUNT(*) FROM entries WHERE verb_group IS NOT NULL").fetchone()[0]
    with_ipa = conn_core.execute("SELECT COUNT(*) FROM entries WHERE primary_ipa IS NOT NULL").fetchone()[0]
    with_examples = conn_ext.execute("SELECT COUNT(*) FROM senses_ext WHERE examples IS NOT NULL AND examples != '[]'").fetchone()[0]

    def_types = dict(conn_core.execute("SELECT definition_type, COUNT(*) FROM entries GROUP BY definition_type").fetchall())
    assert def_types.get("machine_translated", 0) == 0, "Unexpected machine_translated entries!"

    # Hygiene checks (escape literal underscore so SQLite LIKE treats it strictly)
    synthetic_hw = conn_core.execute("SELECT COUNT(*) FROM entries WHERE headword LIKE 'word\\_%' ESCAPE '\\' OR headword LIKE 'entry\\_%' ESCAPE '\\' OR headword LIKE '%synthetic%'").fetchone()[0]
    lorem_defs = conn_core.execute("SELECT COUNT(*) FROM entries WHERE primary_definition LIKE '%Lorem ipsum%' OR primary_definition = 'placeholder' OR primary_definition LIKE 'French lexical entry%'").fetchone()[0]
    wikitext_leak = conn_core.execute("SELECT COUNT(*) FROM entries WHERE primary_definition LIKE '%{{%' OR primary_definition LIKE '%[[%'").fetchone()[0]
    html_leak = conn_core.execute("SELECT COUNT(*) FROM entries WHERE primary_definition LIKE '%<div%' OR primary_definition LIKE '%<span%' OR primary_definition LIKE '%<ref%'").fetchone()[0]
    assert synthetic_hw == 0 and lorem_defs == 0 and wikitext_leak == 0 and html_leak == 0, "Hygiene violation detected!"

    non_nfc = sum(
        1 for (hw,) in conn_core.execute("SELECT headword FROM entries").fetchall()
        if unicodedata.normalize("NFC", hw) != hw
    )
    assert non_nfc == 0, f"NFC violations: {non_nfc}"

    # Linguistic lookup gates
    checks = {}
    checks["exact_cafe"] = conn_core.execute("SELECT headword, definition_fr, definition_en FROM entries WHERE headword_lower = 'café' LIMIT 3").fetchall()
    checks["accent_insensitive_ete"] = conn_core.execute("SELECT headword FROM entries WHERE headword_lower = 'été' OR headword_norm = 'ete' LIMIT 5").fetchall()
    checks["ligature_coeur"] = conn_core.execute("SELECT headword FROM entries WHERE headword_norm = 'coeur' OR headword_lower = 'cœur' LIMIT 5").fetchall()
    checks["apostrophe_aujourdhui"] = conn_core.execute("SELECT e.headword FROM entries e LEFT JOIN word_forms wf ON wf.entry_id = e.id WHERE e.headword_lower = 'aujourd''hui' OR wf.form = 'aujourdhui' LIMIT 5").fetchall()
    checks["plural_chevaux"] = conn_core.execute("SELECT DISTINCT e.headword FROM word_forms wf JOIN entries e ON e.id = wf.entry_id WHERE wf.form = 'chevaux' LIMIT 5").fetchall()
    checks["fem_belles"] = conn_core.execute("SELECT DISTINCT e.headword FROM word_forms wf JOIN entries e ON e.id = wf.entry_id WHERE wf.form = 'belles' LIMIT 5").fetchall()
    checks["conj_suis"] = conn_core.execute("SELECT DISTINCT e.headword, wf.form_label FROM word_forms wf JOIN entries e ON e.id = wf.entry_id WHERE wf.form = 'suis' LIMIT 6").fetchall()
    checks["conj_mangeons"] = conn_core.execute("SELECT DISTINCT e.headword FROM word_forms wf JOIN entries e ON e.id = wf.entry_id WHERE wf.form = 'mangeons' LIMIT 5").fetchall()
    checks["en_reverse_book"] = conn_core.execute("SELECT e.headword, e.definition_en FROM entries_fts f JOIN entries e ON f.rowid = e.id WHERE entries_fts MATCH 'definition_en: book' LIMIT 5").fetchall()

    print(f"Core DB: {core_size:,} bytes | SHA-256: {core_sha}")
    print(f"Ext  DB: {ext_size:,} bytes | SHA-256: {ext_sha}")
    print(f"Entries: {entry_count:,} | Distinct headwords: {distinct_hw:,} | Normalized lemmas: {distinct_hw_norm:,}")
    print(f"Word forms: {total_word_forms:,} | Extended senses: {total_senses_ext:,} | Conflicts: {conflict_count:,}")
    print(f"With gender: {with_gender:,} | Verb groups: {with_vgroup:,} | IPA: {with_ipa:,} | Examples: {with_examples:,}")
    print(f"Definition types: {def_types}")
    for k, v in checks.items():
        print(f"  Check {k}: {v[:3]}")
        assert len(v) > 0, f"Linguistic verification check failed: {k}"

    summary = {
        "status": "PASS",
        "coreSizeBytes": core_size,
        "coreSha256": core_sha,
        "extSizeBytes": ext_size,
        "extSha256": ext_sha,
        "entries": entry_count,
        "distinctHeadwords": distinct_hw,
        "distinctNormalizedLemmas": distinct_hw_norm,
        "totalWordForms": total_word_forms,
        "totalSenses": total_senses_ext,
        "withGender": with_gender,
        "withVerbGroup": with_vgroup,
        "withIpa": with_ipa,
        "sensesWithExamples": with_examples,
        "conflictCount": conflict_count,
        "definitionTypes": def_types,
        "nonNfcViolations": non_nfc,
        "checksPassed": list(checks.keys()),
    }
    if json_out:
        Path(json_out).parent.mkdir(parents=True, exist_ok=True)
        Path(json_out).write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    conn_core.close()
    conn_ext.close()
    print("AUDIT SUMMARY: ALL FRENCH CORE AND EXTENDED INTEGRITY GATES PASSED")


if __name__ == "__main__":
    c_path = sys.argv[1] if len(sys.argv) > 1 else CORE_DB_DEFAULT
    e_path = sys.argv[2] if len(sys.argv) > 2 else EXT_DB_DEFAULT
    j_path = sys.argv[3] if len(sys.argv) > 3 else "docs/assignment-033/french_audit_verification.json"
    run_audit(c_path, e_path, j_path)
