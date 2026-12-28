// Spoken English forms of each book name, after normalisation (lower case,
// numeric prefixes already turned into digits). This table is the main tuning
// surface; grow it from real transcripts. Mis-transcriptions belong in
// mishearings.json instead, so they can be extended without touching code.

import mishearingData from './mishearings.json';

/** Book id -> spoken forms. */
export const ALIASES: Record<number, string[]> = {
  1: ['genesis'],
  2: ['exodus'],
  3: ['leviticus'],
  4: ['numbers'],
  5: ['deuteronomy'],
  6: ['joshua'],
  7: ['judges'],
  8: ['ruth'],
  9: ['1 samuel'],
  10: ['2 samuel'],
  11: ['1 kings'],
  12: ['2 kings'],
  13: ['1 chronicles'],
  14: ['2 chronicles'],
  15: ['ezra'],
  16: ['nehemiah'],
  17: ['esther'],
  18: ['job'],
  19: ['psalm', 'psalms', 'the psalms', 'the psalm'],
  20: ['proverbs'],
  21: ['ecclesiastes'],
  22: ['song of solomon', 'song of songs', 'songs of solomon', 'canticles', 'the song of solomon', 'the song of songs'],
  23: ['isaiah'],
  24: ['jeremiah'],
  25: ['lamentations'],
  26: ['ezekiel'],
  27: ['daniel'],
  28: ['hosea'],
  29: ['joel'],
  30: ['amos'],
  31: ['obadiah'],
  32: ['jonah'],
  33: ['micah'],
  34: ['nahum'],
  35: ['habakkuk'],
  36: ['zephaniah'],
  37: ['haggai'],
  38: ['zechariah'],
  39: ['malachi'],
  40: ['matthew'],
  41: ['mark'],
  42: ['luke'],
  43: ['john'],
  44: ['acts', 'acts of the apostles', 'the acts of the apostles'],
  45: ['romans'],
  46: ['1 corinthians'],
  47: ['2 corinthians'],
  48: ['galatians'],
  49: ['ephesians'],
  50: ['philippians'],
  51: ['colossians'],
  52: ['1 thessalonians'],
  53: ['2 thessalonians'],
  54: ['1 timothy'],
  55: ['2 timothy'],
  56: ['titus'],
  57: ['philemon'],
  58: ['hebrews'],
  59: ['james'],
  60: ['1 peter'],
  61: ['2 peter'],
  62: ['1 john'],
  63: ['2 john'],
  64: ['3 john'],
  65: ['jude'],
  66: ['revelation', 'revelations', 'the revelation', 'revelation of john', 'the book of revelation'],
};

/**
 * Real words or names. They count as a book only when a number (or the word
 * "chapter"/"verse", or a colon) follows immediately.
 */
export const AMBIGUOUS_BOOK_WORDS: ReadonlySet<string> = new Set([
  'job', 'mark', 'john', 'james', 'luke', 'ruth', 'acts', 'numbers', 'judges', 'kings', 'proverbs', 'romans', 'hebrews',
]);

/** Names that can only mean the book. The others are also people ("isaiah said") or everyday words. */
export const ONLY_A_BOOK: ReadonlySet<number> = new Set([
  1, 2, 3, 5, 9, 10, 11, 12, 13, 14, 19, 21, 22, 25, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 60, 61, 62, 63, 64,
]);

/** Base names of books that take a 1/2/3 prefix. */
export const NUMBERED_BOOK_BASES: ReadonlySet<string> = new Set([
  'samuel', 'kings', 'chronicles', 'corinthians', 'thessalonians', 'timothy', 'peter', 'john',
]);

/** Common English words that sit one letter away from a book name; never fuzzy-match them. */
export const FUZZY_STOPLIST: ReadonlySet<string> = new Set([
  'number', 'judge', 'proverb', 'hebrew', 'roman', 'daniels', 'matthews', 'james', 'jonas', 'amos', 'genes', 'exodus',
]);

export type Mishearing = { heard: string; book: number; confidence?: 'high' | 'low' };

/** Mis-transcriptions from mishearings.json. Low confidence unless promoted in the file. */
export const MISHEARINGS: Mishearing[] = (mishearingData as { entries: Mishearing[] }).entries;

export type AliasEntry = { tokens: string[]; book: number; confidence: 'high' | 'low'; ambiguous: boolean };

/** Every alias, longest first, so multi-word forms win over their prefixes. */
export const ALIAS_ENTRIES: AliasEntry[] = (() => {
  const out: AliasEntry[] = [];
  for (const [id, forms] of Object.entries(ALIASES)) {
    for (const f of forms) {
      const tokens = f.split(' ');
      const last = tokens[tokens.length - 1]!;
      out.push({ tokens, book: Number(id), confidence: 'high', ambiguous: AMBIGUOUS_BOOK_WORDS.has(last) });
    }
  }
  for (const m of MISHEARINGS) {
    out.push({ tokens: m.heard.split(' '), book: m.book, confidence: m.confidence ?? 'low', ambiguous: false });
  }
  return out.sort((a, b) => b.tokens.length - a.tokens.length);
})();
