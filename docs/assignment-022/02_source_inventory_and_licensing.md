# LEXICA — Assignment 022: Arabic Source Inventory & Licensing Audit

**Recovery Branch:** `feature/assignment-022-arabic-corpus-recovery`  
**Machine-Readable Inventories:** `docs/assignment-022/source_inventory.json`, `docs/assignment-022/license_inventory.json`

---

## 1. Licensing Strategy & Compliance Baseline

Every source included in `lexica_arabic_core.db` and `lexica_arabic_extended.db` is verified via primary repository license headers, dump metadata, or public-domain declarations. Because **Arabic Wiktionary** (`CC BY-SA 4.0 & GFDL`), **Kaikki / English Wiktionary Arabic** (`CC BY-SA 4.0 & GFDL`), and **Open Multilingual WordNet Arabic v2** (`CC BY-SA 3.0`) carry ShareAlike terms, compiled Schema v4 Arabic packs carry explicit attribution notices (`sources` table + `arabic_pack_manifest.json`) and ShareAlike-compatible distribution requirements. All GPL-only and machine-translated corpora are strictly excluded.

---

## 2. Included Sources (Verified Open-Licensed, Human/Community Curated)

| Source ID | Code | Source Name | License | Role in Schema v4 | Primary Entries Attributed |
| :--- | :--- | :--- | :--- | :--- | ---: |
| `1` | `arwiktionary` | Arabic Wiktionary (`ar.wiktionary.org`, dump `2026-11-01`) | `CC BY-SA 4.0 & GFDL` | Native Arabic monolingual definitions, examples, synonyms/antonyms, roots | `9,187` |
| `2` | `kaikki-en-wikt-ar` | English Wiktionary Arabic via Kaikki.org (`2026-10-30`) | `CC BY-SA 4.0 & GFDL` | English glosses, IPA pronunciations, etymologies, `ar-root` templates, dialect tags, `356,535` attached inflected forms | `24,116` |
| `3` | `wikidata-q13955` | Wikidata Lexemes Arabic (`wd:Q13955`) | `CC0 1.0` | Arabic/English bilingual senses (`21,856` accepted senses) and `wdt:P5920` root pool (`71,576` lemma–root links) | `10,104` |
| `4` | `omw-arb` | Open Multilingual WordNet Arabic v2 + Princeton WordNet 3.0 | `CC BY-SA 3.0; WordNet 3.0` | Curated academic Arabic lemmas (`37,318` senses), `arb:lemma:root` roots, joined with Princeton WN 3.0 synset glosses | `16,653` |
| `5` | `tatoeba-ara` | Tatoeba Arabic–English Sentence Corpus (`2026-11-21`) | `CC BY 2.0 FR` | Authenticated Arabic usage sentences paired with English translations (`5,741` token buckets attached to Extended senses) | Enrichment (`examples`) |

---

## 3. Audited & Excluded Sources (Primary Rationales)

1. **`Salah-Sal/arabic-wordnet-v4` (`awn4`, sampled `11.8 MB` XML-LMF archive — `136,041` lexical entries / `120,630` synsets):**
   - **Primary Disclosure Quote (from `awn4_sample.xml.gz` LMF header `dc:description`):** *"Arabic translation of Open English WordNet containing 120630 synsets. Translations generated with AI assistance (Google Gemini 3 Pro Preview for core synsets, Anthropic Claude for satellite adjectives)."*
   - **Decision:** **EXCLUDED (`machine_translated`)** from the Core and Extended human/open packs. Zero records imported.
2. **Quranic Arabic Corpus (`https://corpus.quran.com/download/`):**
   - **Primary Header Clause:** *"Permission is granted to copy and distribute verbatim copies of this file, but CHANGING IT IS NOT ALLOWED"* alongside conflicting GNU GPL references.
   - **Decision:** **EXCLUDED** due to modification restriction and GPL/verbatim incompatibility. Zero records imported.
3. **Birzeit University Qabas Lexical Database (`https://sina.birzeit.edu/qabas/`):**
   - **Decision:** **EXCLUDED (`license_unverified`)** — Copyright 2024 Birzeit University; no bulk open-licensed dataset export permitting derivative SQLite compilation was verified. Zero records imported.
4. **Arramooz Alwaseet (`https://github.com/linuxscout/arramooz`):**
   - **Decision:** **EXCLUDED** — Distributed under GNU GPL, whose copyleft terms conflict with multi-licensed CC BY-SA / CC0 / WordNet-3.0 pack distribution without full GPL relicensing. Zero records imported.
