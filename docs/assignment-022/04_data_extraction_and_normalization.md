# LEXICA — Assignment 022: Data Extraction & Arabic Normalization Specification

**Builder Script:** `scripts/build_arabic_schema_v4.py`  
**Unicode Normalization Standard:** Canonical Composition (`NFC`) for stored display forms; layered normalization for search indexing only.

---

## 1. Display Integrity vs. Search Normalization Separation

A central lexicographic principle of Assignment 022 is that **display text is never destructively stripped**:

1. **`entries.headword` & `entries.headword_lower`:** Store the authentic Unicode `NFC` Arabic headword preserving vocalization (*ḥarakāt*: *fatḥa, kasra, ḍamma, sukūn, shadda, tanwīn, dagger alif*) and exact orthography (e.g., `كِتَاب`, `كَتَبَ`, `كُتُب`, `مَكْتَبَة`, `أَكَلَ`, `إِسْلَام`, `عَلَى`). Vocalized homographs such as `كَتَبَ` (*to write*) vs. `كُتِبَ` (*was written*) vs. `كُتُب` (*books*) are kept distinct by `(headword, pos)` key rather than flattened together.
2. **`entries.script_variant`:** Stores the unvocalized surface variant (`كتاب`, `مكتبة`) or Kaikki non-vocalized lemma variant (`word` vs `canonical_hw`) when it differs from `headword`.
3. **`entries.headword_norm` & `entries.script_variant_norm` & `word_forms.form_norm`:** Compute careful search-normalization keys for flexible matching:
   - Strip Arabic diacritics/tashkīl (`U+064B..U+065F`, `U+0670`, `U+06D6..U+06ED`) and *taṭwīl / kashīda* (`U+0640`).
   - Fold Alif variants (`أ`, `إ`, `آ`, `ٱ`) → `ا`.
   - Fold *tāʾ marbūṭa* (`ة`) → `ه`.
   - Fold *alif maqṣūra* (`ى`) → `ي`.
   - Fold *hamza* seats (`ؤ` → `و`, `ئ` → `ي`).

---

## 2. Source-Specific Extraction Rules

### 2.1 Arabic Wiktionary (`ar.wiktionary.org` XML Dump)
- Streams `arwiktionary-latest-pages-articles.xml.bz2` (`ns=0`) and filters for pages containing Arabic language section markers (`{{اللغة|عربية}}`, `== العربية ==`, `{{عربية}}`).
- Extracts numbered definitions (`# ...`), definition-linked usage examples (`#: ...` and `{{مض|...}}`), POS templates (`ARWIKT_POS_MAP`), semantic relation lists (`المرادفات`, `الأضداد`), and root templates (`{{تص-قطع|...}}`, `{{جذر|...}}`, `[[:تصنيف:ر و ت]]`).
- **Stub & Markup Hygiene:**
  - Strips HTML comments, `<ref>` tags, `[[ملف:...]]` / `[[File:...]]` image captions (including nested wikilinks), and remaining/unclosed wikitext templates.
  - Explicitly rejects Wikidata-transclusion stub pages (such as `{{معجمية|L...|معاني}}`) whose fallback `=== المعاني ===` prose merely echoes the headword without a substantive Arabic definition (`norm(def) == norm(headword)`).
  - Enforces `is_genuine_arabic_def()` (minimum 4 Arabic-script letters and Arabic letter count > Latin letter count).

### 2.2 Kaikki / Wiktextract Arabic (`en.wiktionary.org`)
- Distinguishes true **lemma records** (28,408 accepted) from `form-of`, `alt-of`, and `no-gloss` conjugation records (354,276 deferred surface forms).
- Extracts vocalized `canonical` headwords, Latin transliterations (`romanization`), IPA transcriptions (`sounds`), etymology text, `ar-root` templates, bilingual examples, synonyms/antonyms, and dialect/register tags (`detect_kaikki_dialect()`).
- Attaches conjugated verb forms and inflected noun forms to parent lemmas inside Core `word_forms` (matched by exact vocalized `(parent, pos)` or unvocalized parent fallback).

### 2.3 Wikidata Lexemes (`wd:Q13955`) & Open Multilingual WordNet (`omw-arb` + PWN 3.0)
- Rejects entries with corrupted Unicode replacement characters (`U+FFFD` present in two upstream `omw-arb` lines), control characters, wikitext fragments, or trailing digits matching synthetic numbering (`[\u0600-\u06FF]+\s*\d+$`).
- Maps Wikidata `ontolex:Sense` Arabic (`@ar`) and English (`@en`) glosses to `arabic_monolingual_definition`, `english_gloss`, or `bilingual_explanation`, and backfills verified roots via `wdt:P5920`.
- Joins `wn-data-arb.tab` synset IDs with `wn-data-eng.tab` lemmas and Princeton WordNet 3.0 synset glosses from `WNdb-3.0` (`data.{noun,verb,adj,adv}`) plus curated `arb:lemma:root` values.

### 2.4 Tatoeba (`tatoeba-ara`) & Dialect/Conflict Handling
- Links Arabic sentences (`ara_sentences.tsv.bz2`) to English translations (`eng_sentences.tsv.bz2`) via `ara-eng_links.tsv.bz2` using token matching on stripped lemmas (capped at 2 authentic examples per token).
- Preserves variety tags separately: `Modern Standard Arabic (MSA)`, `Classical Arabic`, `Qur'anic Arabic`, `Egyptian Arabic`, `Levantine Arabic`, `Gulf Arabic`, `Iraqi Arabic`, `Maghrebi Arabic`.
- Surfaces cross-source Arabic or English definition disagreements as `has_conflict = 1` (`verification_status = 'conflict_flagged'`) and logs all competing source versions in Extended `conflict_reviews`.
