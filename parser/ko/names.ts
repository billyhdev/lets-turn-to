// Korean book names as they are spoken, typed and misheard, and finding the one a reference starts with.

import { BOOKS } from '../shared/books';

/** Extra names: spoken variants, and the prophets with the 서 ("book of") that pastors usually add. */
const SPOKEN_ALIASES: [string, number][] = [
  ['요한1서', 62], ['요한2서', 63], ['요한3서', 64], ['계시록', 66], ['애가', 25], ['아가서', 22], ['룻', 8], ['욥', 18],
  ['시편', 19], ['사무엘상서', 9], ['사무엘하서', 10], ['열왕기상서', 11], ['열왕기하서', 12], ['역대상서', 13], ['역대하서', 14],
  ['여호수아서', 6], ['에스라서', 15], ['느헤미야서', 16], ['에스더서', 17], ['잠언서', 20], ['이사야서', 23], ['예레미야서', 24],
  ['예레미야애가서', 25], ['에스겔서', 26], ['다니엘서', 27], ['호세아서', 28], ['요엘서', 29], ['아모스서', 30], ['오바댜서', 31],
  ['요나서', 32], ['미가서', 33], ['나훔서', 34], ['하박국서', 35], ['스바냐서', 36], ['학개서', 37], ['스가랴서', 38], ['말라기서', 39],
];
/** Names said without their last syllable ("갈라디아 2장 3절"). Only straight before a chapter: some are places or people. */
const SHORT_NAMES: [string, number][] = [
  ['창세', 1], ['출애굽', 2], ['레위', 3], ['민수', 4], ['신명', 5], ['전도', 21], ['마태', 40], ['마가', 41], ['사도행', 44], ['로마', 45],
  ['갈라디아', 48], ['에베소', 49], ['빌립보', 50], ['골로새', 51], ['디도', 56], ['빌레몬', 57], ['히브리', 58], ['야고보', 59],
];
/** The standard abbreviations, only with digits and a colon, as typed. */
const ABBREVIATIONS: [string, number][] = [
  ['창', 1], ['출', 2], ['레', 3], ['민', 4], ['신', 5], ['수', 6], ['삿', 7], ['룻', 8], ['삼상', 9], ['삼하', 10], ['왕상', 11],
  ['왕하', 12], ['대상', 13], ['대하', 14], ['스', 15], ['느', 16], ['에', 17], ['욥', 18], ['시', 19], ['잠', 20], ['전', 21],
  ['아', 22], ['사', 23], ['렘', 24], ['애', 25], ['겔', 26], ['단', 27], ['호', 28], ['욜', 29], ['암', 30], ['옵', 31], ['욘', 32],
  ['미', 33], ['나', 34], ['합', 35], ['습', 36], ['학', 37], ['슥', 38], ['말', 39], ['마', 40], ['막', 41], ['눅', 42], ['요', 43],
  ['행', 44], ['롬', 45], ['고전', 46], ['고후', 47], ['갈', 48], ['엡', 49], ['빌', 50], ['골', 51], ['살전', 52], ['살후', 53],
  ['딤전', 54], ['딤후', 55], ['딛', 56], ['몬', 57], ['히', 58], ['약', 59], ['벧전', 60], ['벧후', 61], ['요일', 62], ['요이', 63],
  ['요삼', 64], ['유', 65], ['계', 66],
];

/** Shorter names must be spelled exactly: too many everyday words are one sound away. */
const MIN_SYLLABLES_TO_BEND = 3;
/** Names that also end everyday words ("돌아가서", "의미가"), so they count only at the start of a word. */
const WORD_START_ONLY = new Set(['아가', '아가서', '애가', '요나', '요나서', '미가', '미가서', '룻', '룻기', '욥', '욥기', '요엘', '학개', '나훔', '아모스', '호세아']);

const HANGUL_BASE = 0xac00;
const HANGUL_COUNT = 11172;
const VOWELS = 21;
const FINALS = 28;
/** Vowels that sound the same in modern Korean, by index: ㅐ ㅒ ㅖ as ㅔ, and ㅙ ㅞ as ㅚ. */
const SAME_VOWEL: Record<number, number> = { 1: 5, 3: 5, 7: 5, 10: 11, 15: 11 };

/** The initial, vowel and final (0 for none) of a syllable, or null for anything else. */
function jamo(ch: string): [number, number, number] | null {
  const n = ch.charCodeAt(0) - HANGUL_BASE;
  if (n < 0 || n >= HANGUL_COUNT) return null;
  const vowel = Math.floor(n / FINALS) % VOWELS;
  return [Math.floor(n / (VOWELS * FINALS)), SAME_VOWEL[vowel] ?? vowel, n % FINALS];
}

/** Rewrites same-sounding vowels one way, so "대살로니가" equals "데살로니가". The length never changes. */
export function foldVowels(s: string): string {
  let out = '';
  for (const ch of s) {
    const j = jamo(ch);
    out += j ? String.fromCharCode(HANGUL_BASE + (j[0] * VOWELS + j[1]) * FINALS + j[2]) : ch;
  }
  return out;
}

export type Name = { text: string; folded: string | null; book: number; abbrev: boolean; wordStart: boolean };
const spoken = (text: string, book: number): Name => ({
  text,
  folded: text.length >= MIN_SYLLABLES_TO_BEND ? foldVowels(text) : null,
  book,
  abbrev: false,
  wordStart: WORD_START_ONLY.has(text),
});
export const NAMES: readonly Name[] = [
  ...BOOKS.map((b) => spoken(b.ko, b.id)),
  ...SPOKEN_ALIASES.map(([text, book]) => spoken(text, book)),
  ...ABBREVIATIONS.map(([text, book]) => ({ text, folded: null, book, abbrev: true, wordStart: true })),
].sort((a, b) => b.text.length - a.text.length); // longest first: 요한일서 before 요한, 요한복음 before 요

/** The longest book name at i. folded is foldVowels(s). */
export function nameAt(s: string, folded: string, i: number, atWordStart: boolean): Name | undefined {
  return NAMES.find((n) => (atWordStart || !n.wordStart) && (s.startsWith(n.text, i) || (n.folded !== null && folded.startsWith(n.folded, i))));
}

/** True for a name that can only mean the book ("로마서"), not also a person or a place ("요나", "다니엘"). */
export const isOnlyABook = (n: Name): boolean => !n.abbrev && /(복음|서|기|시편|잠언|행전|계시록|[상하])$/.test(n.text);

/** A first half that names a pair of books: without 전서/후서 or 상/하 nobody can tell which. */
const HALF_NAMES = ['사무엘', '열왕기', '역대기', '역대', '고린도', '데살로니가', '디모데', '베드로'];
/** Gospels said without 복음 that could mean something else (누가 is also "who", 요한 also his letters), so the operator decides. */
const UNSURE_GOSPELS: [string, number][] = [['누가', 42], ['요한', 43]];

function toJamo(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const j = jamo(ch);
    // Separate number ranges, so an initial never equals a vowel or a final.
    if (j) out.push(j[0], 100 + j[1], ...(j[2] ? [200 + j[2]] : []));
    else out.push(1000 + ch.charCodeAt(0));
  }
  return out;
}

function editDistance(a: number[], b: number[]): number {
  let row = b.map((_, i) => i + 1);
  row.unshift(0);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (a[i] === b[j] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!;
}

/** At most one sound in four may differ. */
const MAX_MISHEARD = 0.25;
/** Up to this much, the name is too far off to say which book it is, and too close to one to ignore. */
const MAX_LIKE_A_BOOK = 0.3;
/** A misheard name is as good as heard when it is long, nearly right, and nowhere near any other book. */
const SURE = { syllables: 4, sounds: 2, share: 0.2, leadOverNext: 3 };
/** English names in Latin letters, as the engine writes them when a Korean speaker uses one. */
const ENGLISH_NAMES: [string, number][] = BOOKS.map((b): [string, number] => [b.name.toLowerCase().replace(/ /g, ''), b.id]).sort((a, b) => b[0].length - a[0].length);
const LONGEST_NAME = Math.max(...NAMES.map((n) => n.text.length));
const BENDABLE = NAMES.filter((n) => n.folded !== null).map((n) => ({ book: n.book, syllables: n.text.length, jamo: toJamo(n.text) }));

const SHORTEST_WORD = 2;
/** Without 아가, 애가 and 미가, which are one sound from 제가 and 내가 ("I"). */
const SHORT_JAMO = NAMES.filter((n) => !n.abbrev && n.text.length === SHORTEST_WORD && !n.text.endsWith('가')).map((n) => toJamo(n.text));

/** sure: false when the operator should decide. */
export type HeardBook = { book: number; sure: boolean };

/**
 * What the words just before an unnamed "3장 16절" say about its book: a misheard or shortened name (its book),
 * a name that fits more than one book ('unclear'), or nothing. Without this the verse would be looked up in
 * the book spoken before, which is the wrong one. wordStarts[k] is true where a word starts.
 */
export function bookHeardBefore(s: string, wordStarts: boolean[], i: number): HeardBook | 'unclear' | null {
  const text = s.slice(0, i);
  const endsWithWord = (w: string) => text.endsWith(w) && !!wordStarts[i - w.length];
  if (HALF_NAMES.some((w) => endsWithWord(w) || endsWithWord(`${w}서`))) return 'unclear';
  const gospel = UNSURE_GOSPELS.find(([w]) => endsWithWord(w));
  if (gospel) return { book: gospel[1], sure: false };
  const short = SHORT_NAMES.find(([w]) => endsWithWord(w));
  if (short) return { book: short[1], sure: true };
  const english = ENGLISH_NAMES.find(([w]) => endsWithWord(w));
  if (english) return { book: english[1], sure: true };

  // The closest name of each book, over every word start it could begin at.
  const closest = new Map<number, { sounds: number; share: number; syllables: number }>();
  for (let k = Math.max(0, i - LONGEST_NAME - 1); k <= i - MIN_SYLLABLES_TO_BEND; k++) {
    if (!wordStarts[k]) continue;
    const heard = toJamo(s.slice(k, i));
    for (const n of BENDABLE) {
      const sounds = editDistance(heard, n.jamo);
      if (sounds < (closest.get(n.book)?.sounds ?? Infinity)) closest.set(n.book, { sounds, share: sounds / n.jamo.length, syllables: n.syllables });
    }
  }
  const [first, second] = [...closest].map(([book, c]) => ({ book, ...c })).sort((a, b) => a.sounds - b.sounds);
  if (first && first.share <= MAX_MISHEARD) {
    const lead = (second?.sounds ?? Infinity) - first.sounds;
    if (lead === 0) return 'unclear';
    const sure = first.syllables >= SURE.syllables && first.sounds <= SURE.sounds && first.share <= SURE.share && lead >= SURE.leadOverNext;
    return { book: first.book, sure };
  }
  // A two-syllable name is too short to guess at, but one sound off is enough to doubt the last book.
  const lastWord = wordStarts.lastIndexOf(true, i - 1);
  if (i - lastWord <= SHORTEST_WORD && SHORT_JAMO.some((n) => editDistance(toJamo(s.slice(lastWord, i)), n) <= 1)) return 'unclear';
  if ([...closest.values()].some((c) => c.syllables >= SURE.syllables && c.share <= MAX_LIKE_A_BOOK)) return 'unclear';
  // An English name, in letters or in Hangul ("걸레이션스"), and names ending like a book.
  return /([a-z]{3}|[가-힣]{2}[스즈]|복음|전서|후서|계시록)$/.test(text) ? 'unclear' : null;
}
