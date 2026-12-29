/**
 * Shared Unicode and Script Normalization Utilities
 * Used independently by both StandardDictionarySearch and MultilingualDictionarySearch.
 */
export class TextNormalization {
  /**
   * Normalizes Arabic text:
   * - Removes Harakat (Tashkeel diacritics) and Tatweel / Kashida
   * - Normalizes Alef variants (أ, إ, آ, ٱ) -> ا
   * - Normalizes Ta Marbuta (ة) -> ه
   * - Normalizes Alef Maksura (ى) -> ي
   */
  public static normalizeArabic(text: string): string {
    if (!text) return '';
    return text
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .trim();
  }

  /**
   * Normalizes Latin-based African & European scripts (English, Hausa, Yoruba, Fulfulde, French):
   * - soft: lowercase + accent/tone mark stripping + apostrophe removal (preserves hooked letters)
   * - deep: additionally maps hooked consonants (ɓ, ɗ, ƙ, ƴ, ŋ, ɲ) and ligatures (œ, æ) to ASCII
   * - vowelFold: collapses duplicate long vowels (aa -> a, ee -> e)
   */
  public static normalizeLatin(text: string): { soft: string; deep: string; vowelFold: string } {
    if (!text) return { soft: '', deep: '', vowelFold: '' };

    const soft = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’'ʽ‘`]/g, '')
      .trim();

    const deep = soft
      .replace(/[ɓƁ]/g, 'b')
      .replace(/[ɗƊ]/g, 'd')
      .replace(/[ƙƘ]/g, 'k')
      .replace(/[ƴƳ]/g, 'y')
      .replace(/[ŋŊ]/g, 'n')
      .replace(/[ɲƝ]/g, 'n')
      .replace(/œ/g, 'oe')
      .replace(/æ/g, 'ae');

    const vowelFold = deep.replace(/([aeiou])\1+/gi, '$1');

    return { soft, deep, vowelFold };
  }

  /**
   * Normalizes Chinese Pinyin: strips tone marks (ā -> a, é -> e) and numeric tones (1-4)
   */
  public static normalizePinyin(text: string): string {
    if (!text) return '';
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[1-4]/g, '')
      .replace(/\s+/g, '')
      .trim();
  }

  /**
   * Normalizes Yoruba orthography in three distinct tiers:
   * - exact: NFC lowercase preserving all tone marks (à, á, è, é, ẹ̀, ẹ́, ọ̀, ọ́, ǹ, ń, etc.) and under-dots (ẹ, ọ, ṣ)
   * - toneInsensitive: strips High/Low tone marks while preserving under-dots (ẹ, ọ, ṣ)
   * - ascii: strips both tone marks and under-dots to plain ASCII (e, o, s)
   */
  public static normalizeYoruba(text: string): {
    exact: string;
    toneInsensitive: string;
    ascii: string;
    hasToneMarks: boolean;
    hasUnderDots: boolean;
  } {
    if (!text) {
      return {
        exact: '',
        toneInsensitive: '',
        ascii: '',
        hasToneMarks: false,
        hasUnderDots: false,
      };
    }
    const exact = text.normalize('NFC').toLowerCase().trim();
    const decomposed = exact.normalize('NFD');
    const hasToneMarks = /[\u0300\u0301\u0302\u0304\u030C]/.test(decomposed);
    const hasUnderDots = /\u0323/.test(decomposed) || /[ẹọṣ]/.test(exact);

    const toneInsensitive = decomposed
      .replace(/[\u0300\u0301\u0302\u0304\u030C]/g, '')
      .normalize('NFC')
      .trim();

    const ascii = decomposed
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’'ʽ‘`]/g, '')
      .normalize('NFC')
      .trim();

    return { exact, toneInsensitive, ascii, hasToneMarks, hasUnderDots };
  }

  /**
   * Normalizes French orthography for flexible lookup:
   * - folded: lowercase, NFC, expands œ->oe / æ->ae / ß->ss, normalizes curly apostrophes -> straight apostrophe, strips accents
   * - compact: additionally strips apostrophes, hyphens, and spaces (e.g. aujourd'hui -> aujourdhui)
   */
  public static normalizeFrench(text: string): { exactLower: string; folded: string; compact: string } {
    if (!text) return { exactLower: '', folded: '', compact: '' };
    const exactLower = text.normalize('NFC').toLowerCase().trim();
    const folded = exactLower
      .replace(/œ/g, 'oe')
      .replace(/æ/g, 'ae')
      .replace(/ß/g, 'ss')
      .replace(/[’'‘ʼ`]/g, "'")
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim();
    const compact = folded.replace(/['\-\s]/g, '');
    return { exactLower, folded, compact };
  }

  /**
   * Normalizes Fulfulde (Bamako/NERDC & Pulaar/Pular) orthography:
   * - exactLower: NFC lowercase preserving hooked letters (ɓ, ɗ, ƴ, ŋ, ɲ, ñ) and doubled vowel length
   * - folded: folds hooked letters, Czech ď/đ artifacts, ñ/ɲ->ny, accents, and apostrophes to ASCII keys
   * - compact: additionally removes hyphens and whitespace
   */
  public static normalizeFulfulde(text: string): { exactLower: string; folded: string; compact: string } {
    if (!text) return { exactLower: '', folded: '', compact: '' };
    const exactLower = text.normalize('NFC').toLowerCase().trim();
    const folded = exactLower
      .replace(/[ɓ]/g, 'b')
      .replace(/[ɗďđ]/g, 'd')
      .replace(/[ƴ]/g, 'y')
      .replace(/[ŋ]/g, 'n')
      .replace(/[ɲñ]/g, 'ny')
      .replace(/['’ʼ‘`]/g, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim();
    const compact = folded.replace(/[\-\s]/g, '');
    return { exactLower, folded, compact };
  }

  /**
   * Normalizes Chinese (Hanzi & Pinyin) queries:
   * - exactLower: NFC lowercased trimmed query
   * - toneless: strips tone marks (ā->a, ǖ->v) & tone digits (1-5) while preserving spaces
   * - compact: strips tones, digits, apostrophes, hyphens, and spaces (e.g. "xué xí" -> "xuexi")
   * - asciiU: maps ü/u:/v -> u (so "lv" and "lu" / "nü" and "nu" both resolve)
   * - hasHanzi: true if the query contains CJK Unified Ideographs
   * - hasTones: true if tone diacritics or numeric tones (1-5) were entered
   */
  public static normalizeChinese(text: string): {
    exactLower: string;
    toneless: string;
    compact: string;
    asciiU: string;
    asciiUCompact: string;
    hasHanzi: boolean;
    hasTones: boolean;
  } {
    if (!text) {
      return {
        exactLower: '',
        toneless: '',
        compact: '',
        asciiU: '',
        asciiUCompact: '',
        hasHanzi: false,
        hasTones: false,
      };
    }
    const exactLower = text.normalize('NFC').toLowerCase().trim();
    const hasHanzi = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(exactLower);
    const decomposed = exactLower.normalize('NFD');
    const hasTones = /[\u0300\u0301\u0304\u030C]/.test(decomposed) || /[a-zü][1-5]\b/i.test(exactLower);

    const tonelessRaw = exactLower
      .replace(/u:/g, 'v')
      .replace(/ü/g, 'v')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[1-5]/g, '')
      .replace(/[^a-z0-9\s']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const asciiU = exactLower
      .replace(/u:/g, 'u')
      .replace(/ü/g, 'u')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[1-5]/g, '')
      .replace(/[^a-z0-9\s']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const compact = tonelessRaw.replace(/['\-\s]/g, '');
    const asciiUCompact = asciiU.replace(/['\-\s]/g, '');
    return { exactLower, toneless: tonelessRaw, compact, asciiU, asciiUCompact, hasHanzi, hasTones };
  }

  /**
   * Checks whether a candidate string contains query as a whole word (boundary-safe).
   */
  public static containsWholeWord(text: string | null | undefined, query: string): boolean {
    if (!text || query.trim().length < 4) return false;
    const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|\\s|[.,!?;:()"])${escaped}($|\\s|[.,!?;:()"])`, 'i');
    return regex.test(text);
  }
}

