// Spoken commands: the words that move, page, hide or correct a verse. Editable in Settings.
// One list per command; each list may mix English and Korean phrases.

export type VoiceCommands = {
  nextVerse: string[];
  previousVerse: string[];
  nextPage: string[];
  previousPage: string[];
  hide: string[];
  /** Said just before a corrected reference: "sorry, John 3:17". English only. */
  correction: string[];
};

export const DEFAULT_COMMANDS: VoiceCommands = {
  nextVerse: ['next verse', 'following verse', 'next', '다음 절', '그다음 절'],
  previousVerse: ['previous verse', 'back a verse', 'the verse before', 'back', 'previous', '이전 절', '앞 절', '그전 절'],
  nextPage: ['next page', '다음 페이지', '다음 화면'],
  previousPage: ['previous page', '이전 페이지', '이전 화면'],
  hide: [],
  correction: ['no', 'sorry', 'i mean', 'i meant', 'rather', 'make that', 'correction'],
};

export const COMMAND_KEYS = Object.keys(DEFAULT_COMMANDS) as (keyof VoiceCommands)[];

const HANGUL = /[가-힣]/;
export const isKorean = (s: string): boolean => HANGUL.test(s);

/** Lowercase words of an English phrase. */
export const phraseWords = (p: string): string[] =>
  p
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean);

/** A Korean phrase without spaces or punctuation (speech engines space Korean unpredictably). */
export const compactKorean = (p: string): string => p.replace(/[^\p{L}\p{N}]+/gu, '');

/** True if said contains phrase: whole words in English, ignoring spaces in Korean. */
export function saidPhrase(said: string, phrase: string): boolean {
  if (isKorean(phrase)) {
    const p = compactKorean(phrase);
    return !!p && compactKorean(said).includes(p);
  }
  const w = phraseWords(phrase);
  return w.length > 0 && ` ${phraseWords(said).join(' ')} `.includes(` ${w.join(' ')} `);
}

/** Fills missing lists with the defaults and drops blank phrases. */
export function normaliseCommands(c: Partial<VoiceCommands> | null | undefined): VoiceCommands {
  const out = { ...DEFAULT_COMMANDS };
  for (const k of COMMAND_KEYS) {
    const v = c?.[k];
    if (Array.isArray(v)) out[k] = [...new Set(v.map((x) => String(x).trim()).filter(Boolean))];
  }
  return out;
}
