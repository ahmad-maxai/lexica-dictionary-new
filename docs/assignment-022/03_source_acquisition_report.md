# LEXICA — Assignment 022: Source Acquisition Report

**Execution Timestamp:** `2026-11-25`  
**Build Runtime:** `163.44 seconds` | **Peak Builder RSS:** `542,424 KiB` (~530 MiB)

---

## 1. Retrieved Source Archives

| Source | Artifact Path (build cache) | Archive / File Size | Raw Volume Audited | Accepted Output Volume |
| :--- | :--- | ---: | ---: | ---: |
| **Arabic Wiktionary** (`2026-11-01`) | `/tmp/arabic_sources/arwikt/arwiktionary-latest-pages-articles.xml.bz2` | `21,694,139` bytes (`20.69 MiB`) | `404,714` total pages (`341,311` Arabic-section pages) | **`9,196` accepted lexical pages** (`332,115` category/stub/Wikidata-echo pages rejected) |
| **Kaikki / Wiktextract Arabic** (`2026-10-30`) | `/tmp/arabic_sources/kaikki/kaikki.org-dictionary-Arabic.jsonl` | `868,082,330` bytes (`827.87 MiB`) | `233,417` JSONL records (`196,443` conjugation/no-gloss + `12,568` form-of + `24,406` glossed) | **`28,452` accepted lemma records** + **`356,535` real attached inflections** |
| **Wikidata Lexemes (`wd:Q13955`)** | `/tmp/arabic_sources/wikidata/ar_lexemes.jsonl` & `ar_roots.jsonl` | `3,613,726` + `4,968,795` bytes | `22,326` lexeme sense rows + `73,292` `P5920` root links | **`21,856` accepted senses** + `71,576` normalized lemma–root mappings |
| **OMW Arabic v2 + Princeton WN 3.0** | `/tmp/arabic_sources/omw/wn-data-arb.tab`, `wn-data-eng.tab`, `WNdb-3.0.tar.gz` | `1,928,339` + `5,843,130` + `10,518,425` bytes | `54,966` `wn-data-arb` tab rows | **`37,318` Arabic–English synset senses** + curated `arb:lemma:root` values |
| **Tatoeba (`ara` / `ara-eng`)** | `/tmp/arabic_sources/tatoeba/{ara_sentences,ara-eng_links,eng_sentences}.tsv.bz2` | `772,392` + `299,775` + `24,954,390` bytes | Linked Arabic–English sentence pairs | **`5,741` token example buckets** linked cleanly to matching entries |

---

## 2. Acquisition Target Verification

| Metric | Target | Reconstructed Value | Source Basis |
| :--- | ---: | ---: | :--- |
| Distinct Arabic Headwords | `30,000+` | **`55,954`** | Union of Arabic Wiktionary, Kaikki, Wikidata, OMW Arabic v2 (`60,060` `(headword, pos)` entries) |
| Inflected / Surface / Root Forms | `50,000+` | **`725,247`** | Real Kaikki conjugated verb/noun forms (`356,535`), unvocalized forms, Wiktionary plurals, verified roots |
| Extended Senses (`senses_ext`) | `60,000+` | **`127,456`** | Deduplicated multi-source Arabic & English senses across all 4 lexical sources |
| Genuine Arabic Monolingual / Bilingual Defs | Maximize | **`18,939`** (`15,384` monolingual + `3,555` bilingual) | Verified Arabic definitions from Arabic Wiktionary & Wikidata `@ar` (zero English glosses misclassified) |
| Synthetic / Fabricated / Machine-Translated | `0` | **`0`** | Strictly enforced by builder validators and `tests/arabic-corpus-recovery.test.ts` |

---

## 3. Quality Filtering Highlights During Acquisition

1. **Eliminated `7,441` Arabic Wiktionary Wikidata-Transclusion Stubs:** Pages containing `{{معجمية|L...|معاني}}` with no human-authored prose previously reduced after template stripping to the bare headword echoed as a definition (`آبَلَ` → `آبَلَ`). These were detected and rejected during recovery reconstruction.
2. **Eliminated `123,494` Kaikki English Form-Tag Descriptions:** Verb paradigm labels like `": third-person masculine singular non-past passive jussive of كَتَبَ"` previously leaked into `word_forms`. Tightening surface-form validation restricted `word_forms` exclusively to genuine Arabic script forms and explicit `root:` indices.
3. **Eliminated `2` Corrupted Upstream UTF-8 Truncations:** Rejected upstream `omw-arb` entries ending in Unicode replacement character `U+FFFD` (`بِشكْلٍ ش`).
