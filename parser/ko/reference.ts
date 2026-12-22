// Korean references: "요한복음 3장 16절", "요한복음 삼 장 십육 절", "시편 23편 1절", "3장 16절부터 18절까지",
// "16절" in the chapter last spoken, "다음 절" / "이전 절", and the typed forms "요 3:16" and "요한복음 3:16-18".
//
// Korean speech engines space words unpredictably ("요한 복음", "3 장"), so the window is joined into one string
// without spaces and scanned; every character keeps a link to its token for timings.
// A spoken reference needs 장/편 and 절 (or a colon when typed), which keeps ordinary sentences out.

import { BOOKS } from '../shared/books';
import { DEFAULT_COMMANDS, compactKorean, isKorean } from '../shared/commands';
import type { Counts, Intent, ParserContext, Token, TranscriptWindow, VerseRef } from '../shared/types';

/** Extra names: spoken variants and the standard abbreviations (abbreviations only with digits, as typed). */
const SPOKEN_ALIASES: [string, number][] = [
  ['요한1서', 62], ['요한2서', 63], ['요한3서', 64], ['계시록', 66], ['애가', 25], ['아가서', 22], ['룻', 8], ['욥', 18],
  ['시편', 19], ['사무엘상서', 9], ['사무엘하서', 10], ['열왕기상서', 11], ['열왕기하서', 12], ['역대상서', 13], ['역대하서', 14],
];
const ABBREVIATIONS: [string, number][] = [
  ['창', 1], ['출', 2], ['레', 3], ['민', 4], ['신', 5], ['수', 6], ['삿', 7], ['룻', 8], ['삼상', 9], ['삼하', 10], ['왕상', 11],
  ['왕하', 12], ['대상', 13], ['대하', 14], ['스', 15], ['느', 16], ['에', 17], ['욥', 18], ['시', 19], ['잠', 20], ['전', 21],
  ['아', 22], ['사', 23], ['렘', 24], ['애', 25], ['겔', 26], ['단', 27], ['호', 28], ['욜', 29], ['암', 30], ['옵', 31], ['욘', 32],
  ['미', 33], ['나', 34], ['합', 35], ['습', 36], ['학', 37], ['슥', 38], ['말', 39], ['마', 40], ['막', 41], ['눅', 42], ['요', 43],
  ['행', 44], ['롬', 45], ['고전', 46], ['고후', 47], ['갈', 48], ['엡', 49], ['빌', 50], ['골', 51], ['살전', 52], ['살후', 53],
  ['딤전', 54], ['딤후', 55], ['딛', 56], ['몬', 57], ['히', 58], ['약', 59], ['벧전', 60], ['벧후', 61], ['요일', 62], ['요이', 63],
  ['요삼', 64], ['유', 65], ['계', 66],
];

type Name = { text: string; book: number; abbrev: boolean };
const NAMES: Name[] = [
  ...BOOKS.map((b) => ({ text: b.ko, book: b.id, abbrev: false })),
  ...SPOKEN_ALIASES.map(([text, book]) => ({ text, book, abbrev: false })),
  ...ABBREVIATIONS.map(([text, book]) => ({ text, book, abbrev: true })),
].sort((a, b) => b.text.length - a.text.length); // longest first: 요한일서 before 요한, 요한복음 before 요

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

type Num = { value: number; end: number; digits: boolean };

/** A number at i: ASCII digits, or a Sino-Korean run that the caller requires to be followed by a unit. */
function readNum(s: string, i: number): Num | null {
  const d = /^\d+/.exec(s.slice(i));
  if (d) return { value: parseInt(d[0], 10), end: i + d[0].length, digits: true };
  let j = i;
  while (j < s.length && SINO.includes(s[j]!)) j++;
  // Try the longest run first, then shorter ones ("삼장" = 3 + 장; "이사야" never gets here as a number).
  for (let k = j; k > i; k--) {
    const v = sinoKorean(s.slice(i, k));
    if (v !== null && v > 0) return { value: v, end: k, digits: false };
  }
  return null;
}

const startsWith = (s: string, i: number, words: string[]) => words.find((w) => s.startsWith(w, i));
const RANGE = ['에서부터', '부터', '에서', '내지', '~', '-', '–', '—'];

type Scan = { s: string; at: Token[]; closed: boolean[]; first: boolean[] };

function compact(window: TranscriptWindow): Scan {
  let s = '';
  const at: Token[] = [];
  const closed: boolean[] = [];
  const first: boolean[] = [];
  for (const t of window) {
    const text = t.text.replace(/[\s.,!?·'"“”‘’()]/g, '');
    let k = 0;
    for (const ch of text) {
      s += ch;
      at.push(t);
      closed.push(!!t.segmentClosed);
      first.push(k++ === 0);
    }
  }
  return { s, at, closed, first };
}

const span = (sc: Scan, a: number, b: number) => ({ startMs: sc.at[a]!.startMs, endMs: sc.at[b - 1]!.endMs, heardAs: sc.s.slice(a, b) });

/**
 * After "N절" (or N:M): an optional range "부터 18절 까지" / "-18". Returns the end verse and where the match ends,
 * or wait=true when the range connector is the last thing heard and the speaker has not paused yet.
 */
function readRange(sc: Scan, i: number): { verseEnd: number | null; end: number; wait: boolean } {
  const conn = startsWith(sc.s, i, RANGE);
  if (!conn) return { verseEnd: null, end: i, wait: false };
  const j = i + conn.length;
  const n = readNum(sc.s, j);
  if (!n) return { verseEnd: null, end: i, wait: j >= sc.s.length && !sc.closed[j - 1] };
  let k = n.end;
  const hasJeol = sc.s.startsWith('절', k);
  if (hasJeol) k += 1;
  if (!n.digits && !hasJeol) return { verseEnd: null, end: i, wait: false };
  if (sc.s.startsWith('까지', k)) k += 2;
  return { verseEnd: n.value, end: k, wait: false };
}

const valid = (ref: VerseRef, bible: Counts) =>
  ref.chapter >= 1 &&
  ref.chapter <= bible.chapters(ref.book) &&
  ref.verseStart >= 1 &&
  ref.verseEnd >= ref.verseStart &&
  ref.verseEnd <= bible.verses(ref.book, ref.chapter);

/** Chapter and verse after a book name (or alone, in context). */
function readChapterVerse(
  sc: Scan,
  i: number,
  typedOnly: boolean,
): { chapter: number; verse: { start: number; end: number | null; stop: number; wait: boolean } | null; stop: number } | null {
  const ch = readNum(sc.s, i);
  if (!ch) return null;
  if (typedOnly && !ch.digits) return null;
  let j = ch.end;
  if (sc.s[j] === ':') {
    if (!ch.digits) return null;
    const v = readNum(sc.s, j + 1);
    if (!v || !v.digits) return null;
    let k = v.end;
    if (sc.s.startsWith('절', k)) k += 1;
    const r = readRange(sc, k);
    return { chapter: ch.value, verse: { start: v.value, end: r.verseEnd, stop: r.end, wait: r.wait }, stop: r.end };
  }
  if (typedOnly) return null;
  const unit = startsWith(sc.s, j, ['장', '편']);
  if (!unit) return null;
  j += unit.length;
  const v = readNum(sc.s, j);
  if (!v || !sc.s.startsWith('절', v.end)) {
    // "3장" alone, or "3장 16" still being spoken (no 절 yet): chapter only.
    return { chapter: ch.value, verse: null, stop: j };
  }
  const r = readRange(sc, v.end + 1);
  return { chapter: ch.value, verse: { start: v.value, end: r.verseEnd, stop: r.end, wait: r.wait }, stop: r.end };
}

/**
 * Without a book name, a number must stand on its own: digits not inside a longer number, or a spelled-out
 * number that is a separate word, so "이 구절" (this passage) is not read as verse 9 and "사장" not as chapter 4.
 */
function numberStartsHere(sc: Scan, i: number): boolean {
  const c = sc.s[i]!;
  if (/\d/.test(c)) return i === 0 || !/\d/.test(sc.s[i - 1]!);
  if (!SINO.includes(c) || !sc.first[i]) return false;
  const n = readNum(sc.s, i);
  return !!n && (n.end >= sc.s.length || sc.at[n.end] !== sc.at[n.end - 1]);
}

const ENDINGS = '(로|요|입니다|이요)?';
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

  let i = 0;
  while (i < s.length) {
    const nav = navAt.get(i);
    if (nav) {
      out.push(nav);
      i += (nav as { heardAs?: string }).heardAs?.length ?? 1;
      continue;
    }
    // Book name followed by chapter (and verse).
    const name = NAMES.find((n) => s.startsWith(n.text, i));
    if (name) {
      const cv = readChapterVerse(sc, i + name.text.length, name.abbrev);
      if (cv) {
        if (cv.verse) {
          if (cv.verse.wait) break; // "16절부터" and still talking: wait for the end of the range
          const ref = { book: name.book, chapter: cv.chapter, verseStart: cv.verse.start, verseEnd: cv.verse.end ?? cv.verse.start };
          if (valid(ref, bible)) out.push({ kind: 'reference', ref, confidence: 'high', ...span(sc, i, cv.stop) });
        } else if (!name.abbrev && cv.chapter <= bible.chapters(name.book)) {
          out.push({ kind: 'context', book: name.book, chapter: cv.chapter, confidence: 'high', ...span(sc, i, cv.stop) });
        }
        i = cv.stop;
        continue;
      }
      if (!name.abbrev) {
        i += name.text.length;
        continue;
      }
    }
    // No book: "3장 16절" or "16절" in the book or chapter last spoken.
    if (ctx.book !== null && numberStartsHere(sc, i)) {
      const withChapter = readChapterVerse(sc, i, false);
      if (withChapter?.verse) {
        if (withChapter.verse.wait) break;
        const ref = { book: ctx.book, chapter: withChapter.chapter, verseStart: withChapter.verse.start, verseEnd: withChapter.verse.end ?? withChapter.verse.start };
        if (valid(ref, bible)) {
          out.push({ kind: 'verseInContext', ...ref, confidence: ctx.low ? 'low' : 'high', ...span(sc, i, withChapter.stop) });
        }
        i = withChapter.stop;
        continue;
      }
      if (ctx.chapter !== null && !withChapter) {
        const v = readNum(s, i);
        if (v && s.startsWith('절', v.end)) {
          const r = readRange(sc, v.end + 1);
          if (r.wait) break;
          const ref = { book: ctx.book, chapter: ctx.chapter, verseStart: v.value, verseEnd: r.verseEnd ?? v.value };
          if (valid(ref, bible)) out.push({ kind: 'verseInContext', ...ref, confidence: ctx.low ? 'low' : 'high', ...span(sc, i, r.end) });
          i = r.end;
          continue;
        }
      }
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
