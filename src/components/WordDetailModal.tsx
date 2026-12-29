import React, { useState } from 'react';
import { DictionaryMode, WordEntry, LanguageCode, TranslationRelationship } from '../types/dictionary';
import { LANGUAGES } from '../data/languages';
import { dictionaryDb } from '../services/dictionaryDatabase';
import { audioService } from '../services/audioService';
import {
  hausaConflictReviewService,
  type ConflictReviewDecision,
  type ConflictReviewerStatus,
} from '../services/hausaConflictReviewService';
import {
  getUiCopy,
  formatText,
  getLangName,
  getLocalizedPos,
  getLocalizedEquivalence,
} from '../i18n';
import {
  X,
  Volume2,
  Bookmark,
  Check,
  BookOpen,
  ArrowRight,
  Globe2,
  Sparkles,
  Copy,
  Layers,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from 'lucide-react';

interface WordDetailModalProps {
  word: WordEntry | null;
  interfaceLang: LanguageCode;
  dictionaryMode?: DictionaryMode;
  targetLang: LanguageCode;
  isSaved: boolean;
  onToggleSave: (wordId: string) => void;
  onClose: () => void;
  onSelectWordById?: (wordId: string) => void;
  onSetLanguages?: (source: LanguageCode, target: LanguageCode) => void;
  onSearchRelated?: (term: string, lang: LanguageCode) => void;
}

export const WordDetailModal: React.FC<WordDetailModalProps> = ({
  word,
  interfaceLang,
  targetLang,
  isSaved,
  onToggleSave,
  onClose,
  onSetLanguages,
  onSearchRelated,
}) => {
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isConflictPanelOpen, setIsConflictPanelOpen] = useState(false);

  const initialConflictReview = word ? hausaConflictReviewService.getReviewForEntry(word) : null;
  const [reviewDecision, setReviewDecision] = useState<ConflictReviewDecision>(
    initialConflictReview?.reviewDecision || 'pending'
  );
  const [reviewerStatus, setReviewerStatus] = useState<ConflictReviewerStatus>(
    initialConflictReview?.reviewerStatus || 'conflict_flagged'
  );
  const [reviewNotes, setReviewNotes] = useState(initialConflictReview?.reviewNotes || '');
  const [reviewSavedMsg, setReviewSavedMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (!word) return;
    const rev = hausaConflictReviewService.getReviewForEntry(word);
    setReviewDecision(rev?.reviewDecision || 'pending');
    setReviewerStatus(rev?.reviewerStatus || 'conflict_flagged');
    setReviewNotes(rev?.reviewNotes || '');
    setReviewSavedMsg(null);
    setIsConflictPanelOpen(false);
  }, [word?.id]);

  if (!word) return null;

  const copy = getUiCopy(interfaceLang);
  const sourceMeta = LANGUAGES[word.sourceLang];
  const sourceName = getLangName(sourceMeta.code, interfaceLang);
  const senses = word.senses && word.senses.length > 0 ? word.senses : dictionaryDb.getEntrySenses(word.id);
  const morphologicalForms =
    word.morphologicalForms && word.morphologicalForms.length > 0
      ? word.morphologicalForms
      : dictionaryDb.getEntryMorphology(word.id);
  const translationLinks = dictionaryDb.getEntryTranslationLinks(word.id);

  // Group translation links by target language
  const linksByTargetLang = translationLinks.reduce<Record<string, TranslationRelationship[]>>(
    (acc, rel) => {
      if (!acc[rel.targetLang]) acc[rel.targetLang] = [];
      acc[rel.targetLang].push(rel);
      return acc;
    },
    {}
  );

  const handlePlayAudio = async () => {
    setIsPlayingAudio(true);
    const verifiedAudioUrl = word.audioRefs?.[0]?.mp3Url || word.audioRefs?.[0]?.oggUrl || null;
    if (verifiedAudioUrl && typeof Audio !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        await new Promise<void>((resolve, reject) => {
          const audio = new Audio(verifiedAudioUrl);
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error('Audio playback failed'));
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(reject);
          }
        });
        setIsPlayingAudio(false);
        return;
      } catch {
        // Fallback cleanly to local WebAudio / SpeechSynthesis
      }
    }
    await audioService.speak(word.headword, word.sourceLang, word.tonePattern);
    setIsPlayingAudio(false);
  };

  const handleSaveConflictDecision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!word) return;
    hausaConflictReviewService.saveReviewDecision({
      entryId: word.id,
      headword: word.headword,
      partOfSpeech: word.partOfSpeech,
      conflictingVersions: word.conflictDetails?.versions || [],
      disagreementNature:
        word.conflictDetails?.disagreementNature ||
        'Cross-source Hausa explanations preserved separately pending review.',
      reviewDecision,
      reviewerStatus,
      reviewNotes,
    });
    setReviewSavedMsg('Review decision saved.');
  };

  const handleCopyCitation = () => {
    const primaryDef = senses[0]?.definition || word.definition;
    const citation = `${word.headword} (${sourceName}) ${word.ipa} — ${primaryDef}`;
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(citation);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const senseById = new Map(senses.map((s) => [s.id, s]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] bg-[#FAF8F5] dark:bg-[#122019] rounded-t-[32px] sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-slate-200/80 dark:border-slate-800 transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between shrink-0 bg-[#F4EFE6] dark:bg-[#162720]">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-[#204031] text-white">
              {sourceMeta.code.toUpperCase()}
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              {sourceName}
            </span>
            {word.dialect && (
              <>
                <span className="text-slate-400">·</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                  {word.dialect}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={handleCopyCitation}
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={copy.wordDetail.copyCitation}
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </button>

            <button
              onClick={() => onToggleSave(word.id)}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                isSaved
                  ? 'text-[#C47248] bg-[#FAF2ED] dark:bg-[#301F17]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
              title={isSaved ? copy.common.savedToCollection : copy.common.saveWord}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={copy.common.close}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div className="px-6 py-6 overflow-y-auto space-y-6 flex-1 text-slate-800 dark:text-slate-200">
          {/* Main Headword & Structured Monolingual Senses */}
          <div className="bg-white dark:bg-[#172B22] p-5 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <div className="flex items-center gap-3">
                  <h1
                    className={`text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 ${
                      sourceMeta.direction === 'rtl' ? 'font-arabic text-right' : 'font-serif-editorial'
                    }`}
                    dir={sourceMeta.direction}
                  >
                    {word.headword}
                  </h1>

                  <button
                    onClick={handlePlayAudio}
                    disabled={isPlayingAudio}
                    className="p-2.5 rounded-full bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88] hover:bg-[#E0EBE4] transition-all active:scale-95 cursor-pointer shadow-xs"
                    title={copy.common.pronounce}
                  >
                    <Volume2 className={`w-4 h-4 ${isPlayingAudio ? 'animate-pulse text-[#C47248]' : ''}`} />
                  </button>
                </div>

                {word.headwordScriptVariant && (
                  <div className="text-xs text-[#C47248] dark:text-[#E28D70] font-medium mt-1">
                    <span className="opacity-80">{word.headwordScriptVariant.label}:</span>{' '}
                    <span className="font-semibold">{word.headwordScriptVariant.text}</span>
                  </div>
                )}
              </div>

              {word.tonePattern && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {copy.wordDetail.tonePrefix} {word.tonePattern}
                </span>
              )}
            </div>

            {/* Pronunciation & Grammatical Metadata */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              {word.ipa && (
                <span dir="ltr" className="font-mono bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded text-slate-700 dark:text-slate-300">
                  {word.ipa}
                </span>
              )}
              {word.audioPhoneticText && (
                <>
                  <span>·</span>
                  <span dir="ltr" className="font-mono text-[#C47248] dark:text-[#E28D70]">
                    {word.audioPhoneticText}
                  </span>
                </>
              )}
              <span>·</span>
              <span className="italic font-medium text-slate-800 dark:text-slate-200">
                {getLocalizedPos(word.partOfSpeech, interfaceLang)}
              </span>
              {word.genderOrClass && (
                <>
                  <span>·</span>
                  <span>{word.genderOrClass}</span>
                </>
              )}
              {word.verbGroup && (
                <>
                  <span>·</span>
                  <span className="font-medium text-[#204031] dark:text-[#7E9E88]">{word.verbGroup}</span>
                </>
              )}
              {word.register && (
                <>
                  <span>·</span>
                  <span className="text-[#345E4C] dark:text-[#7E9E88]">{word.register}</span>
                </>
              )}
              {word.sourceLang === 'ar' && word.isMonolingualSqlite && word.definitionType && (
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                    word.definitionType === 'english_gloss'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/40'
                      : 'bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]'
                  }`}
                >
                  {word.definitionType === 'arabic_monolingual_definition'
                    ? 'تعريف عربي'
                    : word.definitionType === 'bilingual_explanation'
                      ? 'ثنائي اللغة'
                      : 'English Gloss'}
                </span>
              )}
              {word.sourceLang === 'fr' && word.isMonolingualSqlite && word.definitionType && (
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                    word.definitionType === 'english_gloss'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/40'
                      : 'bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]'
                  }`}
                >
                  {word.definitionType === 'french_monolingual'
                    ? 'Définition FR'
                    : word.definitionType === 'bilingual_explanation'
                      ? 'Bilingue FR/EN'
                      : 'English Gloss'}
                </span>
              )}
              {word.sourceLang === 'ff' && word.isMonolingualSqlite && word.definitionType && (
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                    word.definitionType === 'english_gloss' || word.definitionType === 'french_gloss'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/40'
                      : 'bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88]'
                  }`}
                >
                  {word.definitionType === 'fulfulde_monolingual'
                    ? 'Fulfulde Def'
                    : word.definitionType === 'bilingual_explanation'
                      ? 'Bilingual FF/EN'
                      : word.definitionType === 'french_gloss'
                        ? 'French Gloss (FR)'
                        : 'English Gloss'}
                </span>
              )}
              {word.sourceLang === 'zh' && word.entryKind && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88] capitalize">
                  {word.entryKind}
                </span>
              )}
            </div>

            {/* Chinese Pronunciation, Measure Words & Radical Decomposition */}
            {word.sourceLang === 'zh' && (word.pinyin || word.bopomofo || (word.measureWords && word.measureWords.length > 0)) && (
              <div className="mt-3 p-3 rounded-xl bg-[#F5F2EC] dark:bg-[#13221B] border border-slate-200/70 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {word.pinyin && (
                    <span>
                      <span className="text-slate-500 dark:text-slate-400">Pinyin: </span>
                      <span className="font-semibold text-[#204031] dark:text-[#7E9E88]">{word.pinyin}</span>
                    </span>
                  )}
                  {word.pinyinNum && (
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      [{word.pinyinNum}]
                    </span>
                  )}
                  {word.bopomofo && (
                    <span>
                      <span className="text-slate-500 dark:text-slate-400">Zhuyin: </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">{word.bopomofo}</span>
                    </span>
                  )}
                </div>
                {word.measureWords && word.measureWords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-semibold text-[#C47248] dark:text-[#E28D70]">CL:</span>
                    {word.measureWords.map((mw, idx) => (
                      <button
                        key={`${mw}-${idx}`}
                        type="button"
                        onClick={() => onSearchRelated && onSearchRelated(mw.split('[')[0].trim(), 'zh')}
                        className="text-[11px] px-2 py-0.5 rounded bg-white dark:bg-[#172B22] border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-[#204031] cursor-pointer"
                      >
                        {mw}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {word.sourceLang === 'zh' && word.characterInfo && word.characterInfo.length > 0 && (
              <div className="mt-3 p-3 rounded-xl bg-[#EEF4F0]/70 dark:bg-[#172B22] border border-[#204031]/15 dark:border-[#7E9E88]/25 text-xs space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#204031] dark:text-[#7E9E88]">
                  Character Structure (Make Me a Hanzi)
                </div>
                <div className="space-y-1.5">
                  {word.characterInfo.map((ch, idx) => (
                    <div
                      key={`${ch.char}-${idx}`}
                      className="rounded-lg bg-white/80 dark:bg-[#13221B] border border-slate-200/60 dark:border-slate-800 px-2.5 py-2 space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-300">
                        <span className="text-base font-bold text-[#14201A] dark:text-slate-100">
                          {ch.char}
                        </span>
                        {ch.pinyin && (
                          <span className="text-[11px] font-medium text-[#204031] dark:text-[#7E9E88]">
                            {ch.pinyin}
                          </span>
                        )}
                        {ch.radical && (
                          <span>
                            Radical: <strong className="text-slate-900 dark:text-slate-100">{ch.radical}</strong>
                          </span>
                        )}
                        {ch.decomposition && (
                          <span>
                            IDS: <strong className="font-mono text-slate-900 dark:text-slate-100">{ch.decomposition}</strong>
                          </span>
                        )}
                        {ch.etymologyType && (
                          <span className="capitalize">
                            Origin: <strong className="text-slate-900 dark:text-slate-100">{ch.etymologyType}</strong>
                          </span>
                        )}
                      </div>
                      {ch.etymologyHint && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {ch.etymologyHint}
                        </p>
                      )}
                      {ch.definition && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ch.definition}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {word.sourceLang === 'zh' && word.wordSegments && word.wordSegments.length > 1 && (
              <div className="mt-3 p-3 rounded-xl bg-white dark:bg-[#162720] border border-slate-200/70 dark:border-slate-800 text-xs space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Word Segmentation
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {word.wordSegments.map((seg, idx) => (
                    <button
                      key={`${seg}-${idx}`}
                      type="button"
                      onClick={() => onSearchRelated && onSearchRelated(seg, 'zh')}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-[#EEF4F0] dark:hover:bg-[#1F372C] text-slate-900 dark:text-slate-100 cursor-pointer"
                    >
                      <span className="font-bold">{seg}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Dialect Pronunciation Variants (from Wiktionary IPA metadata) */}
            {word.allIpas && word.allIpas.length > 1 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5" dir="ltr">
                {word.allIpas.slice(0, 6).map((variant, idx) => (
                  <span
                    key={`${variant.ipa}-${idx}`}
                    className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#F5F2EC] dark:bg-[#13221B] text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-800"
                  >
                    {variant.tags && variant.tags.length > 0
                      ? `${variant.tags.map((t) => t.replace(/-/g, ' ')).join(', ')}: `
                      : ''}
                    {variant.ipa}
                  </span>
                ))}
              </div>
            )}

            {/* Verified Wikimedia Audio Attribution (if present) */}
            {word.audioRefs && word.audioRefs.length > 0 && (
              <div className="mt-2 text-[11px] text-[#345E4C] dark:text-[#7E9E88] flex flex-wrap items-center gap-2">
                <span>
                  Verified audio: {word.audioRefs[0].file} ({word.audioRefs[0].license || 'Wikimedia Commons'})
                </span>
              </div>
            )}

            {/* Honest Gloss-Only & Review Notice for Hausa, Yoruba, Arabic, French & Fulfulde */}
            {(word.sourceLang === 'ha' ||
              word.sourceLang === 'yo' ||
              word.sourceLang === 'ar' ||
              word.sourceLang === 'fr' ||
              word.sourceLang === 'ff') &&
              word.isMonolingualSqlite &&
              (word.definitionType === 'english_gloss' ||
                (word.sourceLang === 'ff' && word.definitionType === 'french_gloss')) && (
                <div className="mt-3 p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/40 text-[11px] text-amber-900 dark:text-amber-200">
                  {word.sourceLang === 'fr'
                    ? 'English gloss only — a French monolingual explanation is not yet available for this entry in verified open-licensed sources.'
                    : word.sourceLang === 'ff'
                      ? word.definitionType === 'french_gloss'
                        ? 'French gloss only (fr.wiktionary Peul) — a Fulfulde monolingual or English explanation is not yet available for this entry (AWAITING_EXTERNAL_REVIEW).'
                        : 'English gloss only — a Fulfulde monolingual explanation is not yet available for this entry in verified open-licensed sources (AWAITING_EXTERNAL_REVIEW).'
                      : 'English gloss only — an Arabic/vernacular monolingual explanation is not yet available for this entry in verified open-licensed sources.'}
                </div>
              )}

            {/* Numbered Word Senses & Usage Notes */}
            <div className="mt-4 space-y-3">
              {senses.length > 0 ? (
                senses.map((sense) => {
                  const hasSplitHaEn =
                    word.sourceLang === 'ha' &&
                    word.isMonolingualSqlite &&
                    Boolean(sense.definitionHa);
                  const hasSplitYoEn =
                    word.sourceLang === 'yo' &&
                    word.isMonolingualSqlite &&
                    Boolean(sense.definitionYo);
                  const hasSplitArEn =
                    word.sourceLang === 'ar' &&
                    word.isMonolingualSqlite &&
                    Boolean(sense.definitionAr);
                  const hasSplitFrEn =
                    word.sourceLang === 'fr' &&
                    word.isMonolingualSqlite &&
                    Boolean(sense.definitionFr);
                  const hasSplitFfEn =
                    word.sourceLang === 'ff' &&
                    word.isMonolingualSqlite &&
                    Boolean(sense.definitionFf);
                  return (
                    <div
                      key={sense.id}
                      className={
                        senses.length > 1
                          ? 'ps-3 border-s-2 border-[#204031]/25 dark:border-[#7E9E88]/30 space-y-1'
                          : 'space-y-1'
                      }
                    >
                      <div
                        dir={hasSplitArEn ? 'rtl' : word.sourceLang === 'ar' && word.definitionType === 'english_gloss' ? 'ltr' : undefined}
                        className={`text-sm sm:text-base leading-relaxed text-slate-800 dark:text-slate-200 ${hasSplitArEn ? 'font-arabic text-right' : ''}`}
                      >
                        {senses.length > 1 && (
                          <span className="font-bold text-[#204031] dark:text-[#7E9E88] me-1.5">
                            {sense.senseNumber}.
                          </span>
                        )}
                        {senses.length > 1 && sense.partOfSpeech && sense.partOfSpeech !== word.partOfSpeech && (
                          <span className="italic text-xs text-slate-500 me-1.5">
                            ({getLocalizedPos(sense.partOfSpeech, interfaceLang)})
                          </span>
                        )}
                        <span>
                          {hasSplitHaEn
                            ? sense.definitionHa
                            : hasSplitYoEn
                              ? sense.definitionYo
                              : hasSplitArEn
                                ? sense.definitionAr
                                : hasSplitFrEn
                                  ? sense.definitionFr
                                  : hasSplitFfEn
                                    ? sense.definitionFf
                                    : sense.definition}
                        </span>
                      </div>

                      {(hasSplitHaEn || hasSplitYoEn || hasSplitArEn || hasSplitFrEn || hasSplitFfEn) && sense.definitionEn && (
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-300 me-1">English:</span>
                          {sense.definitionEn}
                        </p>
                      )}
                      {word.sourceLang === 'ff' && sense.definitionFr && sense.definitionFr !== sense.definition && (
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-300 me-1">French:</span>
                          {sense.definitionFr}
                        </p>
                      )}

                      {sense.sourceName && senses.length > 1 && (
                        <p className="text-[10px] text-slate-400 dark:text-slate-500">
                          Source: {sense.sourceName} ({sense.sourceLicense || 'CC BY-SA 4.0'})
                        </p>
                      )}

                      {sense.register && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                          {sense.register}
                        </p>
                      )}

                      {sense.usageNote && (
                        <p className="text-xs text-[#C47248] dark:text-[#E28D70] leading-relaxed">
                          {copy.wordDetail.usagePrefix} {sense.usageNote}
                        </p>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-sm sm:text-base leading-relaxed text-slate-800 dark:text-slate-200">
                  {word.definition || copy.wordDetail.noDefinitionDataset}
                </div>
              )}
            </div>

            {word.isCoreOnly && !word.extendedInstalled && (
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                {word.extraSensesCount && word.extraSensesCount > 0
                  ? `Showing primary Core definition (${word.extraSensesCount} additional ${word.extraSensesCount === 1 ? 'sense' : 'senses'}, examples & etymology belong to the optional Extended pack).`
                  : 'Showing Core offline entry. Optional Extended enrichment (examples, etymology & extra pronunciations) is not installed.'}
              </div>
            )}
          </div>

          {/* Morphological & Inflected Forms */}
          {morphologicalForms.length > 0 && (
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#345E4C] dark:text-[#7E9E88]" />
                <span>{copy.wordDetail.morphologicalForms}</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {morphologicalForms.map((morph, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 flex items-baseline justify-between gap-2"
                  >
                    <div>
                      <span
                        className={`text-sm font-semibold text-slate-900 dark:text-slate-100 ${
                          sourceMeta.direction === 'rtl' ? 'font-arabic' : ''
                        }`}
                        dir={sourceMeta.direction}
                      >
                        {morph.form}
                      </span>
                      {morph.note && (
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {morph.note}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-[#345E4C] dark:text-[#7E9E88] capitalize shrink-0">
                      {morph.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Conjugation Table Forms (Extended Companion) */}
          {word.conjugations && word.conjugations.length > 0 && (
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#345E4C] dark:text-[#7E9E88]" />
                <span>Conjugations &amp; Paradigm Forms</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {word.conjugations.slice(0, 18).map((conj, idx) => (
                  <div
                    key={`${conj.form}-${idx}`}
                    className="p-2.5 rounded-xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 flex items-baseline justify-between gap-2"
                  >
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {conj.form}
                    </span>
                    <span className="text-[11px] font-medium text-[#345E4C] dark:text-[#7E9E88] shrink-0">
                      {conj.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cross-Language Sense Relationships */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-[#345E4C] dark:text-[#7E9E88]" />
                <span>{copy.wordDetail.crossLangRelationships}</span>
              </h2>
              <span className="text-[11px] text-slate-400">
                {formatText(
                  translationLinks.length === 1
                    ? copy.wordDetail.linkedSenseSingular
                    : copy.wordDetail.linkedSensePlural,
                  { count: translationLinks.length }
                )}
              </span>
            </div>

            {Object.keys(linksByTargetLang).length > 0 ? (
              <div className="space-y-2">
                {Object.entries(linksByTargetLang).map(([langKey, links]) => {
                  const targetCode = langKey as LanguageCode;
                  const langMeta = LANGUAGES[targetCode];
                  if (!langMeta || links.length === 0) return null;

                  const isCurrentTarget = targetCode === targetLang;

                  return (
                    <div
                      key={langKey}
                      className={`p-3.5 rounded-2xl border transition-all ${
                        isCurrentTarget
                          ? 'bg-[#F2F7F4] dark:bg-[#1A3125] border-[#204031] dark:border-[#7E9E88] shadow-xs'
                          : 'bg-white dark:bg-[#162720] border-slate-200/80 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center text-white"
                            style={{ backgroundColor: langMeta.accentColor }}
                          >
                            {langMeta.code.toUpperCase()}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {getLangName(langMeta.code, interfaceLang)}
                          </span>
                          {isCurrentTarget && (
                            <span className="text-[10px] font-medium bg-[#204031] text-white px-1.5 py-0.5 rounded">
                              {copy.wordDetail.selectedTarget}
                            </span>
                          )}
                        </div>

                        {onSetLanguages && (
                          <button
                            onClick={() => onSetLanguages(word.sourceLang, targetCode)}
                            className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <span>{copy.wordDetail.explorePair}</span>
                            <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                          </button>
                        )}
                      </div>

                      {links.map((rel) => {
                        const linkedSense = senseById.get(rel.sourceSenseId);
                        return (
                          <div
                            key={rel.id}
                            className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800/60 first:border-t-0 first:pt-0"
                          >
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span
                                className={`text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 ${
                                  langMeta.direction === 'rtl' ? 'font-arabic' : 'font-serif-editorial'
                                }`}
                                dir={langMeta.direction}
                              >
                                {rel.targetHeadword}
                              </span>
                              {rel.transliteration && (
                                <span dir="ltr" className="text-xs text-slate-500 font-mono">
                                  [{rel.transliteration}]
                                </span>
                              )}
                              {rel.scriptVariant && (
                                <span className="text-[11px] text-[#C47248] dark:text-[#E28D70]">
                                  · {rel.scriptVariant}
                                </span>
                              )}
                              <span className="text-[11px] text-slate-500 italic ms-auto">
                                {getLocalizedEquivalence(rel.equivalenceType, interfaceLang)}
                                {senses.length > 1 && linkedSense
                                  ? ` · ${formatText(copy.wordDetail.sensePrefix, {
                                      num: linkedSense.senseNumber,
                                    })}`
                                  : ''}
                              </span>
                            </div>

                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                              {rel.targetDefinition}
                            </p>

                            {rel.contextualNote && (
                              <p className="text-[11px] text-[#345E4C] dark:text-[#7E9E88] mt-1">
                                {copy.wordDetail.contextPrefix} {rel.contextualNote}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-white dark:bg-[#162720] border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                {copy.wordDetail.noCrossLangLinks}
              </div>
            )}
          </div>

          {/* Example Sentences */}
          {word.examples && word.examples.length > 0 && (
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#345E4C] dark:text-[#7E9E88]" />
                <span>{copy.wordDetail.exampleSentencesTitle}</span>
              </h2>

              <div className="space-y-2.5">
                {word.examples.map((ex, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-2xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800"
                  >
                    <div
                      className={`text-sm font-medium text-slate-900 dark:text-slate-100 ${
                        sourceMeta.direction === 'rtl' ? 'font-arabic text-right' : 'font-sans'
                      }`}
                      dir={sourceMeta.direction}
                    >
                      “{ex.sourceText}”
                    </div>

                    {ex.targetText && (
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-1 italic">
                        “{ex.targetText}”
                      </div>
                    )}

                    {ex.culturalContext && (
                      <div className="text-[11px] text-[#C47248] dark:text-[#E28D70] mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>
                          {copy.wordDetail.contextPrefix} {ex.culturalContext}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Etymology, Cultural Notes & Roots */}
          {(word.etymology || word.rootWord || word.culturalNote) && (
            <div className="p-4 rounded-2xl bg-[#F0EBE1] dark:bg-[#182A22] border border-[#E2D8C6] dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#345E4C] dark:text-[#7E9E88]">
                {copy.wordDetail.etymologyLoreTitle}
              </h3>

              {word.rootWord && (
                <div className="text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {copy.wordDetail.linguisticRoot}{' '}
                    </span>
                    <span dir="rtl" className="font-arabic text-[#C47248] dark:text-[#E28D70] font-semibold">
                      {word.rootWord}
                    </span>
                  </span>
                  {word.morphologicalPattern && (
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">
                      Pattern: <span className="font-arabic">{word.morphologicalPattern}</span>
                    </span>
                  )}
                  {word.rootProvenance && (
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      ({word.rootProvenance})
                    </span>
                  )}
                </div>
              )}

              {word.etymology && (
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {word.etymology}
                </p>
              )}

              {word.culturalNote && (
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1 border-t border-black/5 dark:border-white/5">
                  <span className="font-semibold">{copy.wordDetail.contextPrefix} </span>
                  {word.culturalNote}
                </p>
              )}
            </div>
          )}

          {/* Synonyms, Antonyms, Related & Derived Words */}
          {(word.synonyms.length > 0 ||
            word.antonyms.length > 0 ||
            (word.relatedWords && word.relatedWords.length > 0) ||
            (word.derivedWords && word.derivedWords.length > 0)) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {word.synonyms.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-500 mb-1.5">
                    {copy.wordDetail.synonyms}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {word.synonyms.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSearchRelated && onSearchRelated(s, word.sourceLang)}
                        className="text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#EEF4F0] dark:hover:bg-[#1F372C] cursor-pointer transition-colors"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {word.antonyms.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-500 mb-1.5">
                    {copy.wordDetail.antonyms}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {word.antonyms.map((a, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSearchRelated && onSearchRelated(a, word.sourceLang)}
                        className="text-xs px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-100 dark:border-rose-900/40 cursor-pointer"
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {word.relatedWords && word.relatedWords.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 sm:col-span-2">
                  <div className="text-xs font-semibold text-slate-500 mb-1.5">
                    {copy.wordDetail.relatedWords}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {word.relatedWords.map((relWord, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSearchRelated && onSearchRelated(relWord, word.sourceLang)}
                        className="text-xs px-2 py-0.5 rounded-md bg-[#EEF4F0] dark:bg-[#1F372C] text-[#204031] dark:text-[#7E9E88] cursor-pointer"
                      >
                        {relWord}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {word.derivedWords && word.derivedWords.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#162720] border border-slate-200/80 dark:border-slate-800 sm:col-span-2">
                  <div className="text-xs font-semibold text-slate-500 mb-1.5">
                    Derived Words
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {word.derivedWords.map((derWord, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onSearchRelated && onSearchRelated(derWord, word.sourceLang)}
                        className="text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#EEF4F0] dark:hover:bg-[#1F372C] cursor-pointer"
                      >
                        {derWord}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Collapsible Conflict Review QA Workflow (for multi-source Hausa disagreements) */}
          {word.hasConflict && word.conflictDetails && (
            <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsConflictPanelOpen((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#C47248] shrink-0" />
                  <span>
                    Cross-source disagreement flagged ({word.conflictDetails.versions.length} source versions preserved)
                  </span>
                </span>
                <span className="flex items-center gap-1 text-[11px] shrink-0">
                  <span>{reviewerStatus}</span>
                  {isConflictPanelOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>

              {isConflictPanelOpen && (
                <div className="px-4 pb-4 pt-1 space-y-3 border-t border-amber-200/60 dark:border-amber-900/40 text-xs">
                  <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
                    {word.conflictDetails.disagreementNature}
                  </p>

                  <div className="space-y-2">
                    {word.conflictDetails.versions.map((ver, idx) => (
                      <div
                        key={`${ver.sourceCode}-${idx}`}
                        className="p-2.5 rounded-xl bg-white dark:bg-[#162720] border border-amber-200/60 dark:border-slate-800 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[10px] font-semibold text-[#345E4C] dark:text-[#7E9E88]">
                          <span>{ver.sourceName}</span>
                          <span>{ver.license}</span>
                        </div>
                        {ver.definitionHa && (
                          <p className="text-xs text-slate-800 dark:text-slate-200">
                            <span className="font-semibold">HA:</span> {ver.definitionHa}
                          </p>
                        )}
                        {ver.definitionYo && (
                          <p className="text-xs text-slate-800 dark:text-slate-200">
                            <span className="font-semibold">YO:</span> {ver.definitionYo}
                          </p>
                        )}
                        {ver.definitionAr && (
                          <p dir="rtl" className="text-xs text-slate-800 dark:text-slate-200 font-arabic text-right">
                            <span className="font-semibold font-sans">AR:</span> {ver.definitionAr}
                          </p>
                        )}
                        {ver.definitionFr && (
                          <p className="text-xs text-slate-800 dark:text-slate-200">
                            <span className="font-semibold">FR:</span> {ver.definitionFr}
                          </p>
                        )}
                        {ver.definitionFf && (
                          <p className="text-xs text-slate-800 dark:text-slate-200">
                            <span className="font-semibold">FF:</span> {ver.definitionFf}
                          </p>
                        )}
                        {ver.definitionEn && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            <span className="font-semibold">EN:</span> {ver.definitionEn}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleSaveConflictDecision} className="space-y-2 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={reviewDecision}
                        onChange={(e) => setReviewDecision(e.target.value as ConflictReviewDecision)}
                        className="h-9 px-2 rounded-lg bg-white dark:bg-[#162720] border border-slate-200 dark:border-slate-700 text-xs"
                      >
                        <option value="pending">Pending review</option>
                        <option value="keep_both">Keep both explanations</option>
                        <option value="prefer_source">Prefer primary source</option>
                        <option value="merged_verified">Human-verified merge</option>
                        <option value="needs_native_edit">Needs native rewrite</option>
                      </select>

                      <select
                        value={reviewerStatus}
                        onChange={(e) => setReviewerStatus(e.target.value as ConflictReviewerStatus)}
                        className="h-9 px-2 rounded-lg bg-white dark:bg-[#162720] border border-slate-200 dark:border-slate-700 text-xs"
                      >
                        <option value="conflict_flagged">conflict_flagged</option>
                        <option value="in_review">in_review</option>
                        <option value="approved_human_verified">approved_human_verified</option>
                        <option value="deferred">deferred</option>
                      </select>
                    </div>

                    <textarea
                      rows={2}
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      placeholder="Optional reviewer note (saved locally without altering source text)..."
                      className="w-full p-2 rounded-lg bg-white dark:bg-[#162720] border border-slate-200 dark:border-slate-700 text-xs"
                    />

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-[#1B382B] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Record Review Decision
                      </button>
                      {reviewSavedMsg && (
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {reviewSavedMsg}
                        </span>
                      )}
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* Source & Dataset Attribution Footer */}
          <div className="text-[11px] text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-200/60 dark:border-slate-800/60 flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-1.5">
              <span>
                {copy.wordDetail.sourcePrefix} {word.sourceAttribution || 'Lexica Starter Corpus'}
              </span>
              {word.sourceVerificationStatus && (
                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                  {word.sourceVerificationStatus}
                </span>
              )}
            </span>
            <span dir="ltr" className="flex items-center gap-2">
              {word.licenseUrl ? (
                <a
                  href={word.licenseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline inline-flex items-center gap-1 text-[#345E4C] dark:text-[#7E9E88]"
                >
                  <span>{word.license || 'CC BY-SA 4.0'}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              ) : (
                <span>{word.license || 'CC BY-SA 4.0'}</span>
              )}
              <span>· v{word.datasetVersion || '2026.4.0'}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
