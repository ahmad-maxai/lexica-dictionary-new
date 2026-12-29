#!/usr/bin/env python3
"""Audit script for LEXICA Assignment 035 Chinese Schema v4 Core + Extended SQLite databases."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path


def main() -> None:
    manifest = json.loads(Path("chinese_pack_manifest.json").read_text(encoding="utf-8"))
    core = sqlite3.connect("file:lexica_chinese_core.db?mode=ro", uri=True)
    core.execute("ATTACH DATABASE 'lexica_chinese_extended.db' AS ext;")

    assert core.execute("PRAGMA quick_check;").fetchone()[0] == "ok"
    assert core.execute("PRAGMA ext.quick_check;").fetchone()[0] == "ok"

    entries_count = core.execute("SELECT COUNT(*) FROM entries;").fetchone()[0]
    distinct_simp = core.execute("SELECT COUNT(DISTINCT headword_lower) FROM entries;").fetchone()[0]
    senses_count = core.execute("SELECT COUNT(*) FROM ext.senses_ext;").fetchone()[0]
    chars_count = core.execute("SELECT COUNT(*) FROM characters;").fetchone()[0]
    assert entries_count == manifest["acceptedEntries"], (entries_count, manifest["acceptedEntries"])
    assert distinct_simp == manifest["distinctHeadwords"], (distinct_simp, manifest["distinctHeadwords"])
    assert senses_count == manifest["totalSenses"], (senses_count, manifest["totalSenses"])
    assert chars_count >= 9000, f"Expected >= 9000 Make Me a Hanzi characters, got {chars_count}"

    # 1. Verify Simplified & Traditional pairs
    for simp, trad, py_sub in [
        ("你好", "你好", "nǐ hǎo"),
        ("学习", "學習", "xué xí"),
        ("书", "書", "shū"),
        ("中国", "中國", "zhōng guó"),
        ("水", "水", "shuǐ"),
        ("谢谢", "謝謝", "xiè xie"),
        ("计算机", "計算機", "jì suàn jī"),
    ]:
        row = core.execute(
            "SELECT id, headword, script_variant, pinyin, pinyin_norm, entry_kind, definition_en FROM entries WHERE headword = ? LIMIT 5;",
            (simp,),
        ).fetchall()
        assert row, f"Missing Simplified entry {simp}"
        if trad != simp:
            assert any(r[2] == trad for r in row), f"Missing Traditional variant {trad} for {simp}"

    # 2. Verify character vs word segregation
    water_row = core.execute(
        "SELECT entry_kind FROM entries WHERE headword = '水' LIMIT 1;"
    ).fetchone()
    study_row = core.execute(
        "SELECT entry_kind FROM entries WHERE headword = '学习' LIMIT 1;"
    ).fetchone()
    assert water_row and water_row[0] == "character"
    assert study_row and study_row[0] == "word"

    # 3. Verify Pinyin without tones
    xue = core.execute(
        "SELECT headword, pinyin FROM entries WHERE pinyin_compact = 'xuexi' LIMIT 5;"
    ).fetchall()
    assert any(r[0] == "学习" for r in xue), f"Toneless pinyin xuexi failed: {xue}"

    # 4. Verify measure words preserved
    mw_row = core.execute(
        "SELECT headword, measure_words FROM entries WHERE headword = '书' AND measure_words IS NOT NULL LIMIT 1;"
    ).fetchone()
    assert mw_row, "Expected measure words for 书 (CL:本)"

    # 5. Verify English reverse lookup via FTS5 (detail=none compatible)
    water_fts = core.execute(
        """
        SELECT e.headword, e.definition_en
        FROM entries_fts f
        JOIN entries e ON f.rowid = e.id
        WHERE entries_fts MATCH '"water"'
        ORDER BY
          CASE WHEN LOWER(TRIM(e.primary_definition)) = 'water' THEN 0
               WHEN LOWER(e.definition_en) LIKE 'water;%' THEN 1
               ELSE 2 END ASC,
          LENGTH(e.definition_en) ASC
        LIMIT 20;
        """
    ).fetchall()
    assert any(r[0] == "水" for r in water_fts), f"English reverse lookup for 'water' missed 水: {water_fts[:5]}"

    # 6. Verify Make Me a Hanzi radical & decomposition
    ch = core.execute("SELECT char, radical, decomposition FROM characters WHERE char = '好';").fetchone()
    assert ch and ch[1] == "女", f"Unexpected character info for 好: {ch}"

    # 7. Verify Extended examples & etymology populated
    ex_count = core.execute("SELECT COUNT(*) FROM ext.senses_ext WHERE examples IS NOT NULL;").fetchone()[0]
    et_count = core.execute("SELECT COUNT(*) FROM ext.entry_extensions WHERE etymology IS NOT NULL;").fetchone()[0]
    assert ex_count >= 500, f"Expected >= 500 example-enriched senses, got {ex_count}"
    assert et_count >= 500, f"Expected >= 500 etymology-enriched entries, got {et_count}"

    core.close()
    print(
        f"CHINESE AUDIT PASSED: entries={entries_count}, distinct={distinct_simp}, "
        f"senses={senses_count}, chars={chars_count}, examples_senses={ex_count}, "
        f"etymologies={et_count}, mw={manifest['measureWordEntriesCount']}, "
        f"conflicts={manifest['conflictCount']}"
    )


if __name__ == "__main__":
    main()
