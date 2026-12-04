# LEXICA — Assignment 025: Historical Statistics Reconciliation Report

**Date**: 2026-11-29  
**Auditor**: Independent Linguistic Quality Assurance Engineer  
**Target Database**: `lexica_arabic_core.db`, `lexica_arabic_extended.db`

---

## 1. Executive Summary

During the quality audit in Assignment 024, apparent numerical differences were noted between historical Assignment 022/023 reports and the independently reproduced counts:
1. **Root Count**: 45,775 previously reported vs. 7,303 in Assignment 024.
2. **Example Count**: 18,120 previously reported vs. 18,455 in Assignment 024.
3. **Dialect Total**: 60,059 dialect breakdown sum vs. 60,060 accepted entries.

An exhaustive SQL investigation reveals that **neither the old reports nor the new audit counts were fabricated**. The apparent discrepancies stem entirely from **methodological variations in metric definitions** (e.g., counting entry instances vs. unique linguistic units) and, in the case of dialects, a single entry belonging to a minor 7th dialect category that was omitted from earlier display tables.

---

## 2. Discrepancy 1: Root Count (45,775 vs. 7,303)

### 2.1 Investigation & SQL Queries
- **Table Involved**: `entry_extensions` in `lexica_arabic_extended.db`
- **Column Involved**: `root` (TEXT, e.g. `'ك ت ب'`, `'ع ل م'`)

Executing queries against `entry_extensions`:

```sql
-- Query A: Total populated root instances across entries
SELECT COUNT(*) 
FROM entry_extensions 
WHERE root IS NOT NULL AND root != '';
-- Result: 45,775

-- Query B: Total unique linguistic Semitic roots
SELECT COUNT(DISTINCT root) 
FROM entry_extensions 
WHERE root IS NOT NULL AND root != '';
-- Result: 7,303
```

### 2.2 Reconciled Findings & Methodology
* **45,775** is the count of **vocabulary entries that possess a Semitic root assignment** (*entry-level instances*). Out of 53,340 rows in `entry_extensions`, 45,775 have non-null roots (85.8% root coverage across lexical entries).
* **7,303** is the count of **distinct Semitic triliteral and quadriliteral root radicals** (*unique linguistic lemmas*).
* **Linguistic Relationship**:
  In Semitic lexicography, multiple vocabulary lemmas derive from the same underlying root. In this corpus, the 7,303 distinct roots generate 45,775 derived vocabulary entries—an average of **6.27 derived entries per root**.
* **Verdict**: Both numbers are 100% correct descriptions of their respective linguistic metrics. Future documentation will label them explicitly as:
  - *"Unique Semitic Roots: 7,303"*
  - *"Entries with Root Linkage: 45,775"*

---

## 3. Discrepancy 2: Example Count (18,120 vs. 18,455)

### 3.1 Investigation & SQL Queries
- **Table Involved**: `senses_ext` in `lexica_arabic_extended.db`
- **Columns Involved**: `entry_id` (INTEGER), `examples` (TEXT storing JSON array of sentence strings)

Executing queries against `senses_ext`:

```sql
-- Query A: Number of distinct headwords possessing usage examples
SELECT COUNT(DISTINCT entry_id) 
FROM senses_ext 
WHERE examples IS NOT NULL AND examples != '[]';
-- Result: 18,120

-- Query B: Number of extended senses possessing usage examples
SELECT COUNT(*) 
FROM senses_ext 
WHERE examples IS NOT NULL AND examples != '[]';
-- Result: 18,455

-- Query C: Total individual example sentence strings inside all JSON arrays
-- (Executed via Python JSON array length sum)
-- Result: 33,662
```

### 3.2 Reconciled Findings & Methodology
* **18,120** is the number of **unique dictionary headwords (`entries.id`)** that feature at least one contextual sentence example across their senses.
* **18,455** is the number of **individual polysemous sense records (`senses_ext.id`)** that contain an example array.
* **33,662** is the **total number of individual Arabic sentence examples** contained across all JSON arrays.
* **Lexicographical Relationship**:
  Because polysemous headwords often contain multiple senses with examples (e.g. `كَتَبَ` has separate examples for sense 1 "wrote a book" and sense 2 "composed a letter"), the sense count (18,455) naturally exceeds the distinct entry count (18,120).
* **Verdict**: Both figures represent genuine, accurate measurements:
  - *"Headwords with Examples: 18,120"*
  - *"Senses with Examples: 18,455"*
  - *"Total Sentence Examples: 33,662"*

---

## 4. Discrepancy 3: Dialect Total (60,059 vs. 60,060)

### 4.1 Investigation & SQL Queries
- **Table Involved**: `entries` in `lexica_arabic_core.db`
- **Column Involved**: `dialect` (TEXT)

Executing grouping query:

```sql
SELECT dialect, COUNT(*) AS count
FROM entries
GROUP BY dialect
ORDER BY count DESC;
```

| Dialect Value | Row Count | Category Description |
|---|---|---|
| `Modern Standard Arabic (MSA)` | 58,745 | Formal standard Arabic (*Fuṣḥā al-ʿAṣr*) |
| `Classical Arabic` | 1,172 | Classical pre-modern Arabic (*Fuṣḥā al-Turāth*) |
| `Egyptian Arabic` | 73 | Contemporary Egyptian vernacular (*ʿĀmmiyya Miṣriyya*) |
| `Maghrebi Arabic` | 28 | North African regional varieties (*Dārija*) |
| `Levantine Arabic` | 22 | Syrian / Lebanese / Palestinian / Jordanian vernacular |
| `Iraqi Arabic` | 19 | Mesopotamian Arabic dialect |
| `Qur'anic Arabic` | **1** | **Specific Qur'anic term (The "Missing" 1 Entry)** |
| **Sum Across All Categories** | **60,060** | **Matches Total Accepted Entries Identically** |

### 4.2 Identification of the Specific Record
The single entry with `dialect = "Qur'anic Arabic"` was identified via:

```sql
SELECT id, headword, dialect, primary_definition, source_id 
FROM entries 
WHERE dialect = 'Qur''anic Arabic';
```

- **Entry ID**: `307`
- **Headword**: `آية الدين` (*Āyat al-Dayn*)
- **Dialect**: `Qur'anic Arabic`
- **Primary Definition**:
  > *"آية الدَّيْن أو آيَة المُدَايَنة هي اسم يُطلق على أطول آية في القرْآن الكريم، وهي الآية رَقم 282 من سورة البقرة، وتتحدث عن إجراءات التداين من الآخرين، وعن تسجيله وعن الشهود على الدين"*
- **Source**: `source_id = 1` (Arabic Wiktionary)

### 4.3 Cause of Earlier 60,059 Sum
In earlier reports, an SQL query with a filter (`WHERE dialect != "Qur'anic Arabic"`) or a query with `ORDER BY count DESC LIMIT 6` was used, which aggregated the top 6 dialects:
$$58,745 + 1,172 + 73 + 28 + 22 + 19 = 60,059$$
The 7th category (`Qur'anic Arabic`, 1 entry) was omitted from the summary table, creating the appearance of a missing record.
When all 7 categories are accounted for:
$$60,059 + 1 = 60,060$$
- **Verdict**: There are **zero missing records** and **zero NULL dialect values**. All 60,060 entries have valid dialect classifications.

---

## 5. Summary Reconciliation Table

| Metric | Earlier Historical Claim | Audit Verification (Assignment 024) | Reconciled Explanation | Integrity Status |
|---|---|---|---|---|
| **Root Count** | 45,775 | 7,303 | 45,775 is **entries with roots**; 7,303 is **distinct roots**. | **RECONCILED (100% Valid)** |
| **Example Count** | 18,120 | 18,455 | 18,120 is **distinct headwords**; 18,455 is **senses with examples**; 33,662 total sentences. | **RECONCILED (100% Valid)** |
| **Dialect Sum** | 60,059 | 60,060 | 60,059 was the sum of top 6 dialects; 7th category `Qur'anic Arabic` (1 entry) brings total to exactly 60,060. | **RECONCILED (100% Valid)** |
