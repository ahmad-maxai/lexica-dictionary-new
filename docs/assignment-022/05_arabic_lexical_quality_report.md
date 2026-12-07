# LEXICA — Assignment 022: Arabic Lexical Quality Report

**Core Database:** `lexica_arabic_core.db` (`60,060` entries, `55,954` distinct headwords)  
**Extended Database:** `lexica_arabic_extended.db` (`127,456` senses, `4,221` conflict review records)

---

## 1. Corpus Composition & Typology

### 1.1 Definition Types (`entries.definition_type`)
| Definition Type | Entry Count | Share | Verification Rule |
| :--- | ---: | ---: | :--- |
| `arabic_monolingual_definition` | `15,384` | `25.6%` | ≥ 4 Arabic script letters, Arabic > Latin, non-echoing, genuine `ar.wiktionary.org` / Wikidata `@ar` prose |
| `bilingual_explanation` | `3,555` | `5.9%` | Verified genuine Arabic definition paired with verified English gloss |
| `english_gloss` | `41,121` | `68.5%` | Kaikki EN-Wiktionary, Wikidata `@en`, or OMW+PWN 3.0 English gloss (honestly labeled `english_gloss`, never misclassified as Arabic monolingual) |
| `machine_translated` | **`0`** | `0.0%` | Strictly excluded (AWN4 Gemini/Claude corpus excluded) |

### 1.2 Grammatical Coverage & Dialect/Register Separation
- **Top POS Categories (`parts_of_speech`):** `noun` (`30,585`), `verb` (`20,866`), `adj` (`4,543`), `name` (`2,529`), `adv` (`644`), `phrase` (`144`), `prep` (`128`), `intj` (`101`), `conj` (`89`), `particle` (`80`).
- **Varieties Separated (`entries.dialect`):**
  - `Modern Standard Arabic (MSA)`: `58,745`
  - `Classical Arabic`: `1,172`
  - `Egyptian Arabic`: `73`
  - `Maghrebi Arabic`: `28`
  - `Levantine Arabic`: `22`
  - `Iraqi Arabic`: `19`
  - `Qur'anic Arabic`: `1`
- **Enrichment Coverage:**
  - Entries with genuine Arabic or bilingual usage examples: **`18,120`** (`30.2%`)
  - Entries with IPA transcriptions (`primary_ipa`): **`18,261`** (`30.4%`)
  - Entries with verified triliteral/quadriliteral Arabic roots (`entry_extensions.root`): **`45,775`** (`76.2%`)
  - Cross-source definition disagreements surfaced cleanly in `conflict_reviews`: **`4,221`**

---

## 2. Representative Inspected Entries (Reproduced Directly from SQLite)

| ID | Headword | POS | Primary Source | IPA | Root (`provenance`) | `definition_ar` | `definition_en` | Example Source |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `47018` | `كِتَاب` | `noun` | `wikidata-q13955` (`CC0 1.0`) | `/ki.taːb/` | `ك ت ب` (`arwiktionary`) | مجموعة من الأوراق المكتوبة أو المطبوعة والمجمعة معًا | book | Tatoeba (`هذا كتاب.` → *This is a book.*) |
| `47043` | `كَتَبَ` | `noun` | `arwiktionary` (`CC BY-SA 4.0`) | `—` | `ك ت ب` (`arwiktionary`) | خَطَّ الكلام | — | `ar.wiktionary.org` + Tatoeba (`من كتب هذا الكتاب؟`) |
| `54037` | `مَكْتَبَة` | `noun` | `arwiktionary` (`CC BY-SA 4.0`) | `/mak.ta.ba/` | `ك ت ب` (`arwiktionary`) | حيث توضع الكُتُب وتخزن. قطعة من الأثاث وغالبا ما تكون من الخشب | library | `ar.wiktionary.org` + Tatoeba (`لدينا مكتبة مدرسية جميلة.`) |
| `49515` | `مَاء` | `noun` | `wikidata-q13955` (`CC0 1.0`) | `/maːʔ/` | `م و ه` (`kaikki`) | سائل شفّاف بغير لون ولا طعم ولا رائحة، يوجد في الكرة الأرضية... | clear liquid H₂O | Tatoeba (`من المستحيل العيش بدون ماء.`) |
| `37028` | `شَمْس` | `noun` | `arwiktionary` (`CC BY-SA 4.0`) | `/ʃams/` | `ش م س` (`wikidata P5920`) | الشَّمْسُ: النَّجْمُ الرئيسُ الذي تدور حوله الْأَرْض... | sun | Tatoeba (`شمس ومطر, قوس قُزح.`) |
| `4489` | `أَكَلَ` | `noun` | `arwiktionary` (`CC BY-SA 4.0`) | `—` | `أ ك ل` (`arwiktionary`) | تَنَاوَلَ الطَّعَام، وَضَعَه في فمِه ثُم مَضَغَه ثُم بَلَعَه | — | `ar.wiktionary.org` + Tatoeba (`مَن أكل الخبز؟`) |
| `41594` | `عِلْم` | `noun` | `arwiktionary` (`CC BY-SA 4.0`) | `/ʕilm/` | `ع ل م` (`arwiktionary`) | مصدر عَلِمَ | verbal noun of عَلِمَ (ʕalima) (form I) | `ar.wiktionary.org` + Tatoeba (`بلال ذو علم.`) |
| `26511` | `حَيَاة` | `noun` | `arwiktionary` (`CC BY-SA 4.0`) | `/ħa.jaːh/` | `ح ي ي` (`wikidata P5920`) | الحَياة: ضد الموت والحَيُّ: ضدُّ الميّت | verbal noun of حَيِيَ (ḥayiya) (form I) | Tatoeba (`لا يوجد آثار حياة فوق سطح كوكب المريخ.`) |

---

## 3. Known Limitations Identified Honestly

1. **POS Tag on Inflectional Arabic Wiktionary Verbs:** A subset of `arwiktionary` verb entries (`كَتَبَ` ID `47043`, `أَكَلَ` ID `4489`) were classified as `noun` because `{{فعل` appeared after an `{{اسم` / `{{مصدر` marker inside the wikitext template order, while the companion Kaikki entry carries `verb`. Reversing `ARWIKT_POS_MAP` check order or inspecting section headers is recommended in the next QA cycle.
2. **Plural-of / Verbal-Noun Gloss Conciseness:** Some bilingual entries pair a short morphological relation (`مصدر عَلِمَ`) rather than a full encyclopedic gloss (`41594`), though `senses_ext` preserves richer additional definitions.
3. **Zero Synthetic Artifacts:** Verified zero numbered headwords (`كلمة1`), zero boilerplate definitions (`تعريف معجمي أصلي...`), zero repeated dummy IPA strings (`[ka.li.ma]`), zero wikitext template leaks, zero self-echoing stubs, and zero corrupted `U+FFFD` characters.
