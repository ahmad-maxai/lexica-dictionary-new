import { CapacitorSQLite } from '@capacitor-community/sqlite';
import {
  WordEntry,
  WordSense,
  MorphologicalForm,
  StandardSearchResult,
  StandardSearchResponse,
  ExampleSentence,
  PronunciationVariant,
  VerifiedAudioRef,
  ConflictSourceVersion,
} from '../types/dictionary';
import { FRENCH_PACK_MANIFEST, isFrenchSqliteIntegrationEnabled } from '../config/frenchDictionaryConfig';
import { frenchPackService } from './frenchPackService';
import { TextNormalization } from './textNormalization';
import { SqlQueryExecutor } from './englishSqliteRepository';
import { hausaConflictReviewService, type HausaConflictReviewRecord } from './hausaConflictReviewService';

const FRENCH_SQLITE_OPEN_TIMEOUT_MS = 8000;
const FRENCH_SQLITE_QUERY_TIMEOUT_MS = 10000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
    }
  });
}

function isStaleConnectionError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('not opened') ||
    msg.includes('not open') ||
    msg.includes('no available connection') ||
    msg.includes('connection is not open')
  );
}

class CapacitorFrenchSqliteExecutor implements SqlQueryExecutor {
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
        await withTimeout(
          CapacitorSQLite.closeNCConnection({ databasePath: dbPath }),
          FRENCH_SQLITE_OPEN_TIMEOUT_MS,
          'Timed out closing stale French SQLite connection.'
        );
      } catch {
        // Ignore stale connection close failure
      }
      await withTimeout(
        CapacitorSQLite.createNCConnection({
          databasePath: dbPath,
          version: 1,
        }),
        FRENCH_SQLITE_OPEN_TIMEOUT_MS,
        'Timed out creating French SQLite connection.'
      );
      try {
        await withTimeout(
          CapacitorSQLite.open({
            database: dbPath,
            readonly: true,
          }),
          FRENCH_SQLITE_OPEN_TIMEOUT_MS,
          'Timed out opening French SQLite database.'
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
      await withTimeout(
        CapacitorSQLite.closeNCConnection({ databasePath: pathToClose }),
        FRENCH_SQLITE_OPEN_TIMEOUT_MS,
        'Timed out closing French SQLite connection.'
      );
    } catch {
      // Ignore close errors
    }
  }

  public async query<T = Record<string, unknown>>(statement: string, values: unknown[] = []): Promise<T[]> {
    if (!this.openedPath) {
      throw new Error('French SQLite connection is not open.');
    }
    const dbPath = this.openedPath;
    const res = await withTimeout(
      CapacitorSQLite.query({
        database: dbPath,
        statement,
        values,
        readonly: true,
      }),
      FRENCH_SQLITE_QUERY_TIMEOUT_MS,
      'French SQLite query timed out.'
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
  verb_group?: string | null;
  primary_ipa: string | null;
  audio_file?: string | null;
  dialect?: string | null;
  register_label?: string | null;
  definition_fr?: string | null;
  definition_en?: string | null;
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
  definition_fr?: string | null;
  definition_en?: string | null;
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
  conjugation_json?: string | null;
  related_words?: string | null;
  derived_words?: string | null;
  verb_group?: string | null;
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

export type FrenchDefinitionFilter =
  | 'all'
  | 'french_monolingual'
  | 'bilingual_explanation'
  | 'english_gloss';

export interface FrenchSearchOptions {
  strictDiacritics?: boolean;
  definitionType?: FrenchDefinitionFilter;
  partOfSpeech?: string;
  letter?: string;
  limit?: number;
  offset?: number;
}

export interface FrenchBenchmarkReport {
  timestamp: string;
  exactAccentedMs: number;
  flexibleNormalizedMs: number;
  inflectionConjugationMs: number;
  englishReverseMs: number;
  totalEntriesVerified: number;
  activeDbPath: string;
}

export interface FrenchInstalledStats {
  acceptedEntries: number;
  distinctHeadwords: number;
  distinctNormalizedLemmas: number;
  totalSenses: number;
  wordFormsCount: number;
  frenchMonolingualCount: number;
  bilingualExplanationCount: number;
  englishGlossOnlyCount: number;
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

function buildFts5Query(raw: string, columnPrefix?: string): string | null {
  const cleaned = raw
    .replace(/["'*():^~]/g, ' ')
    .replace(/\b(AND|OR|NOT|NEAR)\b/gi, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const expr = tokens.map((t) => `"${t}"`).join(' AND ');
  return columnPrefix ? `${columnPrefix}: ${expr}` : expr;
}

function isPureAsciiQuery(raw: string): boolean {
  return /^[a-zA-Z0-9\s\-'".,?!]+$/.test(raw.trim());
}

const ENTRY_SELECT = `
  SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
         e.script_variant, e.script_variant_norm,
         p.name AS pos_name, e.gender_or_class, e.verb_group,
         e.primary_ipa, e.audio_file, e.dialect, e.register_label,
         e.definition_fr, e.definition_en, e.primary_definition,
         e.definition_type, e.verification_status, e.has_conflict,
         e.source_id,
         s.name AS source_name, s.license AS source_license,
         s.attribution_text AS source_attribution, s.source_url AS source_url
  FROM entries e
  JOIN parts_of_speech p ON p.id = e.pos_id
  JOIN sources s ON s.id = e.source_id
`;

export class FrenchSqliteRepository {
  private executor: SqlQueryExecutor;
  private injectedExecutor: SqlQueryExecutor | null = null;
  private extendedDbAttached = false;
  private attachedExtPath: string | null = null;
  private injectedExtPath: string | null = null;
  private mutationHookRegistered = false;
  private ensureConnectionPromise: Promise<string> | null = null;

  constructor(executor?: SqlQueryExecutor) {
    this.executor = executor || new CapacitorFrenchSqliteExecutor();
    if (executor) {
      this.injectedExecutor = executor;
    } else {
      this.registerSafeMutationHook();
    }
  }

  private registerSafeMutationHook(): void {
    if (this.mutationHookRegistered) return;
    this.mutationHookRegistered = true;
    frenchPackService.setBeforeMutateDbHook(async () => {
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
    if (!isFrenchSqliteIntegrationEnabled()) return false;
    if (this.injectedExecutor?.isOpen() || this.executor.isOpen()) return true;
    const status = frenchPackService.getCachedStatus();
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
      const status = await frenchPackService.ensureStatusLoaded();
      if (!status.installed || !status.dbPath) {
        throw new Error(
          status.error
            ? `French SQLite pack is unavailable: ${status.error}`
            : 'French SQLite pack is not installed.'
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

  public async getInstalledStats(): Promise<FrenchInstalledStats> {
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
    const frenchMonolingualCount = Number(metaMap.get('french_monolingual_count') || 0);
    const bilingualExplanationCount = Number(metaMap.get('bilingual_count') || 0);
    const englishGlossOnlyCount = Number(metaMap.get('english_gloss_count') || 0);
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
      frenchMonolingualCount,
      bilingualExplanationCount,
      englishGlossOnlyCount,
      machineTranslatedCount,
      conflictCount,
      extendedAttached: this.extendedDbAttached,
    };
  }

  public async getAvailableLetters(): Promise<string[]> {
    return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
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
      const items: HausaConflictReviewRecord[] = rows.map((r) => {
        const entryId = `fr-sqlite-${r.entry_id}`;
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

    // Word forms (Core inflections & conjugations)
    const formsMap = new Map<number, MorphologicalForm[]>();
    const wfRows = await exec.query<SqlWordFormRow>(
      `SELECT entry_id, form, form_norm, form_label FROM word_forms WHERE entry_id IN (${placeholders}) LIMIT 1000;`,
      ids
    );
    for (const wf of wfRows) {
      const list = formsMap.get(wf.entry_id) || [];
      if (list.length < 28 && !list.some((x) => x.form === wf.form)) {
        list.push({ form: wf.form, label: wf.form_label || 'inflection' });
      }
      formsMap.set(wf.entry_id, list);
    }

    // Extended data (if attached)
    const sensesMap = new Map<number, WordSense[]>();
    const extMap = new Map<number, SqlExtExtensionRow>();
    const conflictMap = new Map<number, SqlConflictReviewRow>();

    if (this.extendedDbAttached) {
      try {
        const sRows = await exec.query<SqlExtSenseRow>(
          `SELECT id, entry_id, sense_number, part_of_speech, definition_fr, definition_en,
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
            id: `fr-sqlite-${sr.entry_id}#s${sr.sense_number}`,
            entryId: `fr-sqlite-${sr.entry_id}`,
            senseNumber: sr.sense_number,
            partOfSpeech: sr.part_of_speech || '',
            definition: sr.definition_fr || sr.definition_en || '',
            definitionFr: sr.definition_fr || null,
            definitionEn: sr.definition_en || null,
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
                  conjugation_json, related_words, derived_words, verb_group, gender_or_class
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
      const idStr = `fr-sqlite-${r.id}`;
      const extInfo = extMap.get(r.id);
      const extSenses = sensesMap.get(r.id);
      const crRow = conflictMap.get(r.id);

      const fallbackSense: WordSense = {
        id: `${idStr}#s1`,
        entryId: idStr,
        senseNumber: 1,
        partOfSpeech: r.pos_name,
        definition: r.primary_definition,
        definitionFr: r.definition_fr || null,
        definitionEn: r.definition_en || null,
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
      const conjugations = safeJsonParse<MorphologicalForm[]>(extInfo?.conjugation_json, []);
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
        sourceLang: 'fr',
        headword: r.headword,
        headwordScriptVariant: r.script_variant
          ? { label: 'Orthographic variant', text: r.script_variant }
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
        verbGroup: r.verb_group || extInfo?.verb_group || null,
        dialect: r.dialect || 'Standard French',
        register: r.register_label || null,
        etymology: extInfo?.etymology || null,
        definition: r.primary_definition,
        definitionFr: r.definition_fr || null,
        definitionEn: r.definition_en || '',
        definitionType: r.definition_type,
        senses,
        morphologicalForms: formsMap.get(r.id) || [],
        conjugations: conjugations.length > 0 ? conjugations : undefined,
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
        datasetVersion: FRENCH_PACK_MANIFEST.packVersion,
        tags: [],
      };
      map.set(r.id, entry);
    }

    return map;
  }

  public async getEntryById(id: string): Promise<WordEntry | null> {
    const match = /^fr-sqlite-(\d+)$/.exec(id);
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
      .map((id) => /^fr-sqlite-(\d+)$/.exec(id)?.[1])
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
    options: FrenchSearchOptions,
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
      const { folded } = TextNormalization.normalizeFrench(options.letter);
      const normLetter = folded.slice(0, 1);
      const upper = computePrefixUpperBound(normLetter);
      if (upper) {
        where.push('COALESCE(e.headword_norm, e.headword_lower) >= ? AND COALESCE(e.headword_norm, e.headword_lower) < ?');
        params.push(normLetter, upper);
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
      language: 'fr',
      query: '',
      results,
      totalCount,
      hasMore: offset + results.length < totalCount,
      offset,
      limit,
      engineSource: 'sqlite-fr',
    };
  }

  public async searchStandard(
    rawQuery: string,
    options: FrenchSearchOptions = {}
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
    const normLetter =
      options.letter && options.letter !== 'all'
        ? TextNormalization.normalizeFrench(options.letter).folded.slice(0, 1)
        : null;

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
      if (normLetter) {
        const key = (row.headword_norm || row.headword_lower || '').toLowerCase();
        if (!key.startsWith(normLetter)) return;
      }
      const existing = matchCandidates.get(row.id);
      if (!existing || score > existing.score) {
        matchCandidates.set(row.id, { row, matchedField, matchedTerm, score });
      }
    };

    const { exactLower, folded, compact } = TextNormalization.normalizeFrench(rawTrimmed);
    const normalizedNfc = rawTrimmed.normalize('NFC');

    // 1. Indexed exact & case-insensitive French headword lookup (avoids full table SCAN on unindexed headword)
    const exactRows = await this.runQueryWithRecovery<SqlEntryRow>(
      `${ENTRY_SELECT} WHERE e.headword_lower = ? LIMIT 40;`,
      [exactLower]
    );
    for (const r of exactRows) {
      const score = r.headword === normalizedNfc ? 1000 : 980;
      recordCandidate(r, 'headword-exact', r.headword, score);
    }

    // 2. Accent-, ligature- (œ/æ), and apostrophe/hyphen-tolerant indexed lookups when flexible
    if (!strictDiacritics && folded) {
      const normHeadRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.headword_norm = ? LIMIT 60;`,
        [folded]
      );
      for (const r of normHeadRows) {
        recordCandidate(r, 'headword-normalized', r.headword, 930);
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

      const scriptExactRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.script_variant = ? LIMIT 40;`,
        [folded]
      );
      for (const r of scriptExactRows) {
        recordCandidate(r, 'headword-normalized', r.headword, 920);
      }

      const scriptNormRows = await this.runQueryWithRecovery<SqlEntryRow>(
        `${ENTRY_SELECT} WHERE e.script_variant IS NOT NULL AND e.script_variant_norm = ? LIMIT 40;`,
        [folded]
      );
      for (const r of scriptNormRows) {
        recordCandidate(r, 'headword-normalized', r.headword, 915);
      }
    }

    // 3. Inflected & conjugated word_forms lookup (strict matches exact form; flexible matches folded + compact keys like aujourdhui)
    const formTerms = strictDiacritics
      ? [exactLower]
      : Array.from(new Set([exactLower, folded, compact].filter(Boolean)));
    const wfWhere = strictDiacritics
      ? 'wf.form = ?'
      : `wf.form IN (${formTerms.map(() => '?').join(',')}) OR wf.form_norm IN (${formTerms.map(() => '?').join(',')})`;
    const wfParams = strictDiacritics ? [exactLower] : [...formTerms, ...formTerms];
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

    // 4. Prefix range search (indexed B-tree scans on headword_lower and headword_norm without OR full scan)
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

    // 5. FTS5 bilingual search: French definitions + English reverse gloss lookup (skip FTS only when strict accents & non-ASCII conflict)
    if (!strictDiacritics) {
      if (isPureAsciiQuery(rawTrimmed)) {
        const enFts = buildFts5Query(rawTrimmed, 'definition_en');
        if (enFts) {
          try {
            const ftsEnRows = await exec.query<SqlEntryRow & { bm25_score: number }>(
              `SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
                      e.script_variant, e.script_variant_norm,
                      p.name AS pos_name, e.gender_or_class, e.verb_group,
                      e.primary_ipa, e.audio_file, e.dialect, e.register_label,
                      e.definition_fr, e.definition_en, e.primary_definition,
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
                      WHEN LOWER(COALESCE(e.definition_en, '')) LIKE ? THEN 1
                      ELSE 2 END ASC,
                 LENGTH(COALESCE(e.definition_en, e.primary_definition)) ASC,
                 bm25_score ASC
               LIMIT 60;`,
              [enFts, exactLower, `${exactLower};%`]
            );
            ftsEnRows.forEach((r, idx) => {
              const isExactEn = (r.definition_en || '').trim().toLowerCase() === exactLower;
              recordCandidate(r, 'definition', rawTrimmed, isExactEn ? 850 : 720 - idx * 2);
            });
          } catch {
            // Ignore FTS syntax issues
          }
        }
      }

      const frFts = buildFts5Query(folded || rawTrimmed);
      if (frFts) {
        try {
          const ftsRows = await exec.query<SqlEntryRow>(
            `SELECT e.id, e.headword, e.headword_lower, e.headword_norm,
                    e.script_variant, e.script_variant_norm,
                    p.name AS pos_name, e.gender_or_class, e.verb_group,
                    e.primary_ipa, e.audio_file, e.dialect, e.register_label,
                    e.definition_fr, e.definition_en, e.primary_definition,
                    e.definition_type, e.verification_status, e.has_conflict,
                    e.source_id,
                    s.name AS source_name, s.license AS source_license,
                    s.attribution_text AS source_attribution, s.source_url AS source_url
             FROM entries_fts f
             JOIN entries e ON f.rowid = e.id
             JOIN parts_of_speech p ON p.id = e.pos_id
             JOIN sources s ON s.id = e.source_id
             WHERE entries_fts MATCH ?
             ORDER BY bm25(entries_fts) ASC
             LIMIT 60;`,
            [frFts]
          );
          ftsRows.forEach((r, idx) => {
            recordCandidate(r, 'definition', r.headword, 680 - idx * 2);
          });
        } catch {
          // Ignore FTS syntax issues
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
      language: 'fr',
      query: rawTrimmed,
      results,
      totalCount,
      hasMore: offset + results.length < totalCount,
      offset,
      limit,
      engineSource: 'sqlite-fr',
    };
  }

  public async runBenchmark(): Promise<FrenchBenchmarkReport> {
    const dbPath = await this.ensureConnection();
    const stats = await this.getInstalledStats();

    const t0 = performance.now();
    await this.searchStandard('café', { strictDiacritics: true, limit: 10 });
    const exactAccentedMs = Math.round((performance.now() - t0) * 100) / 100;

    const t1 = performance.now();
    await this.searchStandard('coeur', { strictDiacritics: false, limit: 10 });
    const flexibleNormalizedMs = Math.round((performance.now() - t1) * 100) / 100;

    const t2 = performance.now();
    await this.searchStandard('chevaux', { limit: 10 });
    const inflectionConjugationMs = Math.round((performance.now() - t2) * 100) / 100;

    const t3 = performance.now();
    await this.searchStandard('book', { limit: 10 });
    const englishReverseMs = Math.round((performance.now() - t3) * 100) / 100;

    return {
      timestamp: new Date().toISOString(),
      exactAccentedMs,
      flexibleNormalizedMs,
      inflectionConjugationMs,
      englishReverseMs,
      totalEntriesVerified: stats.acceptedEntries,
      activeDbPath: dbPath,
    };
  }
}

export const frenchSqliteRepo = new FrenchSqliteRepository();
