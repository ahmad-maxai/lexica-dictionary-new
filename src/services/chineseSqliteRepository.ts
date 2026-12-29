import { CapacitorSQLite } from '@capacitor-community/sqlite';
import {
  CHINESE_PACK_MANIFEST,
  isChineseSqliteIntegrationEnabled,
} from '../config/chineseDictionaryConfig';
import {
  type ConflictSourceVersion,
  type ExampleSentence,
  type MorphologicalForm,
  type PronunciationVariant,
  type StandardSearchResponse,
  type StandardSearchResult,
  type WordEntry,
  type WordSense,
} from '../types/dictionary';
import { type SqlQueryExecutor } from './englishSqliteRepository';
import { hausaConflictReviewService, type HausaConflictReviewRecord } from './hausaConflictReviewService';
import { chinesePackService } from './chinesePackService';
import { TextNormalization } from './textNormalization';

const CHINESE_SQLITE_OPEN_TIMEOUT_MS = 8000;
const CHINESE_SQLITE_QUERY_TIMEOUT_MS = 10000;

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
    }
  });
}

function isStaleConnectionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('not opened') ||
    lower.includes('not open') ||
    lower.includes('not connected') ||
    lower.includes('no available connection') ||
    lower.includes('connection is not open') ||
    lower.includes('database is closed')
  );
}

class CapacitorChineseSqliteExecutor implements SqlQueryExecutor {
  private openedPath: string | null = null;
  private openInFlight: Promise<void> | null = null;
  private openingTargetPath: string | null = null;

  public isOpen(): boolean {
    return this.openedPath !== null;
  }

  public getDbPath(): string | null {
    return this.openedPath;
  }

  public async open(dbPath: string): Promise<void> {
    if (this.openedPath === dbPath) return;
    if (this.openInFlight && this.openingTargetPath === dbPath) {
      return this.openInFlight;
    }
    if (this.openInFlight) {
      await this.openInFlight.catch(() => undefined);
      if (this.openedPath === dbPath) return;
    }

    this.openingTargetPath = dbPath;
    const pending = (async () => {
      if (this.openedPath && this.openedPath !== dbPath) {
        await this.close();
      }
      try {
        await runWithTimeout(
          CapacitorSQLite.closeNCConnection({ databasePath: dbPath }),
          CHINESE_SQLITE_OPEN_TIMEOUT_MS,
          'Timed out closing stale Chinese SQLite connection.'
        );
      } catch {
        // Ignore stale connection close failure
      }
      await runWithTimeout(
        CapacitorSQLite.createNCConnection({ databasePath: dbPath, version: 1 }),
        CHINESE_SQLITE_OPEN_TIMEOUT_MS,
        'Timed out creating Chinese SQLite connection.'
      );
      try {
        await runWithTimeout(
          CapacitorSQLite.open({ database: dbPath, readonly: true }),
          CHINESE_SQLITE_OPEN_TIMEOUT_MS,
          'Timed out opening Chinese SQLite database.'
        );
        this.openedPath = dbPath;
      } catch (err) {
        this.openedPath = null;
        try {
          await CapacitorSQLite.closeNCConnection({ databasePath: dbPath });
        } catch {
          // Ignore cleanup failure
        }
        throw err;
      }
    })();

    this.openInFlight = pending;
    try {
      await pending;
    } finally {
      if (this.openInFlight === pending) {
        this.openInFlight = null;
        this.openingTargetPath = null;
      }
    }
  }

  public async close(): Promise<void> {
    if (this.openInFlight) {
      await this.openInFlight.catch(() => undefined);
    }
    if (!this.openedPath) return;
    const pathToClose = this.openedPath;
    this.openedPath = null;
    try {
      await runWithTimeout(
        CapacitorSQLite.closeNCConnection({ databasePath: pathToClose }),
        CHINESE_SQLITE_OPEN_TIMEOUT_MS,
        'Timed out closing Chinese SQLite connection.'
      );
    } catch {
      // Ignore close errors
    }
  }

  public async query<T = Record<string, unknown>>(statement: string, values: unknown[] = []): Promise<T[]> {
    if (!this.openedPath) {
      throw new Error('Chinese SQLite connection is not open.');
    }
    const dbPath = this.openedPath;
    const res = await runWithTimeout(
      CapacitorSQLite.query({ database: dbPath, statement, values, readonly: true }),
      CHINESE_SQLITE_QUERY_TIMEOUT_MS,
      'Chinese SQLite query timed out.'
    );
    return (res.values || []) as T[];
  }
}

interface SqlEntryRow {
  id: number;
  headword: string;
  headword_lower: string;
  headword_norm?: string | null;
  script_variant?: string | null;
  script_variant_norm?: string | null;
  entry_kind: 'character' | 'word' | 'expression';
  pinyin: string;
  pinyin_num: string;
  pinyin_norm: string;
  pinyin_compact: string;
  bopomofo?: string | null;
  measure_words?: string | null;
  pos_name: string;
  primary_ipa: string | null;
  dialect?: string | null;
  register_label?: string | null;
  definition_en: string;
  primary_definition: string;
  definition_type: WordEntry['definitionType'];
  verification_status?: WordEntry['sourceVerificationStatus'];
  has_conflict?: number;
  source_id: number;
  source_name?: string;
  source_license?: string;
  source_attribution?: string;
  source_url?: string;
}

interface SqlCharacterRow {
  char: string;
  radical: string;
  decomposition: string;
  etymology_type?: string | null;
  etymology_hint?: string | null;
  semantic_component?: string | null;
  phonetic_component?: string | null;
  pinyin?: string | null;
  definition_en?: string | null;
}

interface SqlWordFormRow {
  entry_id: number;
  form: string;
  form_norm: string | null;
  form_label?: string | null;
}

interface SqlExtSenseRow {
  id: number;
  entry_id: number;
  sense_number: number;
  part_of_speech?: string | null;
  definition_en: string;
  definition_type?: WordSense['definitionType'];
  source_id?: number | null;
  verification_status?: string | null;
  register_label?: string | null;
  domain_label?: string | null;
  region_label?: string | null;
  examples: string | null;
  synonyms: string | null;
  antonyms: string | null;
}

interface SqlExtExtensionRow {
  entry_id: number;
  all_ipas: string | null;
  etymology: string | null;
  measure_words_json?: string | null;
  variant_links?: string | null;
  related_words?: string | null;
  derived_words?: string | null;
  character_info_json?: string | null;
  conflict_notes?: string | null;
}

interface SqlConflictReviewRow {
  id: number;
  entry_id: number;
  headword: string;
  part_of_speech: string;
  conflicting_sources_json: string;
  disagreement_nature: string;
  review_decision: string;
  reviewer_status: string;
  review_notes: string | null;
}

export interface ChineseSearchOptions {
  strictDiacritics?: boolean;
  entryKind?: 'all' | 'word' | 'character' | 'expression';
  partOfSpeech?: string;
  letter?: string;
  limit?: number;
  offset?: number;
}

export interface ChineseInstalledStats {
  acceptedEntries: number;
  distinctHeadwords: number;
  distinctTraditional: number;
  totalSenses: number;
  wordFormsCount: number;
  charactersCount: number;
  characterEntriesCount: number;
  wordEntriesCount: number;
  expressionEntriesCount: number;
  measureWordEntriesCount: number;
  entriesWithExamples: number;
  entriesWithIpa: number;
  entriesWithEtymology: number;
  machineTranslatedCount: number;
  conflictCount: number;
  extendedAttached: boolean;
}

export interface ChineseBenchmarkReport {
  timestamp: string;
  simplifiedLookupMs: number;
  traditionalLookupMs: number;
  pinyinTonelessMs: number;
  englishReverseMs: number;
  totalEntriesVerified: number;
  activeDbPath: string;
}

function safeJsonParse<T>(json: string | null | undefined, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

function computePrefixUpperBound(prefix: string): string | null {
  if (!prefix) return null;
  const last = prefix.charCodeAt(prefix.length - 1);
  if (last >= 0xffff) return null;
  return prefix.slice(0, -1) + String.fromCharCode(last + 1);
}

function normalizePosFilter(pos?: string): string | null {
  if (!pos || pos === 'all') return null;
  const lower = pos.trim().toLowerCase();
  if (lower === 'adjective') return 'adj';
  if (lower === 'adverb') return 'adv';
  if (lower === 'proper noun') return 'name';
  return lower;
}

// Note: entries_fts uses detail=none, so column filters like "col: term" are unsupported in SQLite FTS5.
function buildFts5Query(raw: string): string | null {
  const cleaned = raw
    .replace(/["'*():^~]/g, ' ')
    .replace(/\b(AND|OR|NOT|NEAR)\b/gi, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"`).join(' AND ');
}

const ENTRY_SELECT = `
  SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
         e.script_variant, e.script_variant_norm, e.entry_kind,
         e.pinyin, e.pinyin_num, e.pinyin_norm, e.pinyin_compact,
         e.bopomofo, e.measure_words,
         p.name AS pos_name, e.primary_ipa, e.dialect, e.register_label,
         e.definition_en, e.primary_definition, e.definition_type,
         e.verification_status, e.has_conflict, e.source_id,
         s.name AS source_name, s.license AS source_license,
         s.attribution_text AS source_attribution, s.source_url AS source_url
  FROM entries e
  JOIN parts_of_speech p ON p.id = e.pos_id
  JOIN sources s ON s.id = e.source_id
`;

const CHINESE_PINYIN_INITIALS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L',
  'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'W', 'X', 'Y', 'Z',
];

const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

export class ChineseSqliteRepository {
  private executor: SqlQueryExecutor;
  private injectedExecutor: SqlQueryExecutor | null = null;
  private extendedDbAttached = false;
  private attachedExtPath: string | null = null;
  private injectedExtPath: string | null = null;
  private mutationHookRegistered = false;
  private ensureConnectionPromise: Promise<string> | null = null;

  constructor(executor?: SqlQueryExecutor) {
    this.executor = executor || new CapacitorChineseSqliteExecutor();
    if (executor) {
      this.injectedExecutor = executor;
    } else {
      this.registerSafeMutationHook();
    }
  }

  private registerSafeMutationHook(): void {
    if (this.mutationHookRegistered) return;
    this.mutationHookRegistered = true;
    chinesePackService.setBeforeMutateDbHook(async () => {
      await this.closeConnection();
    });
  }

  public _injectExecutor(executor: SqlQueryExecutor | null): void {
    this.injectedExecutor = executor;
    this.extendedDbAttached = false;
    this.attachedExtPath = null;
    this.ensureConnectionPromise = null;
  }

  public _injectExtendedDbPathForTest(extPath: string | null | undefined): void {
    this.injectedExtPath = extPath || null;
    this.extendedDbAttached = false;
    this.attachedExtPath = null;
  }

  private getExecutor(): SqlQueryExecutor {
    return this.injectedExecutor || this.executor;
  }

  public isPackActive(): boolean {
    if (!isChineseSqliteIntegrationEnabled()) return false;
    if (this.injectedExecutor?.isOpen() || this.executor.isOpen()) return true;
    const status = chinesePackService.getCachedStatus();
    return Boolean(status.installed && status.dbPath);
  }

  public isExtendedAttached(): boolean {
    return this.extendedDbAttached;
  }

  public async attachExtendedCompanion(extPath: string): Promise<boolean> {
    if (!extPath) return false;
    const exec = this.getExecutor();
    if (!exec.isOpen()) return false;
    if (this.extendedDbAttached && this.attachedExtPath === extPath) {
      return true;
    }
    if (this.extendedDbAttached) {
      try {
        await exec.query('DETACH DATABASE ext;');
      } catch {
        // ignore
      }
      this.extendedDbAttached = false;
      this.attachedExtPath = null;
    }
    try {
      await exec.query('ATTACH DATABASE ? AS ext;', [extPath]);
      this.extendedDbAttached = true;
      this.attachedExtPath = extPath;
      return true;
    } catch {
      this.extendedDbAttached = false;
      this.attachedExtPath = null;
      return false;
    }
  }

  private async ensureConnection(): Promise<string> {
    if (this.ensureConnectionPromise) {
      return this.ensureConnectionPromise;
    }

    const pending = (async (): Promise<string> => {
      const exec = this.getExecutor();
      if (exec.isOpen()) {
        if (this.injectedExtPath && !this.extendedDbAttached) {
          await this.attachExtendedCompanion(this.injectedExtPath);
        }
        return exec.getDbPath() || ':open:';
      }
      const status = await chinesePackService.ensureStatusLoaded();
      if (!status.installed || !status.dbPath) {
        throw new Error(
          status.error
            ? `Chinese SQLite pack is unavailable: ${status.error}`
            : 'Chinese SQLite pack is not installed.'
        );
      }
      if (!exec.isOpen() || exec.getDbPath() !== status.dbPath) {
        await exec.open(status.dbPath);
        this.extendedDbAttached = false;
        this.attachedExtPath = null;
      }
      const desiredExtPath =
        this.injectedExtPath || (status.extendedInstalled && status.extendedDbPath ? status.extendedDbPath : null);
      if (desiredExtPath && (!this.extendedDbAttached || this.attachedExtPath !== desiredExtPath)) {
        await this.attachExtendedCompanion(desiredExtPath);
      } else if (!desiredExtPath && this.extendedDbAttached) {
        try {
          await exec.query('DETACH DATABASE ext;');
        } catch {
          // ignore
        }
        this.extendedDbAttached = false;
        this.attachedExtPath = null;
      }
      return status.dbPath;
    })();

    this.ensureConnectionPromise = pending;
    try {
      return await pending;
    } finally {
      if (this.ensureConnectionPromise === pending) {
        this.ensureConnectionPromise = null;
      }
    }
  }

  private async runQueryWithRecovery<T = Record<string, unknown>>(
    statement: string,
    values: unknown[] = []
  ): Promise<T[]> {
    const exec = this.getExecutor();
    try {
      return await exec.query<T>(statement, values);
    } catch (err) {
      if (!isStaleConnectionError(err) || this.injectedExecutor) {
        throw err;
      }
      await this.closeConnection();
      await this.ensureConnection();
      return await this.getExecutor().query<T>(statement, values);
    }
  }

  public async close(): Promise<void> {
    await this.closeConnection();
  }

  public async closeConnection(): Promise<void> {
    if (this.ensureConnectionPromise) {
      await this.ensureConnectionPromise.catch(() => undefined);
    }
    const exec = this.getExecutor();
    if (this.extendedDbAttached && exec.isOpen()) {
      try {
        await exec.query('DETACH DATABASE ext;');
      } catch {
        // ignore
      }
    }
    this.extendedDbAttached = false;
    this.attachedExtPath = null;
    await exec.close();
  }

  public async getAvailableLetters(): Promise<string[]> {
    return CHINESE_PINYIN_INITIALS;
  }

  public async getCharacterInfo(ch: string): Promise<SqlCharacterRow | null> {
    if (!ch || ch.length !== 1) return null;
    await this.ensureConnection();
    const rows = await this.runQueryWithRecovery<SqlCharacterRow>(
      'SELECT char, radical, decomposition, etymology_type, etymology_hint, semantic_component, phonetic_component, pinyin, definition_en FROM characters WHERE char = ? LIMIT 1;',
      [ch]
    );
    return rows[0] || null;
  }

  /**
   * Forward Maximum Matching (FMM) word segmentation against the offline Chinese Core dictionary.
   */
  public async segmentSentence(sentence: string, maxWordLen = 6): Promise<string[]> {
    const clean = (sentence || '').normalize('NFC').trim();
    if (!clean) return [];
    await this.ensureConnection();

    const chars = Array.from(clean);
    const segments: string[] = [];
    let i = 0;
    while (i < chars.length) {
      if (!CJK_CHAR_RE.test(chars[i])) {
        let j = i + 1;
        while (j < chars.length && !CJK_CHAR_RE.test(chars[j])) j += 1;
        const nonCjk = chars.slice(i, j).join('').trim();
        if (nonCjk) segments.push(nonCjk);
        i = j;
        continue;
      }

      const maxLen = Math.min(maxWordLen, chars.length - i);
      const candidates: string[] = [];
      for (let len = maxLen; len >= 2; len -= 1) {
        const sub = chars.slice(i, i + len).join('');
        if (Array.from(sub).every((c) => CJK_CHAR_RE.test(c))) {
          candidates.push(sub);
        }
      }

      let matched: string | null = null;
      if (candidates.length > 0) {
        const placeholders = candidates.map(() => '?').join(',');
        const found = await this.runQueryWithRecovery<{ headword: string; script_variant: string | null }>(
          `SELECT headword, script_variant FROM entries WHERE headword IN (${placeholders}) OR script_variant IN (${placeholders});`,
          [...candidates, ...candidates]
        );
        const foundSet = new Set<string>();
        for (const r of found) {
          foundSet.add(r.headword);
          if (r.script_variant) foundSet.add(r.script_variant);
        }
        for (const cand of candidates) {
          if (foundSet.has(cand)) {
            matched = cand;
            break;
          }
        }
      }

      if (matched) {
        segments.push(matched);
        i += Array.from(matched).length;
      } else {
        segments.push(chars[i]);
        i += 1;
      }
    }
    return segments;
  }

  public async getInstalledStats(): Promise<ChineseInstalledStats> {
    await this.ensureConnection();
    const exec = this.getExecutor();
    const metaRows = await exec.query<{ key: string; value: string }>('SELECT key, value FROM metadata;');
    const metaMap = new Map<string, string>();
    for (const r of metaRows) {
      metaMap.set(r.key, r.value);
    }

    const acceptedEntries = Number(metaMap.get('accepted_entries') || 0);
    let totalSenses = Number(metaMap.get('total_senses') || acceptedEntries);
    if (this.extendedDbAttached) {
      try {
        const sRow = await exec.query<{ c: number }>('SELECT COUNT(*) AS c FROM ext.senses_ext;');
        if (sRow[0]?.c) totalSenses = Number(sRow[0].c);
      } catch {
        // Ignore
      }
    }

    return {
      acceptedEntries,
      distinctHeadwords: Number(metaMap.get('distinct_headwords') || 0),
      distinctTraditional: Number(metaMap.get('distinct_traditional') || 0),
      totalSenses,
      wordFormsCount: Number(metaMap.get('total_word_forms') || 0),
      charactersCount: Number(metaMap.get('characters_count') || 0),
      characterEntriesCount: Number(metaMap.get('character_entries_count') || 0),
      wordEntriesCount: Number(metaMap.get('word_entries_count') || 0),
      expressionEntriesCount: Number(metaMap.get('expression_entries_count') || 0),
      measureWordEntriesCount: Number(metaMap.get('measure_word_entries') || 0),
      entriesWithExamples: Number(metaMap.get('entries_with_examples') || 0),
      entriesWithIpa: Number(metaMap.get('entries_with_ipa') || 0),
      entriesWithEtymology: Number(metaMap.get('entries_with_etymology') || 0),
      machineTranslatedCount: Number(metaMap.get('machine_translated_count') || 0),
      conflictCount: Number(metaMap.get('conflict_count') || 0),
      extendedAttached: this.extendedDbAttached,
    };
  }

  public async getConflictReviewQueue(
    limit = 30,
    offset = 0
  ): Promise<{ totalCount: number; items: HausaConflictReviewRecord[] }> {
    await this.ensureConnection();
    const exec = this.getExecutor();
    if (!this.extendedDbAttached) {
      return { totalCount: 0, items: [] };
    }
    try {
      const countRow = (
        await exec.query<{ total: number }>('SELECT COUNT(*) AS total FROM ext.conflict_reviews;')
      )[0];
      const rows = await exec.query<SqlConflictReviewRow>(
        `SELECT cr.id, cr.entry_id, cr.headword, cr.part_of_speech,
                cr.conflicting_sources_json, cr.disagreement_nature,
                cr.review_decision, cr.reviewer_status, cr.review_notes
         FROM ext.conflict_reviews cr
         ORDER BY cr.id ASC
         LIMIT ? OFFSET ?;`,
        [limit, offset]
      );
      const items: HausaConflictReviewRecord[] = rows.map((r: SqlConflictReviewRow) => {
        const entryId = `zh-sqlite-${r.entry_id}`;
        const versions = safeJsonParse<ConflictSourceVersion[]>(r.conflicting_sources_json, []);
        const localOverride = hausaConflictReviewService.getReviewForEntry({
          id: entryId,
          headword: r.headword,
          partOfSpeech: r.part_of_speech,
          hasConflict: true,
          conflictDetails: { disagreementNature: r.disagreement_nature, versions },
        });
        return (
          localOverride || {
            entryId,
            headword: r.headword,
            partOfSpeech: r.part_of_speech,
            conflictingVersions: versions,
            disagreementNature: r.disagreement_nature,
            reviewDecision:
              (r.review_decision as HausaConflictReviewRecord['reviewDecision']) || 'pending',
            reviewerStatus:
              (r.reviewer_status as HausaConflictReviewRecord['reviewerStatus']) || 'conflict_flagged',
            reviewNotes: r.review_notes || '',
            updatedAt: '',
          }
        );
      });
      return { totalCount: Number(countRow?.total || items.length), items };
    } catch {
      return { totalCount: 0, items: [] };
    }
  }

  private async hydrateEntries(rows: SqlEntryRow[]): Promise<Map<number, WordEntry>> {
    const map = new Map<number, WordEntry>();
    if (rows.length === 0) return map;

    const exec = this.getExecutor();
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');

    const formsMap = new Map<number, MorphologicalForm[]>();
    const wfRows = await exec.query<SqlWordFormRow>(
      `SELECT entry_id, form, form_norm, form_label FROM word_forms WHERE entry_id IN (${placeholders}) LIMIT 1000;`,
      ids
    );
    for (const wf of wfRows) {
      const list = formsMap.get(wf.entry_id) || [];
      if (list.length < 20 && !list.some((x) => x.form === wf.form && x.label === wf.form_label)) {
        list.push({ form: wf.form, label: wf.form_label || 'form' });
      }
      formsMap.set(wf.entry_id, list);
    }

    // Core character decomposition metadata (works even without Extended!)
    const uniqueChars = new Set<string>();
    for (const r of rows) {
      for (const ch of Array.from(r.headword)) {
        if (CJK_CHAR_RE.test(ch)) uniqueChars.add(ch);
      }
    }
    const charInfoMap = new Map<string, SqlCharacterRow>();
    if (uniqueChars.size > 0) {
      const charList = Array.from(uniqueChars).slice(0, 120);
      const cp = charList.map(() => '?').join(',');
      try {
        const cRows = await exec.query<SqlCharacterRow>(
          `SELECT char, radical, decomposition, etymology_type, etymology_hint, semantic_component, phonetic_component, pinyin, definition_en FROM characters WHERE char IN (${cp});`,
          charList
        );
        for (const cr of cRows) {
          charInfoMap.set(cr.char, cr);
        }
      } catch {
        // Ignore if table unavailable
      }
    }

    const sensesMap = new Map<number, WordSense[]>();
    const extMap = new Map<number, SqlExtExtensionRow>();
    const conflictMap = new Map<number, SqlConflictReviewRow>();

    if (this.extendedDbAttached) {
      try {
        const sRows = await exec.query<SqlExtSenseRow>(
          `SELECT id, entry_id, sense_number, part_of_speech, definition_en,
                  definition_type, source_id, verification_status, register_label,
                  domain_label, region_label, examples, synonyms, antonyms
           FROM ext.senses_ext
           WHERE entry_id IN (${placeholders})
           ORDER BY sense_number ASC, id ASC;`,
          ids
        );
        for (const sr of sRows) {
          const list = sensesMap.get(sr.entry_id) || [];
          const exRaw = safeJsonParse<ExampleSentence[]>(sr.examples, []);
          const syns = safeJsonParse<string[]>(sr.synonyms, []);
          const ants = safeJsonParse<string[]>(sr.antonyms, []);
          const usageNotes = [sr.domain_label, sr.region_label].filter(Boolean).join(' · ') || null;
          list.push({
            id: `zh-sqlite-${sr.entry_id}#s${sr.sense_number}`,
            entryId: `zh-sqlite-${sr.entry_id}`,
            senseNumber: sr.sense_number,
            partOfSpeech: sr.part_of_speech || '',
            definition: sr.definition_en,
            definitionEn: sr.definition_en,
            definitionType: sr.definition_type || 'english_gloss',
            verificationStatus: sr.verification_status || undefined,
            register: sr.register_label || null,
            usageNote: usageNotes,
            examples: exRaw,
            synonyms: syns,
            antonyms: ants,
            relatedWords: [],
          });
          sensesMap.set(sr.entry_id, list);
        }

        const extRows = await exec.query<SqlExtExtensionRow>(
          `SELECT entry_id, all_ipas, etymology, measure_words_json, variant_links,
                  related_words, derived_words, character_info_json, conflict_notes
           FROM ext.entry_extensions
           WHERE entry_id IN (${placeholders});`,
          ids
        );
        for (const er of extRows) {
          extMap.set(er.entry_id, er);
        }

        const crRows = await exec.query<SqlConflictReviewRow>(
          `SELECT id, entry_id, headword, part_of_speech, conflicting_sources_json,
                  disagreement_nature, review_decision, reviewer_status, review_notes
           FROM ext.conflict_reviews
           WHERE entry_id IN (${placeholders});`,
          ids
        );
        for (const cr of crRows) {
          conflictMap.set(cr.entry_id, cr);
        }
      } catch {
        // Degrade safely to Core-only data if Extended read fails
      }
    }

    for (const r of rows) {
      const idStr = `zh-sqlite-${r.id}`;
      const extInfo = extMap.get(r.id);
      const extSenses = sensesMap.get(r.id);
      const crRow = conflictMap.get(r.id);

      const fallbackSense: WordSense = {
        id: `${idStr}#s1`,
        entryId: idStr,
        senseNumber: 1,
        partOfSpeech: r.pos_name,
        definition: r.primary_definition,
        definitionEn: r.primary_definition,
        definitionType: r.definition_type || 'english_gloss',
        sourceName: r.source_name,
        sourceLicense: r.source_license,
        sourceUrl: r.source_url,
        verificationStatus: r.verification_status,
        register: r.register_label || null,
        examples: [],
        synonyms: [],
        antonyms: [],
        relatedWords: [],
      };

      const senses =
        extSenses && extSenses.length > 0
          ? extSenses.map((s) => ({ ...s, partOfSpeech: s.partOfSpeech || r.pos_name }))
          : [fallbackSense];

      const examples = senses.flatMap((s) => s.examples || []).slice(0, 6);
      const synonyms = Array.from(new Set(senses.flatMap((s) => s.synonyms || []))).slice(0, 12);
      const antonyms = Array.from(new Set(senses.flatMap((s) => s.antonyms || []))).slice(0, 12);
      const allIpas = safeJsonParse<PronunciationVariant[]>(extInfo?.all_ipas, []);
      const relatedWords = safeJsonParse<string[]>(extInfo?.related_words, []);
      const derivedWords = safeJsonParse<string[]>(extInfo?.derived_words, []);
      const extMeasureWords = safeJsonParse<string[]>(extInfo?.measure_words_json, []);
      const coreMeasureWords = r.measure_words
        ? r.measure_words.split(',').map((m) => m.trim()).filter(Boolean)
        : [];
      const measureWords = extMeasureWords.length > 0 ? extMeasureWords : coreMeasureWords;

      const characterInfo: NonNullable<WordEntry['characterInfo']> = [];
      const seenC = new Set<string>();
      for (const ch of Array.from(r.headword)) {
        const ci = charInfoMap.get(ch);
        if (ci && !seenC.has(ch) && characterInfo.length < 6) {
          seenC.add(ch);
          characterInfo.push({
            char: ci.char,
            radical: ci.radical,
            decomposition: ci.decomposition,
            etymologyType: ci.etymology_type || undefined,
            etymologyHint: ci.etymology_hint || undefined,
            pinyin: ci.pinyin || undefined,
            definition: ci.definition_en || undefined,
          });
        }
      }

      let conflictDetails: WordEntry['conflictDetails'] = null;
      if (crRow) {
        conflictDetails = {
          disagreementNature: crRow.disagreement_nature,
          versions: safeJsonParse<ConflictSourceVersion[]>(crRow.conflicting_sources_json, []),
        };
      } else if (r.has_conflict && extInfo?.conflict_notes) {
        conflictDetails = { disagreementNature: extInfo.conflict_notes, versions: [] };
      }

      const tags: string[] = [];
      if (r.entry_kind === 'character') tags.push('Character');
      else if (r.entry_kind === 'expression') tags.push('Expression / Idiom');
      else tags.push('Word');
      if (measureWords.length > 0) tags.push(`CL: ${measureWords.slice(0, 2).join(', ')}`);

      const entry: WordEntry = {
        id: idStr,
        sourceLang: 'zh',
        headword: r.headword,
        headwordScriptVariant: r.script_variant
          ? { label: 'Traditional', text: r.script_variant }
          : null,
        ipa: r.primary_ipa || r.pinyin,
        allIpas: allIpas.length > 0 ? allIpas : undefined,
        pinyin: r.pinyin,
        pinyinNum: r.pinyin_num,
        bopomofo: r.bopomofo || null,
        entryKind: r.entry_kind,
        measureWords: measureWords.length > 0 ? measureWords : undefined,
        characterInfo: characterInfo.length > 0 ? characterInfo : undefined,
        isMonolingualSqlite: true,
        isCoreOnly: !this.extendedDbAttached,
        extendedInstalled: this.extendedDbAttached,
        extraSensesCount: Math.max(0, senses.length - 1),
        partOfSpeech: r.pos_name,
        dialect: r.dialect || 'Standard Mandarin',
        register: r.register_label || null,
        etymology: extInfo?.etymology || null,
        definition: r.definition_en,
        definitionEn: r.definition_en,
        definitionType: r.definition_type || 'english_gloss',
        senses,
        morphologicalForms: formsMap.get(r.id) || [],
        relatedWords: relatedWords.length > 0 ? relatedWords : undefined,
        derivedWords: derivedWords.length > 0 ? derivedWords : undefined,
        translations: {},
        examples,
        synonyms,
        antonyms,
        verifiedOffline: true,
        sourceVerificationStatus: r.verification_status,
        hasConflict: Boolean(r.has_conflict || crRow),
        conflictDetails,
        sourceAttribution: r.source_attribution || r.source_name || null,
        sourceUrl: r.source_url || null,
        license: r.source_license || null,
        datasetVersion: CHINESE_PACK_MANIFEST.packVersion,
        tags,
      };
      map.set(r.id, entry);
    }

    return map;
  }

  public async getEntryById(id: string): Promise<WordEntry | null> {
    const match = /^zh-sqlite-(\d+)$/.exec(id);
    if (!match) return null;
    const numericId = Number(match[1]);
    await this.ensureConnection();
    const rows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT} WHERE e.id = ? LIMIT 1;`,
      [numericId]
    );
    if (rows.length === 0) return null;
    const map = await this.hydrateEntries(rows);
    return map.get(numericId) || null;
  }

  public async getEntriesByIds(ids: string[]): Promise<WordEntry[]> {
    const numIds = ids
      .map((id) => /^zh-sqlite-(\d+)$/.exec(id)?.[1])
      .filter((v): v is string => Boolean(v))
      .map(Number);
    if (numIds.length === 0) return [];
    await this.ensureConnection();
    const placeholders = numIds.map(() => '?').join(',');
    const rows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT} WHERE e.id IN (${placeholders});`,
      numIds
    );
    const map = await this.hydrateEntries(rows);
    return numIds.map((nid) => map.get(nid)).filter((e): e is WordEntry => Boolean(e));
  }

  private async browseEntries(
    options: ChineseSearchOptions,
    limit: number,
    offset: number
  ): Promise<StandardSearchResponse> {
    const where: string[] = [];
    const params: unknown[] = [];

    const posFilter = normalizePosFilter(options.partOfSpeech);
    if (posFilter) {
      where.push('LOWER(p.name) = ?');
      params.push(posFilter);
    }
    if (options.entryKind && options.entryKind !== 'all') {
      where.push('e.entry_kind = ?');
      params.push(options.entryKind);
    }
    if (options.letter && options.letter !== 'all') {
      const l = options.letter.toLowerCase().slice(0, 1);
      const upper = computePrefixUpperBound(l);
      if (upper) {
        where.push('e.pinyin_norm >= ? AND e.pinyin_norm < ?');
        params.push(l, upper);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    let totalCount = 0;
    if (where.length === 0) {
      const metaRow = (
        await this.runQueryWithRecovery<{ value: string }>(
          "SELECT value FROM metadata WHERE key = 'accepted_entries' LIMIT 1;"
        )
      )[0];
      totalCount = Number(metaRow?.value || 0);
    }
    if (totalCount <= 0) {
      const countRow = (
        await this.runQueryWithRecovery<{ total: number }>(
          `SELECT COUNT(*) AS total FROM entries e JOIN parts_of_speech p ON p.id = e.pos_id ${whereSql};`,
          params
        )
      )[0];
      totalCount = Number(countRow?.total || 0);
    }

    const rows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT} ${whereSql} ORDER BY e.id ASC LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );
    const hydrated = await this.hydrateEntries(rows);
    const results: StandardSearchResult[] = rows
      .map((r) => {
        const entry = hydrated.get(r.id);
        if (!entry) return null;
        return {
          entry,
          senses: entry.senses || [],
          morphologicalForms: entry.morphologicalForms || [],
          matchedField: 'headword-exact' as const,
          matchedTerm: entry.headword,
          score: 100,
        };
      })
      .filter(Boolean) as StandardSearchResult[];

    return {
      status: results.length > 0 ? 'ok' : 'not_found',
      language: 'zh',
      query: '',
      results,
      totalCount,
      hasMore: offset + results.length < totalCount,
      offset,
      limit,
      engineSource: 'sqlite-zh',
    };
  }

  public async searchStandard(
    rawQuery: string,
    options: ChineseSearchOptions = {}
  ): Promise<StandardSearchResponse> {
    await this.ensureConnection();
    const limit = Math.max(1, Math.min(options.limit || 20, 100));
    const offset = Math.max(0, options.offset || 0);
    const strictDiacritics = Boolean(options.strictDiacritics);
    const rawTrimmed = (rawQuery || '').trim();

    if (!rawTrimmed) {
      return this.browseEntries(options, limit, offset);
    }

    const exec = this.getExecutor();
    const posFilter = normalizePosFilter(options.partOfSpeech);
    const kindFilter = options.entryKind && options.entryKind !== 'all' ? options.entryKind : null;
    const norm = TextNormalization.normalizeChinese(rawTrimmed);
    const normalizedNfc = rawTrimmed.normalize('NFC');

    const matchCandidates = new Map<
      number,
      {
        row: SqlEntryRow;
        matchedField: StandardSearchResult['matchedField'];
        matchedTerm: string;
        score: number;
      }
    >();

    const recordCandidate = (
      row: SqlEntryRow,
      matchedField: StandardSearchResult['matchedField'],
      matchedTerm: string,
      score: number
    ) => {
      if (posFilter && row.pos_name.toLowerCase() !== posFilter) return;
      if (kindFilter && row.entry_kind !== kindFilter) return;
      const existing = matchCandidates.get(row.id);
      if (!existing || score > existing.score) {
        matchCandidates.set(row.id, { row, matchedField, matchedTerm, score });
      }
    };

    if (norm.hasHanzi) {
      // 1. Exact Simplified headword lookup
      const simpRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.headword_lower = ? LIMIT 40;`,
        [norm.exactLower]
      );
      for (const r of simpRows) {
        recordCandidate(r, 'headword-exact', r.headword, 1000);
      }

      // 2. Exact Traditional variant lookup
      const tradRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.script_variant = ? LIMIT 40;`,
        [normalizedNfc]
      );
      for (const r of tradRows) {
        recordCandidate(r, 'script-variant', r.script_variant || r.headword, 990);
      }

      // 3. Character/Orthographic variants via word_forms
      const wfRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} JOIN word_forms wf ON wf.entry_id = e.id WHERE wf.form = ? LIMIT 40;`,
        [normalizedNfc]
      );
      for (const r of wfRows) {
        recordCandidate(r, 'script-variant', normalizedNfc, 950);
      }

      // 4. Prefix compounds starting with query Hanzi
      const upper = computePrefixUpperBound(norm.exactLower);
      if (upper && norm.exactLower.length <= 4) {
        const prefRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.headword_lower >= ? AND e.headword_lower < ? ORDER BY LENGTH(e.headword) ASC LIMIT 40;`,
          [norm.exactLower, upper]
        );
        for (const r of prefRows) {
          recordCandidate(r, 'headword-prefix', r.headword, 800 - Math.min(80, r.headword.length * 10));
        }
      }

      // 5. If searching a multi-character sentence with no exact match, run FMM word segmentation
      let wordSegments: string[] | undefined;
      if (matchCandidates.size === 0 || (Array.from(normalizedNfc).length >= 3 && !simpRows.length && !tradRows.length)) {
        const segs = await this.segmentSentence(normalizedNfc);
        if (segs.length >= 2) {
          wordSegments = segs;
          const segPlaceholders = segs.map(() => '?').join(',');
          const segRows = await this.runQueryWithRecovery<SqlEntryRow>(
            `${ENTRY_SELECT} WHERE e.headword IN (${segPlaceholders}) OR e.script_variant IN (${segPlaceholders}) LIMIT 60;`,
            [...segs, ...segs]
          );
          for (const r of segRows) {
            const idx = segs.findIndex((s) => s === r.headword || s === r.script_variant);
            recordCandidate(r, 'headword-normalized', r.headword, 740 - Math.max(0, idx) * 5);
          }
        }
      }

      const sorted = Array.from(matchCandidates.values()).sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const aIsUpper = /^[A-Z]/.test(a.row.pinyin || '');
        const bIsUpper = /^[A-Z]/.test(b.row.pinyin || '');
        if (aIsUpper !== bIsUpper) return aIsUpper ? 1 : -1;
        return a.row.id - b.row.id;
      });
      const totalCount = sorted.length;
      const pageItems = sorted.slice(offset, offset + limit);
      const hydrated = await this.hydrateEntries(pageItems.map((x) => x.row));
      const results: StandardSearchResult[] = pageItems
        .map((item, idx) => {
          const entry = hydrated.get(item.row.id);
          if (!entry) return null;
          if (idx === 0 && wordSegments) {
            entry.wordSegments = wordSegments;
          }
          return {
            entry,
            senses: entry.senses || [],
            morphologicalForms: entry.morphologicalForms || [],
            matchedField: item.matchedField,
            matchedTerm: item.matchedTerm,
            score: item.score,
          };
        })
        .filter(Boolean) as StandardSearchResult[];

      return {
        status: results.length > 0 ? 'ok' : 'not_found',
        language: 'zh',
        query: rawTrimmed,
        results,
        totalCount,
        hasMore: offset + results.length < totalCount,
        offset,
        limit,
        engineSource: 'sqlite-zh',
      };
    }

    // Latin query: Pinyin (with/without tones, spaced/compact, numeric) + English reverse lookup
    const pySeed = [norm.exactLower, norm.exactLower.replace(/\s+/g, '')].filter(Boolean);
    const pyFormsSet = new Set<string>();
    for (const f of pySeed) {
      pyFormsSet.add(f);
      if (f.includes('v')) {
        pyFormsSet.add(f.replace(/v/g, 'u:'));
        pyFormsSet.add(f.replace(/v/g, 'ü'));
        pyFormsSet.add(f.replace(/v/g, 'u'));
      }
      if (f.includes('ü')) {
        pyFormsSet.add(f.replace(/ü/g, 'u:'));
        pyFormsSet.add(f.replace(/ü/g, 'v'));
      }
      if (f.includes('u:')) {
        pyFormsSet.add(f.replace(/u:/g, 'ü'));
        pyFormsSet.add(f.replace(/u:/g, 'v'));
      }
    }
    const pyForms = Array.from(pyFormsSet);
    if (norm.hasTones) {
      // Exact tone-marked or numbered Pinyin lookup
      const ph = pyForms.map(() => '?').join(',');
      const toneRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT}
         JOIN word_forms wf ON wf.entry_id = e.id
         WHERE wf.form IN (${ph}) OR wf.form_norm IN (${ph})
         LIMIT 60;`,
        [...pyForms, ...pyForms]
      );
      for (const r of toneRows) {
        recordCandidate(r, 'pinyin', r.pinyin, 980);
      }
      // Also check direct pinyin column for tone-marked query
      const phDir = pyForms.map(() => '?').join(',');
      const dirRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE LOWER(e.pinyin) IN (${phDir}) OR LOWER(e.pinyin_num) IN (${phDir}) LIMIT 40;`,
        [...pyForms, ...pyForms]
      );
      for (const r of dirRows) {
        recordCandidate(r, 'pinyin', r.pinyin, 995);
      }
    }

    if (!strictDiacritics || !norm.hasTones) {
      // Toneless Pinyin lookup (exact spaced + compact + ü->u)
      const normKeys = Array.from(new Set([norm.toneless, norm.asciiU].filter(Boolean)));
      const compactKeys = Array.from(new Set([norm.compact, norm.asciiUCompact].filter(Boolean)));

      if (normKeys.length > 0) {
        const ph = normKeys.map(() => '?').join(',');
        const pyNormRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.pinyin_norm IN (${ph}) LIMIT 60;`,
          normKeys
        );
        for (const r of pyNormRows) {
          recordCandidate(r, 'pinyin', r.pinyin, 940);
        }
      }
      if (compactKeys.length > 0) {
        const ph = compactKeys.map(() => '?').join(',');
        const pyCompRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.pinyin_compact IN (${ph}) LIMIT 60;`,
          compactKeys
        );
        for (const r of pyCompRows) {
          recordCandidate(r, 'pinyin', r.pinyin, 930);
        }
      }

      // English reverse lookup via FTS5 (detail=none compatible)
      const ftsQuery = buildFts5Query(rawTrimmed);
      if (ftsQuery) {
        try {
          const ftsRows = await exec.query<SqlEntryRow & { bm25_score: number }>(
            `SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
                    e.script_variant, e.script_variant_norm, e.entry_kind,
                    e.pinyin, e.pinyin_num, e.pinyin_norm, e.pinyin_compact,
                    e.bopomofo, e.measure_words,
                    p.name AS pos_name, e.primary_ipa, e.dialect, e.register_label,
                    e.definition_en, e.primary_definition, e.definition_type,
                    e.verification_status, e.has_conflict, e.source_id,
                    s.name AS source_name, s.license AS source_license,
                    s.attribution_text AS source_attribution, s.source_url AS source_url,
                    bm25(entries_fts) AS bm25_score
             FROM entries_fts f
             JOIN entries e ON f.rowid = e.id
             JOIN parts_of_speech p ON p.id = e.pos_id
             JOIN sources s ON s.id = e.source_id
             WHERE entries_fts MATCH ?
             ORDER BY
               CASE WHEN LOWER(TRIM(e.primary_definition)) = ? THEN 0
                    WHEN LOWER(e.definition_en) LIKE ? THEN 1
                    WHEN LOWER(e.definition_en) LIKE ? THEN 2
                    ELSE 3 END ASC,
               LENGTH(e.definition_en) ASC,
               LENGTH(e.headword) ASC,
               bm25_score ASC
             LIMIT 60;`,
            [ftsQuery, norm.exactLower, `${norm.exactLower};%`, `${norm.exactLower} (%`]
          );
          ftsRows.forEach((r: SqlEntryRow & { bm25_score: number }, idx: number) => {
            const isExactDef = r.primary_definition.trim().toLowerCase() === norm.exactLower;
            recordCandidate(r, 'definition', rawTrimmed, isExactDef ? 900 : 750 - idx * 2);
          });
        } catch {
          // Ignore malformed FTS syntax issues
        }
      }
    }

    const sorted = Array.from(matchCandidates.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.row.id - b.row.id;
    });

    const totalCount = sorted.length;
    const pageItems = sorted.slice(offset, offset + limit);
    const hydrated = await this.hydrateEntries(pageItems.map((x) => x.row));
    const results: StandardSearchResult[] = pageItems
      .map((item) => {
        const entry = hydrated.get(item.row.id);
        if (!entry) return null;
        return {
          entry,
          senses: entry.senses || [],
          morphologicalForms: entry.morphologicalForms || [],
          matchedField: item.matchedField,
          matchedTerm: item.matchedTerm,
          score: item.score,
        };
      })
      .filter(Boolean) as StandardSearchResult[];

    return {
      status: results.length > 0 ? 'ok' : 'not_found',
      language: 'zh',
      query: rawTrimmed,
      results,
      totalCount,
      hasMore: offset + results.length < totalCount,
      offset,
      limit,
      engineSource: 'sqlite-zh',
    };
  }

  public async runBenchmark(): Promise<ChineseBenchmarkReport> {
    const dbPath = await this.ensureConnection();
    const stats = await this.getInstalledStats();

    const t0 = performance.now();
    await this.searchStandard('学习', { limit: 10 });
    const simplifiedLookupMs = Math.round((performance.now() - t0) * 100) / 100;

    const t1 = performance.now();
    await this.searchStandard('學習', { limit: 10 });
    const traditionalLookupMs = Math.round((performance.now() - t1) * 100) / 100;

    const t2 = performance.now();
    await this.searchStandard('xuexi', { limit: 10 });
    const pinyinTonelessMs = Math.round((performance.now() - t2) * 100) / 100;

    const t3 = performance.now();
    await this.searchStandard('water', { limit: 10 });
    const englishReverseMs = Math.round((performance.now() - t3) * 100) / 100;

    return {
      timestamp: new Date().toISOString(),
      simplifiedLookupMs,
      traditionalLookupMs,
      pinyinTonelessMs,
      englishReverseMs,
      totalEntriesVerified: stats.acceptedEntries,
      activeDbPath: dbPath,
    };
  }
}

export const chineseSqliteRepo = new ChineseSqliteRepository();
