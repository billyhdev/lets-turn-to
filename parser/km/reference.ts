// Khmer references: "យ៉ូហាន ជំពូក ៣ ខ ១៦", "យ៉ូហាន ជំពូកទីបី ខទីដប់ប្រាំមួយ", "ខ ១៦ ដល់ ខ ១៨", "ខ ១៧" in the
// chapter last spoken, "កូរិនថូសទី១" or "១ កូរិនថូស", and the typed form "យ៉ូហាន ៣:១៦-១៨".
//
// Khmer is written without spaces between words, and speech engines split it unpredictably, so the window is
// joined into one string and scanned; every character keeps a link to its token for timings.
//
// Unlike Korean, the unit comes before the number (ខ ១៦, "verse 16"), so nothing marks where a number ends:
// "ខម្ភៃ" (20) may still become "ខម្ភៃប្រាំ" (25). A number at the very end of what has been heard is
// therefore held back until the speaker pauses or says something else.

import { BOOKS, SINGLE_CHAPTER_BOOKS, isValidRef } from '../shared/books';
import type { Confidence, Counts, Intent, ParserContext, Token, TranscriptWindow } from '../shared/types';
import { normaliseKhmer, spokenNumber } from './text';

/** Books in a numbered set, by their name without the number: "១ កូរិនថូស" and "កូរិនថូសទី១". */
type Name = { text: string; book: number | null; numbered: number[] };

/** Names in the older Khmer Bible (1954), which many churches still say, and longer spoken forms. */
const ALIASES: [string, number][] = [
  ['ចោទិយកថា', 5], ['អេសធើរ', 17], ['ទំនុកដំកើង', 19], ['បទចំរៀងសាឡូម៉ូន', 22], ['ណាហ៊ុម', 34], ['ហាបាគុក', 35],
  ['កិច្ចការរបស់សាវ័ក', 44], ['ហេព្រើរ', 58], ['វិវរណះ', 66], ['វិវរណ', 66],
];
const NUMBERED_ALIASES: [string, number[]][] = [['ថែស្សាឡូនីច', [52, 53]]];

function buildNames(): Name[] {
  const byText = new Map<string, Name>();
  const entry = (raw: string): Name => {
    const text = normaliseKhmer(raw).replace(/\s/g, '');
    const found = byText.get(text) ?? { text, book: null, numbered: [] };
    byText.set(text, found);
    return found;
  };
  for (const b of BOOKS) {
    const m = /^([123]) (.+)$/.exec(normaliseKhmer(b.km));
    if (m) entry(m[2]!).numbered[Number(m[1]) - 1] = b.id;
    else entry(b.km).book = b.id;
  }
  for (const [text, id] of ALIASES) entry(text).book = id;
  for (const [text, ids] of NUMBERED_ALIASES) entry(text).numbered = ids;
  return [...byText.values()].sort((a, b) => b.text.length - a.text.length); // longest first
}
const NAMES = buildNames();

const CHAPTER = 'ជំពូក';
const VERSE = 'ខ';
const ORDINAL = 'ទី';
const RANGE = ['រហូតដល់', 'ដល់', '-', '–', '—', '~'];
/** Vowel signs, subscripts and other marks: a letter followed by one is not the end of a word. */
const MARK = /[\u17b4-\u17d3]/;

type Scan = { s: string; at: Token[]; first: boolean[] };

function compact(window: TranscriptWindow): Scan {
  let s = '';
  const at: Token[] = [];
  const first: boolean[] = [];
  for (const t of window) {
    const text = normaliseKhmer(t.text).replace(/[\s.,!?·'"“”‘’()។៕]/g, '');
    for (let k = 0; k < text.length; k++) {
      s += text[k];
      at.push(t);
      first.push(k === 0);
    }
  }
  return { s, at, first };
}

const span = (sc: Scan, a: number, b: number) => ({ startMs: sc.at[a]!.startMs, endMs: sc.at[b - 1]!.endMs, heardAs: sc.s.slice(a, b) });

/** sure: false when a spelled-out number runs straight into more letters, so it may be part of another word. */
type Num = { value: number; end: number; sure: boolean; wait: boolean };

const wordEnds = (sc: Scan, i: number) => i >= sc.s.length || sc.first[i]!;

function readNum(sc: Scan, i: number): Num | null {
  const wait = (end: number) => end >= sc.s.length && !sc.at[end - 1]!.segmentClosed;
  let j = i;
  // Digits stay within one token, so "ទី១ ១៣" is 1 and 13, not 113.
  while (j < sc.s.length && /\d/.test(sc.s[j]!) && sc.at[j] === sc.at[i]) j++;
  if (j > i) return { value: parseInt(sc.s.slice(i, j), 10), end: j, sure: true, wait: wait(j) };
  const n = spokenNumber(sc.s, i);
  if (!n || (n.end < sc.s.length && MARK.test(sc.s[n.end]!))) return null;
  const sure = wordEnds(sc, n.end) || [CHAPTER, VERSE, ...RANGE].some((w) => sc.s.startsWith(w, n.end));
  return { ...n, sure, wait: wait(n.end) };
}

const skip = (sc: Scan, i: number, word: string) => (sc.s.startsWith(word, i) ? i + word.length : i);

type Verses = { start: number; end: number; stop: number; sure: boolean; wait: boolean };

/** At the first verse number: "១៦", "១៦ ដល់ ១៨", "១៦ ដល់ ខទី ១៨", "១៦-១៨". */
function readVerses(sc: Scan, i: number): Verses | null {
  const a = readNum(sc, i);
  if (!a) return null;
  const single = { start: a.value, end: a.value, stop: a.end, sure: a.sure, wait: a.wait };
  const conn = RANGE.find((w) => sc.s.startsWith(w, a.end));
  if (!conn) return single;
  let j = a.end + conn.length;
  if (sc.s.startsWith(VERSE, j)) j = skip(sc, j + VERSE.length, ORDINAL);
  const b = readNum(sc, j);
  // "ដល់" is also an everyday word. Heard last, the end of the range may still be coming.
  if (!b) return { ...single, wait: j >= sc.s.length && !sc.at[j - 1]!.segmentClosed };
  return { start: a.value, end: b.value, stop: b.end, sure: a.sure && b.sure, wait: b.wait };
}

/** At "ខ": the verses after it. */
const readVerseUnit = (sc: Scan, i: number): Verses | null =>
  sc.s.startsWith(VERSE, i) ? readVerses(sc, skip(sc, i + VERSE.length, ORDINAL)) : null;

type ChapterVerse = { chapter: number; verses: Verses | null; stop: number; sure: boolean; wait: boolean };

/** Chapter and verse: "ជំពូក ៣ ខ ១៦". Without ជំពូក, only "៣ ខ ១៦" and "៣:១៦" count. */
function readChapterVerse(sc: Scan, i: number): ChapterVerse | null {
  const named = sc.s.startsWith(CHAPTER, i);
  const ch = readNum(sc, skip(sc, named ? i + CHAPTER.length : i, ORDINAL));
  if (!ch) return null;
  const verses = sc.s[ch.end] === ':' ? readVerses(sc, ch.end + 1) : readVerseUnit(sc, ch.end);
  if (verses) return { chapter: ch.value, verses, stop: verses.stop, sure: ch.sure && verses.sure, wait: verses.wait };
  return named ? { chapter: ch.value, verses: null, stop: ch.end, sure: ch.sure, wait: ch.wait } : null;
}

type Found = ChapterVerse & { book: number };

/** A book name at i with its chapter and verse. found is null for a name with nothing usable after it. */
function readBook(sc: Scan, i: number): { found: Found | null; stop: number } | null {
  // "១ កូរិនថូស": the number first, unless it belongs to a chapter or verse just before it.
  const before = sc.s.slice(0, i);
  // Spelled out it must start a word: the end of គម្ពីរ (Bible) reads as ពីរ (two), and "Bible, John" is not 2 John.
  const free = (sc.first[i] || /\d/.test(sc.s[i]!)) && !/\d$/.test(before) && ![CHAPTER, VERSE, ORDINAL].some((w) => before.endsWith(w));
  const lead = free ? readNum(sc, i) : null;
  const at = lead ? lead.end : i;
  const name = NAMES.find((n) => sc.s.startsWith(n.text, at));
  if (!name) return null;
  const j = at + name.text.length;

  if (lead) {
    const book = name.numbered[lead.value - 1];
    if (book === undefined) return null;
    const cv = readAfterBook(sc, j, book);
    return { found: cv && { ...cv, book }, stop: cv?.stop ?? j };
  }
  // "កូរិនថូសទី១ ជំពូក ១៣": the number after the name, and then a chapter of its own.
  const which = name.numbered.length ? readNum(sc, skip(sc, j, ORDINAL)) : null;
  const numberedBook = which ? name.numbered[which.value - 1] : undefined;
  if (which && numberedBook !== undefined) {
    const cv = readChapterVerse(sc, which.end);
    if (cv) return { found: { ...cv, book: numberedBook }, stop: cv.stop };
  }
  if (name.book === null) return { found: null, stop: j };
  const cv = readAfterBook(sc, j, name.book);
  if (!cv) return { found: null, stop: j };
  // "យ៉ូហានទី៣ ខ ៤" may be John chapter 3 or the third letter of John: let the operator decide.
  const unclear = name.numbered.length > 0 && sc.s.startsWith(ORDINAL, j);
  return { found: { ...cv, book: name.book, sure: cv.sure && !unclear }, stop: cv.stop };
}

/** Books with one chapter are often named without it: "យូដាស ខ ៥". */
function readAfterBook(sc: Scan, i: number, book: number): ChapterVerse | null {
  const cv = readChapterVerse(sc, i);
  if (cv || !SINGLE_CHAPTER_BOOKS.has(book)) return cv;
  const verses = readVerseUnit(sc, i);
  return verses && { chapter: 1, verses, stop: verses.stop, sure: verses.sure, wait: verses.wait };
}

export function parse(window: TranscriptWindow, ctx: ParserContext, bible: Counts): Intent[] {
  const sc = compact(window);
  const out: Intent[] = [];

  let i = 0;
  while (i < sc.s.length) {
    const named = readBook(sc, i);
    if (named) {
      const f = named.found;
      if (f?.wait) break; // the number may still grow
      if (f) {
        const confidence: Confidence = f.sure ? 'high' : 'low';
        if (f.verses) {
          const ref = { book: f.book, chapter: f.chapter, verseStart: f.verses.start, verseEnd: f.verses.end };
          if (isValidRef(ref, bible)) out.push({ kind: 'reference', ref, confidence, ...span(sc, i, f.stop) });
        } else if (f.chapter >= 1 && f.chapter <= bible.chapters(f.book)) {
          out.push({ kind: 'context', book: f.book, chapter: f.chapter, confidence, ...span(sc, i, f.stop) });
        }
      }
      i = named.stop;
      continue;
    }
    // No book: "ជំពូក ៣ ខ ១៦" or "ខ ១៦" in the book or chapter last spoken.
    const inBook = ctx.book !== null && sc.s.startsWith(CHAPTER, i) ? readChapterVerse(sc, i) : null;
    // ខ must start a word: "លេខ ១៧" is "number 17".
    const inChapter = ctx.book !== null && ctx.chapter !== null && sc.first[i] ? readVerseUnit(sc, i) : null;
    const verses = inBook?.verses ?? inChapter;
    if (inBook?.wait || verses?.wait) break;
    if (ctx.book !== null && verses) {
      const ref = { book: ctx.book, chapter: inBook?.chapter ?? ctx.chapter!, verseStart: verses.start, verseEnd: verses.end };
      const sure = !ctx.low && (inBook?.sure ?? verses.sure);
      if (isValidRef(ref, bible)) out.push({ kind: 'verseInContext', ...ref, confidence: sure ? 'high' : 'low', ...span(sc, i, verses.stop) });
      i = verses.stop;
      continue;
    }
    i++;
  }
  return out;
}

/** Splits typed text into tokens. Typed text is complete, so nothing waits for more. */
export function tokensFromText(text: string): Token[] {
  const parts = text.split(/\s+/).filter(Boolean);
  return parts.map((w, i) => ({ text: w, startMs: i * 100, endMs: i * 100 + 90, final: true, segment: 0, segmentClosed: true, segmentSize: parts.length }));
}
