import {
  CapacitorSQLite,
} from '@capacitor-community/sqlite';
import {
  FULFULDE_PACK_MANIFEST,
  isFulfuldeSqliteIntegrationEnabled,
} from '../config/fulfuldeDictionaryConfig';
import {
  type ConflictSourceVersion,
  type ExampleSentence,
  type MorphologicalForm,
  type PronunciationVariant,
  type StandardSearchResponse,
  type StandardSearchResult,
  type VerifiedAudioRef,
  type WordEntry,
  type WordSense,
} from '../types/dictionary';
import { type SqlQueryExecutor } from './englishSqliteRepository';
import { hausaConflictReviewService, type HausaConflictReviewRecord } from './hausaConflictReviewService';
import { fulfuldePackService } from './fulfuldePackService';
import { TextNormalization } from './textNormalization';

const FULFULDE_SQLITE_OPEN_TIMEOUT_MS = 8000;
const FULFULDE_SQLITE_QUERY_TIMEOUT_MS = 10000;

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
    lower.includes('not connected') ||
    lower.includes('connection is not open') ||
    lower.includes('database is closed') ||
    lower.includes('does not exist') ||
    lower.includes('query timed out')
  );
}

class CapacitorFulfuldeSqliteExecutor implements SqlQueryExecutor {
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
          FULFULDE_SQLITE_OPEN_TIMEOUT_MS,
          'Timed out closing stale Fulfulde SQLite connection.'
        );
      } catch {
        // Ignore stale connection close failure
      }
      await runWithTimeout(
        CapacitorSQLite.createNCConnection({
          databasePath: dbPath,
          version: 1,
        }),
        FULFULDE_SQLITE_OPEN_TIMEOUT_MS,
        'Timed out creating Fulfulde SQLite connection.'
      );
      try {
        await runWithTimeout(
          CapacitorSQLite.open({
            database: dbPath,
            readonly: true,
          }),
          FULFULDE_SQLITE_OPEN_TIMEOUT_MS,
          'Timed out opening Fulfulde SQLite database.'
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
        FULFULDE_SQLITE_OPEN_TIMEOUT_MS,
        'Timed out closing Fulfulde SQLite connection.'
      );
    } catch {
      // Ignore close errors
    }
  }

  public async query<T = Record<string, unknown>>(statement: string, values: unknown[] = []): Promise<T[]> {
    if (!this.openedPath) {
      throw new Error('Fulfulde SQLite connection is not open.');
    }
    const dbPath = this.openedPath;
    const res = await runWithTimeout(
      CapacitorSQLite.query({
        database: dbPath,
        statement,
        values,
        readonly: true,
      }),
      FULFULDE_SQLITE_QUERY_TIMEOUT_MS,
      'Fulfulde SQLite query timed out.'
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
  pos_name: string;
  gender_or_class?: string | null;
  primary_ipa: string | null;
  audio_file?: string | null;
  dialect?: string | null;
  register_label?: string | null;
  definition_ff?: string | null;
  definition_en?: string | null;
  definition_fr?: string | null;
  primary_definition: string;
  definition_type?: WordEntry['definitionType'];
  verification_status?: WordEntry['sourceVerificationStatus'];
  has_conflict?: number;
  source_id: number;
  source_name?: string;
  source_license?: string;
  source_attribution?: string;
  source_url?: string;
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
  definition_ff?: string | null;
  definition_en?: string | null;
  definition_fr?: string | null;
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
  audio_refs?: string | null;
  conflict_notes?: string | null;
  related_words?: string | null;
  derived_words?: string | null;
  gender_or_class?: string | null;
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

export type FulfuldeDefinitionFilter =
  | 'all'
  | 'fulfulde_monolingual'
  | 'bilingual_explanation'
  | 'english_gloss'
  | 'french_gloss';

export interface FulfuldeSearchOptions {
  strictDiacritics?: boolean;
  definitionType?: FulfuldeDefinitionFilter;
  partOfSpeech?: string;
  letter?: string;
  limit?: number;
  offset?: number;
}

export interface FulfuldeBenchmarkReport {
  timestamp: string;
  exactHookedMs: number;
  flexibleFoldedMs: number;
  variantFormMs: number;
  englishReverseMs: number;
  totalEntriesVerified: number;
  activeDbPath: string;
}

export interface FulfuldeInstalledStats {
  acceptedEntries: number;
  distinctHeadwords: number;
  distinctNormalizedLemmas: number;
  totalSenses: number;
  wordFormsCount: number;
  fulfuldeMonolingualCount: number;
  bilingualExplanationCount: number;
  englishGlossOnlyCount: number;
  frenchGlossOnlyCount: number;
  machineTranslatedCount: number;
  conflictCount: number;
  extendedAttached: boolean;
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

function isPureAsciiQuery(raw: string): boolean {
  return /^[a-zA-Z0-9\s\-'".,?!]+$/.test(raw.trim());
}

const ENTRY_SELECT = `
  SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
         e.script_variant, e.script_variant_norm,
         p.name AS pos_name, e.gender_or_class,
         e.primary_ipa, e.audio_file, e.dialect, e.register_label,
         e.definition_ff, e.definition_en, e.definition_fr, e.primary_definition,
         e.definition_type, e.verification_status, e.has_conflict,
         e.source_id,
         s.name AS source_name, s.license AS source_license,
         s.attribution_text AS source_attribution, s.source_url AS source_url
  FROM entries e
  JOIN parts_of_speech p ON p.id = e.pos_id
  JOIN sources s ON s.id = e.source_id
`;

const FULFULDE_ALPHABET_LETTERS = [
  'A', 'B', 'Ɓ', 'C', 'D', 'Ɗ', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L',
  'M', 'N', 'Ŋ', 'Ɲ', 'Ñ', 'O', 'P', 'R', 'S', 'T', 'U', 'W', 'Y', 'Ƴ',
];

export class FulfuldeSqliteRepository {
  private executor: SqlQueryExecutor;
  private injectedExecutor: SqlQueryExecutor | null = null;
  private extendedDbAttached = false;
  private attachedExtPath: string | null = null;
  private injectedExtPath: string | null = null;
  private mutationHookRegistered = false;
  private ensureConnectionPromise: Promise<string> | null = null;

  constructor(executor?: SqlQueryExecutor) {
    this.executor = executor || new CapacitorFulfuldeSqliteExecutor();
    if (executor) {
      this.injectedExecutor = executor;
    } else {
      this.registerSafeMutationHook();
    }
  }

  private registerSafeMutationHook(): void {
    if (this.mutationHookRegistered) return;
    this.mutationHookRegistered = true;
    fulfuldePackService.setBeforeMutateDbHook(async () => {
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
    if (!isFulfuldeSqliteIntegrationEnabled()) return false;
    if (this.injectedExecutor?.isOpen() || this.executor.isOpen()) return true;
    const status = fulfuldePackService.getCachedStatus();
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
      const status = await fulfuldePackService.ensureStatusLoaded();
      if (!status.installed || !status.dbPath) {
        throw new Error(
          status.error
            ? `Fulfulde SQLite pack is unavailable: ${status.error}`
            : 'Fulfulde SQLite pack is not installed.'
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

  public async getInstalledStats(): Promise<FulfuldeInstalledStats> {
    await this.ensureConnection();
    const exec = this.getExecutor();

    const metaRows = await exec.query<{ key: string; value: string }>(
      'SELECT key, value FROM metadata;'
    );
    const metaMap = new Map<string, string>();
    for (const r of metaRows) {
      metaMap.set(r.key, r.value);
    }

    const acceptedEntries = Number(metaMap.get('accepted_entries') || 0);
    const distinctHeadwords = Number(metaMap.get('distinct_headwords') || 0);
    const distinctNormalizedLemmas = Number(metaMap.get('distinct_normalized_lemmas') || distinctHeadwords);
    const wordFormsCount = Number(metaMap.get('total_word_forms') || 0);
    const fulfuldeMonolingualCount = Number(metaMap.get('fulfulde_monolingual_count') || 0);
    const bilingualExplanationCount = Number(metaMap.get('bilingual_count') || 0);
    const englishGlossOnlyCount = Number(metaMap.get('english_gloss_count') || 0);
    const frenchGlossOnlyCount = Number(metaMap.get('french_gloss_count') || 0);
    const machineTranslatedCount = Number(metaMap.get('machine_translated_count') || 0);
    const conflictCount = Number(metaMap.get('conflict_count') || 0);

    let totalSenses = acceptedEntries;
    if (this.extendedDbAttached) {
      try {
        const sRow = await exec.query<{ c: number }>('SELECT COUNT(*) AS c FROM ext.senses_ext;');
        if (sRow[0]?.c) {
          totalSenses = Number(sRow[0].c);
        }
      } catch {
        // Ignore if extended read fails
      }
    }

    return {
      acceptedEntries,
      distinctHeadwords,
      distinctNormalizedLemmas,
      totalSenses,
      wordFormsCount,
      fulfuldeMonolingualCount,
      bilingualExplanationCount,
      englishGlossOnlyCount,
      frenchGlossOnlyCount,
      machineTranslatedCount,
      conflictCount,
      extendedAttached: this.extendedDbAttached,
    };
  }

  public async getAvailableLetters(): Promise<string[]> {
    return FULFULDE_ALPHABET_LETTERS;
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
        const entryId = `ff-sqlite-${r.entry_id}`;
        const versions = safeJsonParse<ConflictSourceVersion[]>(r.conflicting_sources_json, []);
        const localOverride = hausaConflictReviewService.getReviewForEntry({
          id: entryId,
          headword: r.headword,
          partOfSpeech: r.part_of_speech,
          hasConflict: true,
          conflictDetails: {
            disagreementNature: r.disagreement_nature,
            versions,
          },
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
      return {
        totalCount: Number(countRow?.total || items.length),
        items,
      };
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

    // Core morphological & orthographic variant forms
    const formsMap = new Map<number, MorphologicalForm[]>();
    const wfRows = await exec.query<SqlWordFormRow>(
      `SELECT entry_id, form, form_norm, form_label FROM word_forms WHERE entry_id IN (${placeholders}) LIMIT 1000;`,
      ids
    );
    for (const wf of wfRows) {
      const list = formsMap.get(wf.entry_id) || [];
      if (list.length < 28 && !list.some((x) => x.form === wf.form)) {
        list.push({ form: wf.form, label: wf.form_label || 'form' });
      }
      formsMap.set(wf.entry_id, list);
    }

    const sensesMap = new Map<number, WordSense[]>();
    const extMap = new Map<number, SqlExtExtensionRow>();
    const conflictMap = new Map<number, SqlConflictReviewRow>();

    if (this.extendedDbAttached) {
      try {
        const sRows = await exec.query<SqlExtSenseRow>(
          `SELECT id, entry_id, sense_number, part_of_speech, definition_ff, definition_en, definition_fr,
                  definition_type, source_id, verification_status, register_label, domain_label,
                  region_label, examples, synonyms, antonyms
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
            id: `ff-sqlite-${sr.entry_id}#s${sr.sense_number}`,
            entryId: `ff-sqlite-${sr.entry_id}`,
            senseNumber: sr.sense_number,
            partOfSpeech: sr.part_of_speech || '',
            definition: sr.definition_ff || sr.definition_en || sr.definition_fr || '',
            definitionFf: sr.definition_ff || null,
            definitionEn: sr.definition_en || null,
            definitionFr: sr.definition_fr || null,
            definitionType: sr.definition_type,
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
          `SELECT entry_id, all_ipas, etymology, audio_refs, conflict_notes,
                  related_words, derived_words, gender_or_class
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
      const idStr = `ff-sqlite-${r.id}`;
      const extInfo = extMap.get(r.id);
      const extSenses = sensesMap.get(r.id);
      const crRow = conflictMap.get(r.id);

      const fallbackSense: WordSense = {
        id: `${idStr}#s1`,
        entryId: idStr,
        senseNumber: 1,
        partOfSpeech: r.pos_name,
        definition: r.primary_definition,
        definitionFf: r.definition_ff || null,
        definitionEn: r.definition_en || null,
        definitionFr: r.definition_fr || null,
        definitionType: r.definition_type,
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
      const audioRefs = safeJsonParse<VerifiedAudioRef[]>(extInfo?.audio_refs, []);
      const relatedWords = safeJsonParse<string[]>(extInfo?.related_words, []);
      const derivedWords = safeJsonParse<string[]>(extInfo?.derived_words, []);

      let conflictDetails: WordEntry['conflictDetails'] = null;
      if (crRow) {
        conflictDetails = {
          disagreementNature: crRow.disagreement_nature,
          versions: safeJsonParse<ConflictSourceVersion[]>(crRow.conflicting_sources_json, []),
        };
      } else if (r.has_conflict && extInfo?.conflict_notes) {
        conflictDetails = {
          disagreementNature: extInfo.conflict_notes,
          versions: [],
        };
      }

      const entry: WordEntry = {
        id: idStr,
        sourceLang: 'ff',
        headword: r.headword,
        headwordScriptVariant: r.script_variant
          ? { label: 'Adlam script', text: r.script_variant }
          : null,
        ipa: r.primary_ipa || '',
        allIpas: allIpas.length > 0 ? allIpas : undefined,
        audioRefs: audioRefs.length > 0 ? audioRefs : undefined,
        isMonolingualSqlite: true,
        isCoreOnly: !this.extendedDbAttached,
        extendedInstalled: this.extendedDbAttached,
        extraSensesCount: Math.max(0, senses.length - 1),
        partOfSpeech: r.pos_name,
        genderOrClass: r.gender_or_class || extInfo?.gender_or_class || null,
        dialect: r.dialect || 'Pan-Fulfulde',
        register: r.register_label || null,
        etymology: extInfo?.etymology || null,
        definition: r.primary_definition,
        definitionFf: r.definition_ff || null,
        definitionEn: r.definition_en || '',
        definitionFr: r.definition_fr || null,
        definitionType: r.definition_type,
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
        datasetVersion: FULFULDE_PACK_MANIFEST.packVersion,
        tags: r.gender_or_class ? [`Class: ${r.gender_or_class}`] : [],
      };
      map.set(r.id, entry);
    }

    return map;
  }

  public async getEntryById(id: string): Promise<WordEntry | null> {
    const match = /^ff-sqlite-(\d+)$/.exec(id);
    if (!match) return null;
    const numericId = Number(match[1]);
    await this.ensureConnection();
    const exec = this.getExecutor();
    const rows = await exec.query<SqlEntryRow>(`${ENTRY_SELECT} WHERE e.id = ? LIMIT 1;`, [numericId]);
    if (rows.length === 0) return null;
    const map = await this.hydrateEntries(rows);
    return map.get(numericId) || null;
  }

  public async getEntriesByIds(ids: string[]): Promise<WordEntry[]> {
    const numIds = ids
      .map((id) => /^ff-sqlite-(\d+)$/.exec(id)?.[1])
      .filter((v): v is string => Boolean(v))
      .map(Number);
    if (numIds.length === 0) return [];
    await this.ensureConnection();
    const exec = this.getExecutor();
    const placeholders = numIds.map(() => '?').join(',');
    const rows = await exec.query<SqlEntryRow>(
      `${ENTRY_SELECT} WHERE e.id IN (${placeholders});`,
      numIds
    );
    const map = await this.hydrateEntries(rows);
    return numIds.map((nid) => map.get(nid)).filter((e): e is WordEntry => Boolean(e));
  }

  private async browseEntries(
    options: FulfuldeSearchOptions,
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
    if (options.definitionType && options.definitionType !== 'all') {
      where.push('e.definition_type = ?');
      params.push(options.definitionType);
    }
    if (options.letter && options.letter !== 'all') {
      const { exactLower, folded } = TextNormalization.normalizeFulfulde(options.letter);
      const isSpecialHook = /[ɓɗƴŋɲñʼ]/.test(exactLower);
      const prefixTarget = isSpecialHook ? exactLower.slice(0, 1) : folded.slice(0, 1);
      const col = isSpecialHook ? 'e.headword_lower' : 'COALESCE(e.headword_norm, e.headword_lower)';
      const upper = computePrefixUpperBound(prefixTarget);
      if (upper) {
        where.push(`${col} >= ? AND ${col} < ?`);
        params.push(prefixTarget, upper);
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
      language: 'ff',
      query: '',
      results,
      totalCount,
      hasMore: offset + results.length < totalCount,
      offset,
      limit,
      engineSource: 'sqlite-ff',
    };
  }

  public async searchStandard(
    rawQuery: string,
    options: FulfuldeSearchOptions = {}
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
    const defTypeFilter =
      options.definitionType && options.definitionType !== 'all' ? options.definitionType : null;
    const rawLetter = options.letter && options.letter !== 'all' ? options.letter : null;
    const letterNorm = rawLetter ? TextNormalization.normalizeFulfulde(rawLetter) : null;
    const letterIsSpecial = letterNorm ? /[ɓɗƴŋɲñʼ]/.test(letterNorm.exactLower) : false;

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
      if (defTypeFilter && row.definition_type !== defTypeFilter) return;
      if (letterNorm) {
        if (letterIsSpecial) {
          if (!row.headword_lower.startsWith(letterNorm.exactLower.slice(0, 1))) return;
        } else {
          const key = (row.headword_norm || row.headword_lower || '').toLowerCase();
          if (!key.startsWith(letterNorm.folded.slice(0, 1))) return;
        }
      }
      const existing = matchCandidates.get(row.id);
      if (!existing || score > existing.score) {
        matchCandidates.set(row.id, { row, matchedField, matchedTerm, score });
      }
    };

    const { exactLower, folded, compact } = TextNormalization.normalizeFulfulde(rawTrimmed);
    const normalizedNfc = rawTrimmed.normalize('NFC');

    // 1. Indexed exact & case-insensitive Fulfulde headword lookup
    const exactRows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT} WHERE e.headword_lower = ? LIMIT 40;`,
      [exactLower]
    );
    for (const r of exactRows) {
      const score = r.headword === normalizedNfc ? 1000 : 980;
      recordCandidate(r, 'headword-exact', r.headword, score);
    }

    // Also match Adlam script_variant in strict or flexible modes
    const adlamExactRows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT} WHERE e.script_variant = ? LIMIT 40;`,
      [normalizedNfc]
    );
    for (const r of adlamExactRows) {
      recordCandidate(r, 'headword-exact', r.script_variant || r.headword, 975);
    }

    // 2. Hooked-letter & ASCII-folded / compact lookups when flexible
    if (!strictDiacritics && folded) {
      const normHeadRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.headword_norm = ? LIMIT 60;`,
        [folded]
      );
      for (const r of normHeadRows) {
        recordCandidate(r, 'headword-normalized', r.headword, 930);
      }

      if (compact && compact !== folded) {
        const compactNormRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.headword_norm = ? LIMIT 60;`,
          [compact]
        );
        for (const r of compactNormRows) {
          recordCandidate(r, 'headword-normalized', r.headword, 922);
        }
      }

      if (folded !== exactLower) {
        const foldedLowerRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.headword_lower = ? LIMIT 60;`,
          [folded]
        );
        for (const r of foldedLowerRows) {
          recordCandidate(r, 'headword-normalized', r.headword, 925);
        }
      }

      const scriptNormRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.script_variant_norm = ? LIMIT 40;`,
        [folded]
      );
      for (const r of scriptNormRows) {
        recordCandidate(r, 'headword-normalized', r.script_variant || r.headword, 915);
      }
    }

    // 3. Inflected plurals, verb grades & historical variant forms (including e.g. 'Naggge' -> 'Nagge')
    const titleVariant = exactLower ? exactLower.charAt(0).toUpperCase() + exactLower.slice(1) : '';
    const formTerms = strictDiacritics
      ? Array.from(new Set([normalizedNfc, exactLower, titleVariant].filter(Boolean)))
      : Array.from(new Set([normalizedNfc, exactLower, titleVariant, folded, compact].filter(Boolean)));
    const wfWhere = strictDiacritics
      ? `wf.form IN (${formTerms.map(() => '?').join(',')})`
      : `wf.form IN (${formTerms.map(() => '?').join(',')}) OR wf.form_norm IN (${formTerms.map(() => '?').join(',')}) OR LOWER(wf.form) = ?`;
    const wfParams = strictDiacritics ? formTerms : [...formTerms, ...formTerms, exactLower];
    const wfRows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT}
       JOIN word_forms wf ON wf.entry_id = e.id
       WHERE ${wfWhere}
       LIMIT 60;`,
      wfParams
    );
    for (const r of wfRows) {
      recordCandidate(r, 'morphology', r.headword, 870);
    }

    // 4. Indexed B-tree prefix scans
    if (strictDiacritics) {
      const upperExact = computePrefixUpperBound(exactLower);
      if (exactLower.length >= 2 && upperExact) {
        const prefRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.headword_lower >= ? AND e.headword_lower < ? LIMIT 50;`,
          [exactLower, upperExact]
        );
        for (const r of prefRows) {
          recordCandidate(r, 'headword-prefix', r.headword, 780);
        }
      }
    } else {
      const upperFold = computePrefixUpperBound(folded);
      if (folded.length >= 2 && upperFold) {
        const prefNormRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.headword_norm >= ? AND e.headword_norm < ? LIMIT 50;`,
          [folded, upperFold]
        );
        for (const r of prefNormRows) {
          recordCandidate(r, 'headword-prefix', r.headword, 770);
        }
        const prefLowerRows = await this.runQueryWithRecovery<SqlEntryRow>(
          `${ENTRY_SELECT} WHERE e.headword_lower >= ? AND e.headword_lower < ? LIMIT 50;`,
          [folded, upperFold]
        );
        for (const r of prefLowerRows) {
          recordCandidate(r, 'headword-prefix', r.headword, 768);
        }
      }
    }

    // 5. FTS5 search across Fulfulde headwords + English/French/Fulfulde definitions
    if (!strictDiacritics) {
      const ftsQuery = buildFts5Query(rawTrimmed);
      if (ftsQuery) {
        try {
          const ftsRows = await exec.query<SqlEntryRow & { bm25_score: number }>(
            `SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
                    e.script_variant, e.script_variant_norm,
                    p.name AS pos_name, e.gender_or_class,
                    e.primary_ipa, e.audio_file, e.dialect, e.register_label,
                    e.definition_ff, e.definition_en, e.definition_fr, e.primary_definition,
                    e.definition_type, e.verification_status, e.has_conflict,
                    e.source_id,
                    s.name AS source_name, s.license AS source_license,
                    s.attribution_text AS source_attribution, s.source_url AS source_url,
                    bm25(entries_fts) AS bm25_score
             FROM entries_fts f
             JOIN entries e ON f.rowid = e.id
             JOIN parts_of_speech p ON p.id = e.pos_id
             JOIN sources s ON s.id = e.source_id
             WHERE entries_fts MATCH ?
             ORDER BY
               CASE WHEN LOWER(TRIM(COALESCE(e.definition_en, ''))) = ? THEN 0
                    WHEN LOWER(TRIM(COALESCE(e.definition_fr, ''))) = ? THEN 0
                    WHEN LOWER(COALESCE(e.definition_en, '')) LIKE ? THEN 1
                    WHEN LOWER(COALESCE(e.definition_fr, '')) LIKE ? THEN 1
                    ELSE 2 END ASC,
               LENGTH(COALESCE(e.definition_en, e.definition_fr, e.primary_definition)) ASC,
               bm25_score ASC
             LIMIT 60;`,
            [ftsQuery, exactLower, exactLower, `${exactLower};%`, `${exactLower},%`]
          );
          ftsRows.forEach((r: SqlEntryRow & { bm25_score: number }, idx: number) => {
            const isExactDef =
              (r.definition_en || '').trim().toLowerCase() === exactLower ||
              (r.definition_fr || '').trim().toLowerCase() === exactLower;
            const matchedTerm = isPureAsciiQuery(rawTrimmed) ? rawTrimmed : r.headword;
            recordCandidate(r, 'definition', matchedTerm, isExactDef ? 850 : 720 - idx * 2);
          });
        } catch {
          // Ignore malformed FTS syntax issues
        }
      }

      if (folded && folded !== exactLower) {
        const foldedFts = buildFts5Query(folded);
        if (foldedFts) {
          try {
            const ftsFoldRows = await exec.query<SqlEntryRow>(
              `${ENTRY_SELECT}
               JOIN entries_fts f ON f.rowid = e.id
               WHERE entries_fts MATCH ?
               ORDER BY bm25(entries_fts) ASC
               LIMIT 40;`,
              [foldedFts]
            );
            ftsFoldRows.forEach((r: SqlEntryRow, idx: number) => {
              recordCandidate(r, 'definition', r.headword, 670 - idx * 2);
            });
          } catch {
            // Ignore malformed FTS syntax issues
          }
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
      language: 'ff',
      query: rawTrimmed,
      results,
      totalCount,
      hasMore: offset + results.length < totalCount,
      offset,
      limit,
      engineSource: 'sqlite-ff',
    };
  }

  public async runBenchmark(): Promise<FulfuldeBenchmarkReport> {
    const dbPath = await this.ensureConnection();
    const stats = await this.getInstalledStats();

    const t0 = performance.now();
    await this.searchStandard('muñal', { strictDiacritics: true, limit: 10 });
    const exactHookedMs = Math.round((performance.now() - t0) * 100) / 100;

    const t1 = performance.now();
    await this.searchStandard('hakkillo', { strictDiacritics: false, limit: 10 });
    const flexibleFoldedMs = Math.round((performance.now() - t1) * 100) / 100;

    const t2 = performance.now();
    await this.searchStandard('naggge', { limit: 10 });
    const variantFormMs = Math.round((performance.now() - t2) * 100) / 100;

    const t3 = performance.now();
    await this.searchStandard('water', { limit: 10 });
    const englishReverseMs = Math.round((performance.now() - t3) * 100) / 100;

    return {
      timestamp: new Date().toISOString(),
      exactHookedMs,
      flexibleFoldedMs,
      variantFormMs,
      englishReverseMs,
      totalEntriesVerified: stats.acceptedEntries,
      activeDbPath: dbPath,
    };
  }
}

export const fulfuldeSqliteRepo = new FulfuldeSqliteRepository();
