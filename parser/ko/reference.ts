// Korean references: "요한복음 3장 16절", "요한복음 삼 장 십육 절", "시편 23편 1절", "3장 16절부터 18절까지",
// "16절" in the chapter last spoken, "다음 절" / "이전 절", and the typed forms "요 3:16" and "요한복음 3:16-18".
//
// Korean speech engines space words unpredictably ("요한 복음", "3 장"), so the window is joined into one string
// without spaces and scanned; every character keeps a link to its token for timings.
// A spoken reference needs 장/편 and 절 (or a colon when typed), which keeps ordinary sentences out.
// Chapters and verses are said with Sino-Korean numbers (이 장 삼 절), but the engine sometimes writes native ones
// (두 장 세 절), so those are read too. They are also how things are counted: "세 절" can mean three verses.
// Book names, and what to do with misheard ones, are in names.ts.

import { SINGLE_CHAPTER_BOOKS } from '../shared/books';
import { DEFAULT_COMMANDS, compactKorean, isKorean } from '../shared/commands';
import type { Confidence, Counts, Intent, ParserContext, Token, TranscriptWindow, VerseRef } from '../shared/types';
import { type HeardBook, type Name, bookHeardBefore, foldVowels, isOnlyABook, nameAt } from './names';

const PSALMS = 19;
const SINO = '영일이삼사오육륙칠팔구십백';
const DIGIT: Record<string, number> = { 영: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 };

/** Reads Sino-Korean numerals ("백오십" 150, "십육" 16, "삼" 3). Returns null for an impossible run. */
export function sinoKorean(s: string): number | null {
  let total = 0;
  let cur = -1;
  let lastUnit = Infinity;
  for (const ch of s) {
    if (ch === '십' || ch === '백') {
      const unit = ch === '십' ? 10 : 100;
      if (unit >= lastUnit) return null; // "십백" or "십십"
      total += (cur === -1 ? 1 : cur) * unit;
      cur = -1;
      lastUnit = unit;
    } else if (ch in DIGIT) {
      if (cur !== -1) return null; // two digits in a row: "삼사"
      cur = DIGIT[ch]!;
    } else return null;
  }
  return total + (cur === -1 ? 0 : cur);
}

type Scan = { s: string; folded: string; at: Token[]; closed: boolean[]; first: boolean[] };

function compact(window: TranscriptWindow): Scan {
  let s = '';
  const at: Token[] = [];
  const closed: boolean[] = [];
  const first: boolean[] = [];
  for (const t of window) {
    // "3,4절" is two numbers, so the part after the comma counts as a new word.
    for (const part of t.text.split(',')) {
      const text = part.replace(/[\s.!?·'"“”‘’()]/g, '').toLowerCase();
      for (let k = 0; k < text.length; k++) {
        s += text[k];
        at.push(t);
        closed.push(!!t.segmentClosed);
        first.push(k === 0);
      }
    }
  }
  return { s, folded: foldVowels(s), at, closed, first };
}

const NATIVE_TENS: [string, number][] = [
  ['열', 10], ['스물', 20], ['스무', 20], ['서른', 30], ['마흔', 40], ['쉰', 50], ['예순', 60], ['일흔', 70], ['여든', 80], ['아흔', 90],
];
const NATIVE_UNITS: [string, number][] = [
  ['하나', 1], ['한', 1], ['둘', 2], ['두', 2], ['셋', 3], ['세', 3], ['넷', 4], ['네', 4], ['다섯', 5], ['여섯', 6], ['일곱', 7], ['여덟', 8], ['아홉', 9],
];

/** Native Korean numerals at i: "두" 2, "열여섯" 16, "스물세" 23. */
export function nativeKorean(s: string, i: number): { value: number; end: number } | null {
  const at = (list: [string, number][], k: number) => list.find(([w]) => s.startsWith(w, k));
  const ten = at(NATIVE_TENS, i);
  const afterTen = i + (ten?.[0].length ?? 0);
  const unit = at(NATIVE_UNITS, afterTen);
  if (!ten && !unit) return null;
  return { value: (ten?.[1] ?? 0) + (unit?.[1] ?? 0), end: afterTen + (unit?.[0].length ?? 0) };
}

/** native: any part was a native numeral, which may be a count. */
type Num = { value: number; end: number; digits: boolean; native: boolean };

/** One written number at i: digits within a word, or the longest Sino-Korean run that makes a number. */
function readPart(sc: Scan, i: number): Num | null {
  const { s, first } = sc;
  const isDigit = (k: number) => /\d/.test(s[k] ?? '');
  let j = i;
  if (isDigit(i)) {
    // "3 4절" is verses 3 and 4, not 34.
    do j++;
    while (isDigit(j) && !first[j]);
    return { value: parseInt(s.slice(i, j), 10), end: j, digits: true, native: false };
  }
  const native = nativeKorean(s, i);
  if (native) return { ...native, digits: false, native: true };
  while (j < s.length && SINO.includes(s[j]!)) j++;
  // Try the longest run first, then shorter ones ("삼장" = 3 + 장; "이사야" never gets here as a number).
  for (let k = j; k > i; k--) {
    const v = sinoKorean(s.slice(i, k));
    if (v !== null && v > 0) return { value: v, end: k, digits: false, native: false };
  }
  return null;
}

/** What a speaker may say between two tries at a number. */
const HESITATION = /(?:음|어|그)*/y;

/**
 * A stuttered number: "이 이장", "20 28절", "두 두 장". The word at i is a whole number, the next number starts the
 * same way, and only the second has its 장 or 절. Returns the second. "20 21절" is left alone: it is two verses.
 */
function readRestarted(sc: Scan, i: number): Num | null {
  const { s, first } = sc;
  const wordEnd = first.indexOf(true, i + 1);
  if (!first[i] || wordEnd < 0) return null;
  const word = s.slice(i, wordEnd);
  const native = nativeKorean(word, 0);
  const tried = /^\d+$/.test(word) ? parseInt(word, 10) : native?.end === word.length ? native.value : sinoKorean(word);
  if (!tried) return null;
  const j = skip(s, wordEnd, HESITATION);
  const again = readNum(sc, j);
  if (!again || !/[장편절]/.test(s[again.end] ?? '') || again.value === tried + 1) return null;
  const sameStart = again.digits ? tried % 10 === 0 && again.value > tried && again.value < tried + 10 : s.startsWith(word, j);
  return again.value === tried || sameStart ? again : null;
}

/** A number at i, joining one the engine wrote in pieces: "20 3" is 23, "백 이십 1" is 121. */
function readNum(sc: Scan, i: number): Num | null {
  const restarted = readRestarted(sc, i);
  if (restarted) return restarted;
  let n = readPart(sc, i);
  while (n && n.value > 0 && n.value % 10 === 0) {
    const next = readPart(sc, n.end);
    if (!next || next.value === 0 || next.value >= (n.value % 100 === 0 ? 100 : 10)) break;
    n = { value: n.value + next.value, end: next.end, digits: n.digits, native: n.native || next.native };
  }
  return n;
}

/** Words such as 절기 (festival) and 절반 (half) that start like the word for verse. */
export const NOT_A_VERSE = '기반망벽차실제약묘정';
/** True if the word for verse is at i. */
const isVerseUnit = (sc: Scan, i: number): boolean =>
  sc.s[i] === '절' && (i + 1 >= sc.s.length || sc.first[i + 1]! || !NOT_A_VERSE.includes(sc.s[i + 1]!));

/** 장로 (elder), 장면 (scene), 장소 (place) and others that start like the word for chapter: "두 장로". */
export const NOT_A_CHAPTER = '로면소점군기애비래수벽';
/** After a native number, words that make it a count: "세 절만", "한 절 더", "한 절 한 절". */
const COUNTED = /(?:만|더|정도|씩|이나)/y;
/** "한 절 한 절" (verse by verse): the words at a..b are said again just before or after. */
const isRepeated = (s: string, a: number, b: number): boolean => s.startsWith(s.slice(a, b), b) || s.slice(0, a).endsWith(s.slice(a, b));
const isCounted = (sc: Scan, n: Num, unitEnd: number): boolean =>
  n.native && (skip(sc.s, unitEnd, COUNTED) > unitEnd || (n.value === 1 && isRepeated(sc.s, n.end - 1, unitEnd)));
/** From here up nobody counts verses with native numbers, so "스물여덟 절" is verse 28. */
const TOO_MANY_TO_COUNT = 10;

const startsWith = (s: string, i: number, words: string[]) => words.find((w) => s.startsWith(w, i));
/** Where the words matched by a sticky pattern at i end. */
function skip(s: string, i: number, pattern: RegExp): number {
  pattern.lastIndex = i;
  return pattern.test(s) ? pattern.lastIndex : i;
}
/** What pastors say between the book and the chapter: "로마서 말씀입니다 8장", "시편 제 23편". */
const AFTER_BOOK =
  /(?:에서|에는|에|의|은|는|을|를|제(?!사장)|말씀|본문|성경|입니다|이고요|음|어|책|이제|저기|한번|바로|그리고|여러분|오늘|우리|다같이|함께|같이|먼저|보시면|보면|펴시고|펴서|(?:펴|찾아)주(?:시고|시기바랍니다|시길바랍니다|세요|십시오)|(?:보|읽|봉독하)겠습니다|보시겠습니다)*/y;
/** And between the chapter and the verse: "8장 말씀 28절", "8장에 보시면 28절". */
const AFTER_CHAPTER = /(?:에서|에는|에|의|제|말씀|중에|가운데|보시면|보면|나오는|있는)*/y;

const RANGE_SYMBOLS = ['~', '-', '–', '—'];
const RANGE = ['에서부터', '부터', '에서', '내지', ...RANGE_SYMBOLS];
const LIST = ['그리고', '하고', '과', '와'];

const span = (sc: Scan, a: number, b: number) => ({ startMs: sc.at[a]!.startMs, endMs: sc.at[b - 1]!.endMs, heardAs: sc.s.slice(a, b) });

type VerseTail = { verseEnd: number | null; end: number; wait: boolean };

/**
 * After "N절" (or N:M): an optional range "부터 18절 까지" / "-18", or the next verse "과 17절". Returns the end
 * verse and where the match ends, or wait=true when the speaker has started a range and not finished it yet.
 */
function readRange(sc: Scan, i: number, start: number): VerseTail {
  const { s } = sc;
  const none = { verseEnd: null, end: i, wait: false };
  const stillTalking = (k: number) => k >= s.length && !sc.closed[k - 1];
  const from = s.startsWith('말씀', i) ? i + 2 : i;
  const conn = startsWith(s, from, RANGE);
  if (!conn) return readNextVerses(sc, i, start);
  let j = from + conn.length;
  while (s.startsWith(conn, j)) j += conn.length; // "부터 부터"
  const n = readNum(sc, j);
  if (!n) return { ...none, wait: stillTalking(j) };
  let k = n.end;
  if (s[k] === '장' || s[k] === '편') {
    // "3장 16절부터 4장 2절까지" runs into another chapter: show where it starts, and don't read 4 as a verse.
    const v = readNum(sc, k + 1);
    if (!v) return { ...none, end: k + 1, wait: stillTalking(k + 1) };
    k = v.end;
    if (s[k] === '절') k += 1;
    if (s.startsWith('까지', k)) k += 2;
    return { ...none, end: k };
  }
  const unitAt = k;
  const hasJeol = isVerseUnit(sc, k);
  if (hasJeol) k += 1;
  if (s.startsWith('말씀까지', k)) k += 2;
  // "28절부터 28절부터 30절까지"
  if (hasJeol && n.value === start && startsWith(s, k, RANGE)) return readRange(sc, k, start);
  const hasUntil = s.startsWith('까지', k);
  if (hasUntil) k += 2;
  if (n.native && hasJeol && !hasUntil) {
    // "28절부터 세 절" is three verses, not up to verse 3: show the first unless 까지 follows.
    return { ...none, end: unitAt + 1, wait: stillTalking(k) };
  }
  if (!hasJeol && !hasUntil && !(n.digits && RANGE_SYMBOLS.includes(conn))) {
    // "1절에서 3가지를" is not a range. "16절부터 18" is one, once the speaker has stopped there.
    if (stillTalking(k)) return { ...none, wait: true };
    if (!n.digits || k < s.length) return none;
  }
  return { verseEnd: n.value, end: k, wait: false };
}

/** "16절 17절", "16절과 17절": each following verse, as long as they run on by one. */
function readNextVerses(sc: Scan, i: number, start: number): VerseTail {
  let last = start;
  let end = i;
  for (;;) {
    const conn = startsWith(sc.s, end, LIST) ?? '';
    const j = end + conn.length;
    if (conn && j >= sc.s.length && !sc.closed[j - 1]) return { verseEnd: null, end: i, wait: true };
    const n = readNum(sc, j);
    if (!n || n.value !== last + 1 || !isVerseUnit(sc, n.end)) break;
    last = n.value;
    end = n.end + 1;
  }
  return { verseEnd: last > start ? last : null, end, wait: false };
}

/** native: the first verse was a native number. */
type Verses = { start: number; end: number | null; stop: number; wait: boolean; native: boolean };

/** "16절", "3 4절" (verses 3 and 4), and any range after it. */
function readVerses(sc: Scan, i: number): Verses | null {
  const n = readNum(sc, i);
  if (!n) return null;
  let last = n;
  if (!isVerseUnit(sc, n.end)) {
    const next = readNum(sc, n.end);
    if (!next || next.value !== n.value + 1 || !isVerseUnit(sc, next.end)) return null;
    last = next;
  }
  if (isCounted(sc, last, last.end + 1)) return null;
  const r = readRange(sc, last.end + 1, last.value);
  return { start: n.value, end: r.verseEnd ?? (last === n ? null : last.value), stop: r.end, wait: r.wait, native: n.native };
}

const valid = (ref: VerseRef, bible: Counts) =>
  ref.chapter >= 1 &&
  ref.chapter <= bible.chapters(ref.book) &&
  ref.verseStart >= 1 &&
  ref.verseEnd >= ref.verseStart &&
  ref.verseEnd <= bible.verses(ref.book, ref.chapter);

/** native: the chapter was a native number. count: the verse may be a number of verses ("8장에서 세 절"). */
type ChapterVerse = { chapter: number; psalm: boolean; verse: Verses | null; stop: number; native: boolean; count: boolean };

/** Chapter and verse after a book name (or alone, in context). */
function readChapterVerse(sc: Scan, i: number, typedOnly: boolean, afterBook = false): ChapterVerse | null {
  const ch = readNum(sc, i);
  if (!ch) return null;
  if (typedOnly && !ch.digits) return null;
  let j = ch.end;
  if (sc.s[j] === ':') {
    if (!ch.digits) return null;
    const v = readNum(sc, j + 1);
    if (!v || !v.digits) return null;
    let k = v.end;
    if (sc.s.startsWith('절', k)) k += 1;
    const r = readRange(sc, k, v.value);
    return { chapter: ch.value, psalm: false, verse: { start: v.value, end: r.verseEnd, stop: r.end, wait: r.wait, native: false }, stop: r.end, native: false, count: false };
  }
  if (typedOnly) return null;
  const unit = startsWith(sc.s, j, ['장', '편']);
  if (!unit) return null;
  j += unit.length;
  if (ch.native && (isCounted(sc, ch, j) || (unit === '장' && j < sc.s.length && !sc.first[j] && NOT_A_CHAPTER.includes(sc.s[j]!)))) return null;
  const at = skip(sc.s, j, AFTER_CHAPTER);
  let verse = readVerses(sc, at);
  if (!verse && afterBook) {
    // "갈라디아서 2장 3" and a pause: the 절 was swallowed.
    const v = readNum(sc, at);
    if (v?.digits && v.end >= sc.s.length && sc.closed[v.end - 1]) verse = { start: v.value, end: null, stop: v.end, wait: false, native: false };
  }
  // No verse: "3장" alone, or "3장 16" still being spoken (no 절 yet).
  const count = !!verse?.native && !ch.native && verse.start < TOO_MANY_TO_COUNT && (at > j || verse.start === 1);
  return { chapter: ch.value, psalm: unit === '편', verse, stop: verse?.stop ?? j, native: ch.native, count };
}

/**
 * Without a book name, a number must stand on its own: digits not inside a longer number, or a spelled-out
 * number that starts a word. After 제 it needs two syllables: 제사장 is a priest, not chapter 4.
 */
function numberStartsHere(sc: Scan, i: number): boolean {
  const c = sc.s[i]!;
  if (/\d/.test(c)) return i === 0 || !/[\d십백]/.test(sc.s[i - 1]!);
  if (sc.first[i]! && nativeKorean(sc.s, i)) return true;
  if (!SINO.includes(c)) return false;
  return sc.first[i]! || (sc.s[i - 1] === '제' && sc.first[i - 1]! && SINO.includes(sc.s[i + 1] ?? ' '));
}

/** "이 장" and "이 절" nearly always mean "this chapter" and "this verse", not 2; "이 편" is "this side". */
const meansThis = (sc: Scan, i: number) => sc.s[i] === '이' && /[장편절]/.test(sc.s[i + 1] ?? '');

/**
 * One-syllable numbers that make an everyday word when written together with 절: 구절 (passage), 일절 (at all),
 * 사절 (refusal). "십육절" and "삼절" are safe, and so is "구 절" written apart.
 */
function isEverydayWord(sc: Scan, i: number): boolean {
  return '일사구백'.includes(sc.s[i]!) && sc.s[i + 1] === '절' && !sc.first[i + 1];
}

/** "사장" (company president) and "이편" (this side): one syllable written together with 장 or 편. */
const isChapterLikeWord = (sc: Scan, i: number) => SINO.includes(sc.s[i]!) && /[장편]/.test(sc.s[i + 1] ?? '') && !sc.first[i + 1];

/** Things counted with 장 (sheets): "사진 3장". */
const SHEETS = /(종이|사진|그림|카드|슬라이드|티켓|수건|지폐)$/;
/**
 * "갈라디아서 사도 바울이 쓴 편지 2장 3절": this many syllables or fewer after the book, a chapter belongs to it.
 * Further on the operator decides.
 */
const NEAR_BOOK_SYLLABLES = 10;
/** "에스겔서에 나오는 것처럼 3장 5절": the chapter may be in the book being read, not the one compared. */
const COMPARED = /처럼|듯이|마찬가지/;
/** What follows a chapter that the pastor turns to: "9장을 보면", "9장입니다". */
const TURNS_TO_CHAPTER = /(?:에|을|를|은|말씀|입니다|으로|보|펴|읽)/y;
/**
 * After a book name, words that turn to that book: "로마서로 가겠습니다", "로마서를 펴 주시기", "로마서 말씀입니다".
 * Quoting it in passing ("로마서에서 바울이 말한 것처럼") is left out, because the next "17절" is still in the first book.
 */
const TURN = '(?:입니다|이고요|으?로(?:가|넘어|옮|들어|돌아)|(?:을|를)?(?:다같이|함께|같이|우리)?(?:펴|찾|보(?!내|낸|냈)|읽(?!은|던|었)|봉독))';
const TURNS_TO_BOOK = new RegExp(`(?:말씀|본문)?${TURN}`, 'y');
/** Names that are also people need more: "요나를 보면" is about the man. */
const TURNS_TO_NAME = new RegExp(`(?:말씀|본문)${TURN}|으?로(?:가|넘어|옮)`, 'y');
/** The name can also be the last thing said before a pause: "이번에는 로마서". */
const LAST_WORDS = /(?:말씀|본문)?(?:을|를|로)?/y;

const HYMN = /찬송가?제?$/;

const ENDINGS = '(로|요|입니다|이요|말씀입니다|(을|를|도|은)?(같이|함께)?(보|읽|보시|읽으시)겠습니다|(을|를|도|은)?(같이|함께)?(봅시다|읽읍시다))?';
const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A whole-segment pattern for the Korean phrases of a command, allowing a polite ending ("다음 절이요"). */
function navPattern(list: string[]): RegExp | null {
  const ps = list.filter(isKorean).map(compactKorean).filter(Boolean).map(escape);
  return ps.length ? new RegExp(`^(${ps.join('|')})${ENDINGS}$`) : null;
}

export function parse(window: TranscriptWindow, ctx: ParserContext, bible: Counts): Intent[] {
  const sc = compact(window);
  const out: Intent[] = [];
  const s = sc.s;

  // Navigation only as a whole paused segment ("다음 절"), never inside a sentence.
  const bySegment = new Map<number, { text: string; a: number; b: number }>();
  for (let i = 0; i < s.length; i++) {
    const seg = sc.at[i]!.segment ?? 0;
    const e = bySegment.get(seg);
    if (e) {
      e.text += s[i];
      e.b = i + 1;
    } else bySegment.set(seg, { text: s[i]!, a: i, b: i + 1 });
  }
  const commands = ctx.commands ?? DEFAULT_COMMANDS;
  const NEXT = navPattern(commands.nextVerse);
  const PREV = navPattern(commands.previousVerse);
  const navAt = new Map<number, Intent>();
  for (const { text, a, b } of bySegment.values()) {
    if (!sc.closed[b - 1]) continue;
    const action = NEXT?.test(text) ? 'next' : PREV?.test(text) ? 'previous' : null;
    if (action) navAt.set(a, { kind: 'navigate', action, ...span(sc, a, b) });
  }

  // The chapter being read, kept up to date within the window: "로마서 8장 … 28절" in one breath.
  let cur: { book: number | null; chapter: number | null; low: boolean } = { book: ctx.book, chapter: ctx.chapter, low: !!ctx.low };
  /** A book named without a chapter yet: "로마서를 펴겠습니다 … 8장 28절". */
  let mentioned: { name: Name; end: number } | null = null;
  /** After 찬송가 (hymnal), 장 and 절 are a hymn number and its verses. */
  let hymn = false;

  /** The book just mentioned. A name that is also a person ("다니엘") counts only close by, and is never sure. */
  const mentionedBook = (at: number): HeardBook | null => {
    if (!mentioned) return null;
    const near = at - mentioned.end <= NEAR_BOOK_SYLLABLES;
    const onlyABook = isOnlyABook(mentioned.name);
    return near || onlyABook ? { book: mentioned.name.book, sure: near && onlyABook && !COMPARED.test(s.slice(mentioned.end, at)) } : null;
  };
  /** True if a..b is all that was said between two pauses, give or take a polite ending. */
  const saidAlone = (a: number, b: number) =>
    (a === 0 || sc.closed[a - 1]!) && sc.first[a]! && sc.closed[b - 1]! && /^(말씀)?(요|이요|입니다)?$/.test(bySegment.get(sc.at[a]!.segment ?? 0)!.text.slice(b - a));
  const refOf = (book: number, chapter: number, v: Verses): VerseRef => ({ book, chapter, verseStart: v.start, verseEnd: v.end ?? v.start });
  const toChapter = (book: number, chapter: number, confidence: Confidence, a: number, b: number) => {
    if (chapter < 1 || chapter > bible.chapters(book)) return;
    out.push({ kind: 'context', book, chapter, confidence, ...span(sc, a, b) });
    cur = { book, chapter, low: confidence === 'low' };
  };
  const toBook = (book: number | null, a: number, b: number) => {
    const chapter = book !== null && SINGLE_CHAPTER_BOOKS.has(book) ? 1 : null;
    out.push({ kind: 'context', book, chapter, confidence: 'high', ...span(sc, a, b) });
    cur = { book, chapter, low: false };
  };
  const toReference = (ref: VerseRef, confidence: Confidence, a: number, b: number) => {
    if (!valid(ref, bible)) return;
    out.push({ kind: 'reference', ref, confidence, ...span(sc, a, b) });
    cur = { book: ref.book, chapter: ref.chapter, low: confidence === 'low' };
  };
  const toVerse = (ref: VerseRef, a: number, b: number, unsure = false) => {
    if (!valid(ref, bible)) return;
    out.push({ kind: 'verseInContext', ...ref, confidence: cur.low || unsure ? 'low' : 'high', ...span(sc, a, b) });
    cur = { ...cur, chapter: ref.chapter };
  };

  let i = 0;
  while (i < s.length) {
    const nav = navAt.get(i);
    if (nav) {
      out.push(nav);
      i += (nav as { heardAs?: string }).heardAs?.length ?? 1;
      continue;
    }
    if (s.startsWith('찬송가', i)) {
      hymn = true;
      i += 3;
      continue;
    }

    // Book name followed by chapter (and verse).
    const name = nameAt(s, sc.folded, i, sc.first[i]!);
    if (name) {
      const after = i + name.text.length;
      const cv = readChapterVerse(sc, name.abbrev ? after : skip(s, after, AFTER_BOOK), name.abbrev, true);
      if (cv) {
        if (cv.verse?.wait) break; // "16절부터" and still talking: wait for the end of the range
        if (cv.verse) toReference(refOf(name.book, cv.chapter, cv.verse), cv.count ? 'low' : 'high', i, cv.stop);
        else if (!name.abbrev) toChapter(name.book, cv.chapter, cv.native && cv.chapter === 1 ? 'low' : 'high', i, cv.stop); // "로마서 한 장" may be one chapter
        mentioned = null;
        hymn = false;
        i = cv.stop;
        continue;
      }
      if (!name.abbrev) {
        // A number that makes no chapter ("갈라디아서 2정 3절") still belongs to this book, not to the last one.
        const sure = isOnlyABook(name);
        const last = skip(s, after, LAST_WORDS);
        const pausedAfter = sure && last >= s.length && sc.closed[last - 1]!;
        if (pausedAfter || skip(s, after, sure ? TURNS_TO_BOOK : TURNS_TO_NAME) > after || (sure && readNum(sc, skip(s, after, AFTER_BOOK))?.digits)) {
          toBook(name.book, i, after);
          mentioned = null;
          hymn = false;
        } else if (sure) {
          mentioned = { name, end: after };
          hymn = false;
        } else {
          mentioned = { name, end: after };
        }
        i = after;
        continue;
      }
    }

    if (!numberStartsHere(sc, i)) {
      i++;
      continue;
    }

    // No book: "3장 16절" in the book last spoken, unless the words before it say otherwise.
    const cv = readChapterVerse(sc, i, false);
    if (cv) {
      if (hymn || HYMN.test(s.slice(0, i))) {
        hymn = true;
        i = cv.stop;
        continue;
      }
      if (cv.verse?.wait) break;
      if (!cv.verse && (meansThis(sc, i) || isChapterLikeWord(sc, i))) {
        i = cv.stop;
        continue;
      }
      if (!cv.verse && cv.native && cv.chapter < TOO_MANY_TO_COUNT && !saidAlone(i, cv.stop)) {
        i = cv.stop; // "오늘은 두 장을 읽고"
        continue;
      }
      const heard = bookHeardBefore(s, sc.first, i);
      const guess = (book: number | undefined): HeardBook | null => (book === undefined ? null : { book, sure: false });
      const other = heard ?? mentionedBook(i) ?? guess(cv.psalm && cur.book !== PSALMS ? PSALMS : undefined);
      if (other === 'unclear') {
        // A book was named, but not one we can tell: its verses must not be looked up in the last book.
        toBook(null, i, cv.stop);
      } else if (other !== null && other.book !== cur.book) {
        const confidence = other.sure && !cv.count ? 'high' : 'low';
        if (cv.verse) toReference(refOf(other.book, cv.chapter, cv.verse), confidence, i, cv.stop);
        else toChapter(other.book, cv.chapter, confidence, i, cv.stop);
      } else if (cur.book !== null && (!meansThis(sc, i) || (cv.verse && cv.chapter === cur.chapter))) {
        if (cv.verse) toVerse(refOf(cur.book, cv.chapter, cv.verse), i, cv.stop, cv.count);
        else if (cv.chapter !== cur.chapter && !SHEETS.test(s.slice(0, i))) {
          // "9장을 보면 … 3절": 3 is no longer in chapter 8, but 장 alone is too weak to be sure it is in 9,
          // unless the pastor has just turned to a new book.
          const ended = cv.stop >= s.length && sc.closed[cv.stop - 1]!;
          if (ended || skip(s, cv.stop, TURNS_TO_CHAPTER) > cv.stop) toChapter(cur.book, cv.chapter, cur.chapter === null && !cur.low ? 'high' : 'low', i, cv.stop);
        }
      }
      i = cv.stop;
      continue;
    }

    // "16절" in the chapter last spoken.
    const v = readVerses(sc, i);
    if (v) {
      const named = mentionedBook(i);
      if (named?.sure && named.book !== cur.book) {
        // "갈라디아서 …장 3절" with a chapter we could not read: verse 3 is not in the last book.
        toBook(named.book, i, v.stop);
        mentioned = null;
      }
      const alone = saidAlone(i, v.stop);
      // "두 절을 읽겠습니다" is two verses.
      const count = v.native && v.start < TOO_MANY_TO_COUNT;
      if (hymn || cur.book === null || cur.chapter === null || (count && v.start <= 2 && !alone)) {
        i = v.stop;
        continue;
      }
      if (v.wait) break;
      const single = v.end === null;
      // "18절까지" alone is the end of a range whose start is already on screen (see the controller).
      const onlyAnEnd = single && /^(말씀)?까지/.test(s.slice(v.stop));
      if (!onlyAnEnd && !(single && (meansThis(sc, i) || isEverydayWord(sc, i)))) toVerse(refOf(cur.book, cur.chapter, v), i, v.stop, count && (!alone || v.start === 1));
      i = v.stop;
      continue;
    }
    i++;
  }
  return out;
}

/** Splits typed text into tokens (Korean has no special rules here: the parser joins them anyway). */
export function tokensFromText(text: string): Token[] {
  const parts = text.split(/\s+/).filter(Boolean);
  return parts.map((w, i) => ({ text: w, startMs: i * 100, endMs: i * 100 + 90, final: true, segment: 0, segmentClosed: true, segmentSize: parts.length }));
}
