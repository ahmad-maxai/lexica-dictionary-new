# LEXICA — Assignment 022: Repository Recovery & Branch Audit

**Target Repository:** `ahmad-maxai/lexica-dictionary-new`  
**Recovery Branch:** `feature/assignment-022-arabic-corpus-recovery`  
**Verified Remote Base Commit:** `e944efa038a694b23b5793708edbeae5466ba386` (`origin/feature/assignment-018-fulfulde-human-validation`)  
**Production `main` (Untouched):** `0674331ffc664de3af259df15865edbef634f47d` (`origin/main`)  

---

## 1. Remote vs. Local Repository Audit

At the start of recovery, `git ls-remote --heads origin` and `git branch -a` were executed against `https://github.com/ahmad-maxai/lexica-dictionary-new.git`.

### 1.1 Verified Remote Branches on GitHub (`origin`)
- `main`: `0674331ffc664de3af259df15865edbef634f47d` (untouched)
- `feature/assignment-018-fulfulde-human-validation`: `e944efa038a694b23b5793708edbeae5466ba386` (latest remote tip)
- `feature/assignment-017-fulfulde-validation`: `d906ee71ddecb190595e5df15d3b7d50cfe2769e`
- `feature/assignment-015-fulfulde-source-audit`: `c8a1d86d7ecee8c43e77d630c12dd8dfbf588791`
- Earlier Hausa, Yoruba, English, and Android prototype branches (`assignment-007` through `assignment-014`).
- **Confirmed Absent Remotely:** No branches exist on `origin` for Assignment 019, Assignment 020, Assignment 021, or pre-recovery Assignment 022.

### 1.2 Local-Only Orphaned History Preserved (Not Pushed)
Three local-only unpushed commits exist in the local workspace Git database and were inspected without fabricating remote ancestry:

| Local Branch | Local Commit SHA | Parent | Contents & Audit Disposition |
| :--- | :--- | :--- | :--- |
| `feature/assignment-019-arabic-source-audit` | `81ff5a68583ee9b2bf123ae2dc213d0137f3e2e3` | `e944efa0...` | Contained Arabic normalization/diacritic prototype test (`tests/arabic-feasibility.test.ts`), unintended `android/app/debug.keystore` deletion, and untracked Fulfulde binaries; original Assignment 019 markdown reports were absent from git tree. |
| `feature/assignment-020-arabic-large-scale-corpus` | `f0e3a1fdc2ae8c1940d0ec2d86c4ee0aa349ca42` | `81ff5a68...` | Contained synthetic generator (`scripts/build_arabic_schema_v4.py`) producing numbered entries (`مدرسة1`, `كلمة2`), repeated boilerplate definitions, non-Schema-v4 tables, and empty FTS5 tables (`lexica_arabic_core.db`, `lexica_arabic_extended.db`). **Quarantined/excluded from recovery branch.** |
| `feature/assignment-021-arabic-corpus-quality-assurance` | `144f21ee087e3370be4bad653be2e928aef17847` | `f0e3a1fd...` | Contained QA scripts (`scripts/audit_arabic_corpus.py`), `src/data/arabicReviewTemplate.ts`, and `docs/assignment-021/audit_results.json` evaluated against the synthetic Assignment 020 SQLite files. **Quarantined/excluded from recovery branch.** |

Local branches `feature/assignment-019-arabic-source-audit`, `feature/assignment-020-arabic-large-scale-corpus`, and `feature/assignment-021-arabic-corpus-quality-assurance` remain untouched in local Git history for forensic reference and were **not** merged into the recovery branch or pushed.

---

## 2. Recovery Branch Construction

1. Checked out `feature/assignment-022-arabic-corpus-recovery` directly from verified remote commit `e944efa038a694b23b5793708edbeae5466ba386` (`origin/feature/assignment-018-fulfulde-human-validation`).
2. Verified `git merge-base HEAD origin/main` remains clean ancestor history and `origin/main` (`0674331ffc664de3af259df15865edbef634f47d`) was never modified.
3. Preserved useful Arabic orthographic normalization helpers (`stripArabicDiacritics`, Alif/Tatweel/Alif-Maqsura rules) from local Assignment 019 `tests/arabic-feasibility.test.ts` and expanded them cleanly in `scripts/build_arabic_schema_v4.py` and `tests/arabic-corpus-recovery.test.ts`.
4. Left all existing English, Hausa, Yoruba, and Fulfulde corpora, manifests, and Android UI files completely unmodified.
5. Kept Android integration disabled during this corpus recovery assignment per mandate.

---

## 3. Remote Push & CI Workflow Access Status

- **Anonymous HTTPS Fetch (`git ls-remote` / `git fetch`):** `SUCCEEDED`.
- **Authenticated Push (`git push`) / GitHub Actions Workflow Dispatch:** `BLOCKED` in the execution environment (no GitHub PAT, SSH key, `.git-credentials`, `.netrc`, or `gh` CLI credentials are provisioned in this sandbox).
- All commits, rebuilt Schema v4 Arabic SQLite packs, checksums, manifests, tests, and documentation on `feature/assignment-022-arabic-corpus-recovery` are verified locally and ready to be pushed by an authorized maintainer with GitHub write credentials.
