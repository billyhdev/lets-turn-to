// English reference parser: transcript tokens + context -> intents.
// It never returns a reference it cannot validate against the counts, and
// anything ambiguous comes back as low confidence so it goes to the operator.

import type { Confidence, Counts, Intent, ParserContext, Token, VerseRef } from '../shared/types';
import { SINGLE_CHAPTER_BOOKS, isValidRef } from '../shared/books';
import { ONLY_A_BOOK } from './aliases';
import { type NTok, matchBook, normalise } from './normalise';
import { DEFAULT_COMMANDS, isKorean, phraseWords } from '../shared/commands';

const FILLERS = new Set(['the', 'of', 'at']);
const RANGE_WORDS = new Set(['through', 'to', 'thru']);
type Nav = { words: string[]; action: 'next' | 'previous' };

/**
 * English command phrases from the context (or the defaults), longest first. A one-word phrase counts only
 * as a whole paused segment ("next"), and one ending in "before" only at the end of a segment:
 * "the verse before us says" is not a command.
 */
function vocabulary(ctx: ParserContext) {
  const c = ctx.commands ?? DEFAULT_COMMANDS;
  const english = (list: string[]) => list.filter((p) => !isKorean(p)).map(phraseWords).filter((w) => w.length > 0);
  const byLength = <T extends { words: string[] }>(xs: T[]) => xs.sort((x, y) => y.words.length - x.words.length);
  const navs: Nav[] = [
    ...english(c.nextVerse).map((words) => ({ words, action: 'next' as const })),
    ...english(c.previousVerse).map((words) => ({ words, action: 'previous' as const })),
  ];
  const single = new Map<string, 'next' | 'previous'>();
  for (const n of navs) if (n.words.length === 1) single.set(n.words[0]!, n.action);
  const multi = navs.filter((n) => n.words.length > 1);
  return {
    corrections: english(c.correction).sort((x, y) => y.length - x.length),
    nav: byLength(multi.filter((n) => n.words[n.words.length - 1] !== 'before')),
    endOfSegmentNav: byLength(multi.filter((n) => n.words[n.words.length - 1] === 'before')),
    single,
  };
}

/**
 * Words before a chapter that ask for all of it: "all of psalm ninety eight", "the whole of romans eight",
 * "the entire chapter of john three". Longest first. "chapter" is left for the reference to read.
 */
const WHOLE_MARKERS: string[][] = [
  ['the', 'whole', 'chapter', 'of'],
  ['the', 'entire', 'chapter', 'of'],
  ['whole', 'chapter', 'of'],
  ['entire', 'chapter', 'of'],
  ['all', 'of'],
  ['the', 'whole', 'of'],
  ['the', 'entire'],
  ['the', 'whole'],
];

/** Correction must be followed by its reference within this many ms. */
export const CORRECTION_WINDOW_MS = 4000;
/** Ranges longer than this are low confidence. */
const MAX_CONFIDENT_RANGE = 10;
const MAX_NUMBERS = 5;
/** "galatians um chapter two": this many words or fewer after a book, a chapter belongs to it and not to the last book. */
const NEAR_BOOK_WORDS = 8;
/** "turn to galatians" and a pause: the chapter may come much later. */
const TURN_VERBS = new Set(['turn', 'turning', 'go', 'going', 'open', 'move', 'moving', 'flip', 'look', 'read', 'jump']);
const TURN_LEAD_WORDS = 7;

type Item =
  | { kind: 'num'; tok: NTok; idx: number }
  | { kind: 'chapter'; idx: number }
  | { kind: 'verse'; idx: number }
  | { kind: 'colon'; idx: number }
  | { kind: 'range'; via: RangeVia; idx: number };

/** 'through' (thru, dash) is strict: an invalid end drops the reference. 'to' and 'and' are common words: an invalid end just ends it. */
type RangeVia = 'through' | 'to' | 'and';

type Candidate = { chapter: number; verseStart: number | null; verseEnd: number | null };

function startsWith(toks: NTok[], i: number, words: string[]): boolean {
  return words.every((w, k) => toks[i + k]?.text === w && toks[i + k]?.num === undefined);
}

/**
 * Ways a list of number groups can stand for one value.
 * [3] -> [3]; [1, 19] -> [119] ("one nineteen"); anything longer -> none.
 */
function groupValues(nums: NTok[]): number[] {
  if (nums.length === 1) return [nums[0]!.num!];
  if (nums.length === 2) {
    const a = nums[0]!.num!;
    const b = nums[1]!.num!;
    if (!nums[0]!.digits && !nums[1]!.digits && a >= 1 && a <= 9 && b >= 10 && b <= 99) return [a * 100 + b];
  }
  return [];
}

/** Every chapter/verse split of a fused run of digits: "316" -> 3:16, 31:6. */
function fusedSplits(digits: string): Candidate[] {
  const out: Candidate[] = [];
  for (let k = 1; k < digits.length; k++) {
    const c = digits.slice(0, k);
    const v = digits.slice(k);
    if (v.startsWith('0') || c.startsWith('0')) continue;
    out.push({ chapter: Number(c), verseStart: Number(v), verseEnd: Number(v) });
  }
  return out;
}

/** "twenty, twenty eight": the second try at a number that starts the same way. */
const isRestart = (a: number, b: number): boolean => a >= 20 && a % 10 === 0 && b > a && b < (a % 100 === 0 ? a + 100 : a + 10);

/**
 * True if the number at k repeats the one before it because the speaker stuttered: "chapter two two verse three",
 * "verse three three". Without the word "verse" nearby, "three three" is 3:3.
 */
function isStutter(toks: NTok[], k: number, prev: number, sawVerseMarker: boolean): 'sure' | 'unsure' | null {
  const n = toks[k]!.num!;
  const same = n === prev;
  if (!same && !isRestart(prev, n)) return null;
  // "verse twenty twenty" and still talking: "eight" may follow.
  if (same && isRestart(prev, n + 1) && k === toks.length - 1 && !toks[k]!.segmentClosed) return null;
  // "verse twenty twenty five years later" is not verse 25.
  if (sawVerseMarker) return same ? 'sure' : 'unsure';
  let end = k;
  while (toks[end]?.num !== undefined) end++;
  return /^(verses?|:)$/.test(toks[end]?.text ?? '') ? 'sure' : null;
}

/**
 * "romans eight eight twenty eight" makes no reference as it stands; without the repeat it is 8:28. Never for
 * "one one", which is how some people read out 11. Returns null if there is no such repeat.
 */
function withoutRepeats(items: Item[]): Item[] | null {
  // With only two numbers it is a chapter and a verse that don't exist ("revelation twenty two twenty two").
  if (items.some((x) => x.kind !== 'num' && x.kind !== 'chapter') || items.filter((x) => x.kind === 'num').length < 3) return null;
  const isRepeat = (x: Item, prev: Item | undefined) => x.kind === 'num' && prev?.kind === 'num' && x.tok.num === prev.tok.num && x.tok.num !== 1;
  const kept = items.filter((x, k) => !isRepeat(x, items[k - 1]));
  return kept.length < items.length ? kept : null;
}

/** Collects the numbers, markers and connectors that follow position j. unsure: a stutter was only guessed at. */
function collectItems(toks: NTok[], j: number, strictStart: boolean): { items: Item[]; next: number; unsure: boolean } {
  const items: Item[] = [];
  let k = j;
  let nums = 0;
  let sawVerseMarker = false;
  let unsure = false;
  while (k < toks.length) {
    const t = toks[k]!;
    const first = items.length === 0;
    const prev = items[items.length - 1];
    const nextTok = toks[k + 1];
    const stutter = t.num !== undefined && prev?.kind === 'num' ? isStutter(toks, k, prev.tok.num!, sawVerseMarker) : null;
    if (stutter) {
      items[items.length - 1] = { kind: 'num', tok: t, idx: k };
      if (stutter === 'unsure') unsure = true;
    } else if (t.num !== undefined) {
      if (++nums > MAX_NUMBERS) break;
      items.push({ kind: 'num', tok: t, idx: k });
    } else if (t.text === 'chapter' && !sawVerseMarker && !items.some((x) => x.kind === 'num')) {
      items.push({ kind: 'chapter', idx: k });
    } else if ((t.text === 'verse' || t.text === 'verses') && !sawVerseMarker) {
      sawVerseMarker = true;
      items.push({ kind: 'verse', idx: k });
    } else if (t.text === 'verse' && prev?.kind === 'verse') {
      // "verse verse three"
    } else if (t.text === ':' && prev?.kind === 'num' && !sawVerseMarker) {
      sawVerseMarker = true;
      items.push({ kind: 'colon', idx: k });
    } else if (
      RANGE_WORDS.has(t.text) &&
      prev?.kind === 'num' &&
      (nextTok?.num !== undefined || nextTok?.text === t.text || ((nextTok?.text === 'verse' || nextTok?.text === 'verses') && toks[k + 2]?.num !== undefined))
    ) {
      items.push({ kind: 'range', via: t.text === 'to' ? 'to' : 'through', idx: k });
      if (nextTok?.num === undefined && nextTok?.text !== t.text) k++; // skip "verse" in "through verse eighteen"
    } else if (prev?.kind === 'range' && prev.via === 'through' && RANGE_WORDS.has(t.text) && nextTok?.num !== undefined) {
      // "through through eighteen"
    } else if (t.text === 'and' && prev?.kind === 'num' && nextTok?.num !== undefined) {
      items.push({ kind: 'range', via: 'and', idx: k });
    } else if (!strictStart && first && (FILLERS.has(t.text) || t.text === 'and')) {
      // fillers between a book and its numbers, e.g. "the book of romans, at chapter eight"
    } else {
      break;
    }
    if (strictStart && first && items.length === 0) break;
    k++;
    // Only one range connector per reference, and nothing after its number.
    if (items.length >= 2 && items[items.length - 2]!.kind === 'range' && items[items.length - 1]!.kind === 'num') break;
  }
  // Trailing markers or connectors that never got their number are not part of the reference.
  while (items.length && items[items.length - 1]!.kind !== 'num') {
    const last = items[items.length - 1]!;
    if (last.kind === 'verse' || last.kind === 'chapter') break; // kept: "romans eight verse" sets context
    items.pop();
  }
  const lastItem = items[items.length - 1];
  return { items, next: lastItem ? lastItem.idx + 1 : j, unsure };
}

type Parsed = { candidates: Candidate[]; range: { k: number; via: RangeVia } | null; endIdx: number; explicitChapter: boolean; rangeIdx: number };

function interpret(items: Item[], book: number, contextChapter: number | null = null): Parsed | null {
  const markerAt = items.findIndex((x) => x.kind === 'verse' || x.kind === 'colon');
  const rangeAt = items.findIndex((x) => x.kind === 'range');
  const numsIn = (from: number, to: number) =>
    items.slice(from, to).flatMap((x) => (x.kind === 'num' ? [x.tok] : []));
  const end = rangeAt === -1 ? items.length : rangeAt;
  const rangeNums = rangeAt === -1 ? [] : numsIn(rangeAt + 1, items.length);
  const rangeVals = rangeNums.length ? groupValues(rangeNums) : [];
  const range =
    rangeAt !== -1 && rangeVals.length === 1
      ? { k: rangeVals[0]!, via: (items[rangeAt] as { via: RangeVia }).via }
      : null;
  const lastIdx = items[items.length - 1]?.idx ?? 0;
  const rangeIdx = rangeAt === -1 ? -1 : items[rangeAt]!.idx;
  const explicitChapter = items.some((x) => x.kind === 'chapter');
  const candidates: Candidate[] = [];
  const single = SINGLE_CHAPTER_BOOKS.has(book);

  if (markerAt !== -1) {
    const pre = numsIn(0, markerAt);
    const post = numsIn(markerAt + 1, end);
    const chapters = pre.length === 0 ? (contextChapter !== null ? [contextChapter] : single ? [1] : []) : groupValues(pre);
    if (post.length === 0) {
      // "romans eight verse" -> context only
      for (const c of chapters) candidates.push({ chapter: c, verseStart: null, verseEnd: null });
    } else {
      const verses = groupValues(post);
      for (const c of chapters) for (const v of verses) candidates.push({ chapter: c, verseStart: v, verseEnd: v });
    }
    return { candidates, range, endIdx: lastIdx, explicitChapter, rangeIdx };
  }

  const bare = numsIn(0, end);
  if (bare.length === 0) {
    // "romans chapter" with no number, or nothing at all
    return null;
  }
  if (single && bare.length === 1 && !(bare[0]!.digits && bare[0]!.digits.length >= 3)) {
    const v = bare[0]!.num!;
    candidates.push({ chapter: 1, verseStart: v, verseEnd: v });
    return { candidates, range, endIdx: lastIdx, explicitChapter, rangeIdx };
  }
  for (let k = 1; k <= bare.length; k++) {
    const chapters = groupValues(bare.slice(0, k));
    const rest = bare.slice(k);
    const verses: (number | null)[] = rest.length === 0 ? [null] : groupValues(rest);
    for (const c of chapters) for (const v of verses) candidates.push({ chapter: c, verseStart: v, verseEnd: v });
  }
  const only = bare[0]!;
  if (bare.length === 1 && only.digits && only.digits.length >= 3 && only.digits.length <= 4) {
    candidates.push(...fusedSplits(only.digits));
  }
  return { candidates, range, endIdx: lastIdx, explicitChapter, rangeIdx };
}

/** After "all of", a reading with no verse wins: "all of psalm one nineteen" is Psalm 119, not 1:19. */
function preferChapters(parsed: Parsed, book: number, counts: Counts): void {
  if (parsed.range) return;
  const chapters = parsed.candidates.filter((c) => c.verseStart === null && validCandidate(c, book, counts));
  if (chapters.length) parsed.candidates = chapters;
}

function applyRange(c: Candidate, range: Parsed['range'], counts: Counts, book: number): Candidate | null {
  if (!range) return c;
  if (c.verseStart === null) return null;
  const n = counts.verses(book, c.chapter);
  const k = range.k;
  if (range.via === 'and') {
    return k === c.verseStart + 1 && k <= n ? { ...c, verseEnd: k } : null;
  }
  if (range.via === 'to') {
    return k > c.verseStart && k <= n ? { ...c, verseEnd: k } : null;
  }
  return k > c.verseStart && k <= n ? { ...c, verseEnd: k } : null;
}

function validCandidate(c: Candidate, book: number, counts: Counts): boolean {
  if (c.verseStart === null) return c.chapter >= 1 && c.chapter <= counts.chapters(book);
  return isValidRef({ book, chapter: c.chapter, verseStart: c.verseStart, verseEnd: c.verseEnd! }, counts);
}

function heard(toks: NTok[], from: number, to: number): string {
  return toks
    .slice(from, to + 1)
    .map((t) => t.text)
    .join(' ')
    .replace(/ : /g, ':');
}

function resolveCandidates(
  parsed: Parsed,
  book: number,
  counts: Counts,
): { cand: Candidate; ambiguous: boolean; endIdx: number } | null {
  let valid: Candidate[] = [];
  let usedFallback = false;
  for (const raw of parsed.candidates) {
    let c = applyRange(raw, parsed.range, counts, book);
    // An "and" or "to" that does not make a valid range just ends the reference.
    if (!c && (parsed.range?.via === 'and' || parsed.range?.via === 'to') && raw.verseStart !== null) {
      c = raw;
      usedFallback = true;
    }
    if (c && validCandidate(c, book, counts)) valid.push(c);
  }
  const endIdx = usedFallback && parsed.rangeIdx > 0 ? parsed.rangeIdx - 1 : parsed.endIdx;
  const key = (c: Candidate) => `${c.chapter}:${c.verseStart}-${c.verseEnd}`;
  valid = [...new Map(valid.map((c) => [key(c), c])).values()];
  if (valid.length === 0) return null;
  valid.sort((a, b) => a.chapter - b.chapter || (a.verseStart ?? 0) - (b.verseStart ?? 0));
  return { cand: valid[0]!, ambiguous: valid.length > 1, endIdx };
}

export function parse(window: Token[], ctx: ParserContext, bible: Counts): Intent[] {
  const toks = normalise(window);
  return parseNormalised(toks, ctx, bible);
}

export function parseNormalised(toks: NTok[], ctxIn: ParserContext, bible: Counts): Intent[] {
  const ctx: ParserContext = { ...ctxIn };
  const vocab = vocabulary(ctxIn);
  const intents: Intent[] = [];
  const st: { marker: { startMs: number; endMs: number } | null } = { marker: null };
  /** A whole-chapter marker that ended just before token \`at\`. */
  let whole: { at: number; from: number } | null = null;

  const emit = (intent: Intent) => {
    let out = intent;
    const marker = st.marker;
    if (
      marker &&
      (intent.kind === 'reference' || intent.kind === 'verseInContext') &&
      intent.startMs >= marker.startMs &&
      intent.startMs - marker.endMs <= CORRECTION_WINDOW_MS
    ) {
      out = { kind: 'correction', replacement: intent, startMs: marker.startMs, endMs: intent.endMs };
    }
    st.marker = null;
    intents.push(out);
    if (intent.kind === 'reference') {
      ctx.book = intent.ref.book;
      ctx.chapter = intent.ref.chapter;
      ctx.lastVerse = intent.ref.verseEnd;
      ctx.low = intent.confidence === 'low';
    } else if (intent.kind === 'context') {
      ctx.book = intent.book;
      ctx.chapter = intent.chapter;
      ctx.lastVerse = null;
      ctx.low = intent.confidence === 'low';
    } else if (intent.kind === 'verseInContext') {
      ctx.lastVerse = intent.verseEnd;
    }
  };

  /** Size of t's paused segment: the engine's count once closed, else what the window holds. */
  const segmentSize = (t: NTok) => t.segmentSize ?? toks.filter((x) => x.segment === t.segment).length;
  const endsSegment = (k: number) => {
    const last = toks[k]!;
    const next = toks[k + 1];
    return last.segmentClosed === true && (!next || next.segment !== last.segment);
  };

  /** "all of psalm 98": every verse of the chapter, high confidence unless the book or context was unsure. */
  const emitWhole = (book: number, chapter: number, low: boolean, from: number, endIdx: number) => {
    const n = bible.verses(book, chapter);
    if (n === 0) return;
    emit({
      kind: 'reference',
      ref: { book, chapter, verseStart: 1, verseEnd: n },
      confidence: low ? 'low' : 'high',
      heardAs: heard(toks, from, endIdx),
      startMs: toks[from]!.startMs,
      endMs: toks[endIdx]!.endMs,
    });
  };

  /** A book named without its chapter yet. */
  let mentioned: { book: number; end: number; low: boolean } | null = null;
  /** "let's turn over to the book of" just before token k, in the same breath. */
  const turnsTo = (k: number) => {
    const lead = toks.slice(Math.max(0, k - TURN_LEAD_WORDS), k).filter((x) => x.segment === toks[k]!.segment).map((x) => x.text);
    while (lead.length && ['the', 'book', 'of', 'letter'].includes(lead[lead.length - 1]!)) lead.pop();
    return lead[lead.length - 1] === 'to' && lead.some((w) => TURN_VERBS.has(w));
  };

  let i = 0;
  while (i < toks.length) {
    const t = toks[i]!;
    const wholeFrom: number | null = whole && whole.at === i ? whole.from : null;
    whole = null;

    // "all of", "the whole of", ...: applies only if a chapter follows straight after
    const wm = WHOLE_MARKERS.find((m) => startsWith(toks, i, m));
    if (wm) {
      whole = { at: i + wm.length, from: wholeFrom ?? i };
      i += wm.length;
      continue;
    }

    // Correction markers
    const cm = vocab.corrections.find((m) => startsWith(toks, i, m));
    if (cm) {
      st.marker = { startMs: st.marker?.startMs ?? t.startMs, endMs: toks[i + cm.length - 1]!.endMs };
      i += cm.length;
      continue;
    }

    // Navigation phrases
    const nav =
      vocab.nav.find((p) => startsWith(toks, i, p.words)) ??
      vocab.endOfSegmentNav.find((p) => startsWith(toks, i, p.words) && endsSegment(i + p.words.length - 1));
    if (nav) {
      if (ctx.lastVerse !== null) {
        emit({ kind: 'navigate', action: nav.action, startMs: t.startMs, endMs: toks[i + nav.words.length - 1]!.endMs });
      }
      i += nav.words.length;
      continue;
    }
    const singleNav = vocab.single.get(t.text);
    if (singleNav && t.num === undefined && t.segment !== undefined && t.segmentClosed && segmentSize(t) === 1) {
      if (ctx.lastVerse !== null) {
        emit({ kind: 'navigate', action: singleNav, startMs: t.startMs, endMs: t.endMs });
        i += 1;
        continue;
      }
    }

    // A book name followed by numbers
    const bm = matchBook(toks, i);
    if (bm) {
      const j = i + bm.len;
      const { items, next, unsure } = collectItems(toks, j, bm.ambiguous && wholeFrom === null);
      let parsed = items.length ? interpret(items, bm.book) : null;
      if (parsed && wholeFrom !== null) preferChapters(parsed, bm.book, bible);
      let res = parsed ? resolveCandidates(parsed, bm.book, bible) : null;
      const kept = parsed && !res ? withoutRepeats(items) : null;
      if (kept) {
        parsed = interpret(kept, bm.book);
        res = parsed ? resolveCandidates(parsed, bm.book, bible) : null;
      }
      // "all of jude": a one-chapter book needs no chapter number
      if (wholeFrom !== null && !res && SINGLE_CHAPTER_BOOKS.has(bm.book)) {
        emitWhole(bm.book, 1, bm.confidence === 'low' || bm.fuzzy, wholeFrom, i + bm.len - 1);
        i += bm.len;
        continue;
      }
      if (parsed && res) {
        const endTok = toks[res.endIdx]!;
        const { cand } = res;
        const low = bm.confidence === 'low' || bm.fuzzy || res.ambiguous || unsure || kept !== null;
        if (cand.verseStart === null && wholeFrom !== null) {
          // "all of" makes even a common word ("mark", "acts", "romans") a request for the chapter.
          emitWhole(bm.book, cand.chapter, low, wholeFrom, res.endIdx);
        } else if (cand.verseStart === null) {
          // "i told mark three times": an ambiguous book word sets context only with an explicit "chapter".
          if (!bm.ambiguous || parsed.explicitChapter) {
            emit({ kind: 'context', book: bm.book, chapter: cand.chapter, confidence: low ? 'low' : 'high', startMs: t.startMs, endMs: endTok.endMs });
          }
        } else {
          const ref: VerseRef = { book: bm.book, chapter: cand.chapter, verseStart: cand.verseStart, verseEnd: cand.verseEnd! };
          let confidence: Confidence = low ? 'low' : 'high';
          if (ref.verseEnd - ref.verseStart + 1 > MAX_CONFIDENT_RANGE) confidence = 'low';
          emit({ kind: 'reference', ref, confidence, heardAs: heard(toks, i, res.endIdx), startMs: t.startMs, endMs: endTok.endMs });
        }
        mentioned = null;
        i = res.endIdx + 1;
        continue;
      }
      if (parsed) {
        // "galatians seven three": no such chapter, and it must not be looked up in the last book instead.
        mentioned = null;
        i = next;
        continue;
      }
      const low = bm.confidence === 'low' || bm.fuzzy || !ONLY_A_BOOK.has(bm.book);
      if (!low && turnsTo(i) && endsSegment(j - 1)) {
        // Until a chapter is named, "verse 17" belongs to neither book.
        emit({ kind: 'context', book: bm.book, chapter: null, confidence: 'high', startMs: t.startMs, endMs: toks[j - 1]!.endMs });
        mentioned = null;
      } else mentioned = { book: bm.book, end: j, low };
      i += bm.len;
      continue;
    }

    // "chapter N [verse M]" in the context book
    // An unsure name ("told mark") only casts doubt on the last book; with no last book it means nothing.
    const other = mentioned && mentioned.book !== ctx.book && !(mentioned.low && ctx.book === null) && i - mentioned.end <= NEAR_BOOK_WORDS ? mentioned : null;
    const book = other?.book ?? ctx.book;
    if (t.text === 'chapter' && book !== null) {
      const { items, unsure } = collectItems(toks, i, true);
      const parsed = items.length ? interpret(items, book) : null;
      if (parsed && wholeFrom !== null) preferChapters(parsed, book, bible);
      const res = parsed ? resolveCandidates(parsed, book, bible) : null;
      if (parsed && res) {
        const endTok = toks[res.endIdx]!;
        const { cand } = res;
        const low = res.ambiguous || unsure || (other ? other.low : !!ctx.low);
        mentioned = null;
        if (cand.verseStart === null && wholeFrom !== null) {
          emitWhole(book, cand.chapter, low, wholeFrom, res.endIdx);
        } else if (cand.verseStart === null) {
          emit({ kind: 'context', book, chapter: cand.chapter, confidence: low ? 'low' : 'high', startMs: t.startMs, endMs: endTok.endMs });
        } else {
          const span = cand.verseEnd! - cand.verseStart + 1;
          emit({
            kind: 'reference',
            ref: { book, chapter: cand.chapter, verseStart: cand.verseStart, verseEnd: cand.verseEnd! },
            confidence: low || span > MAX_CONFIDENT_RANGE ? 'low' : 'high',
            heardAs: heard(toks, i, res.endIdx),
            startMs: t.startMs,
            endMs: endTok.endMs,
          });
        }
        i = res.endIdx + 1;
        continue;
      }
    }

    // "verse M [through K]" in the context chapter
    if ((t.text === 'verse' || t.text === 'verses') && ctx.book !== null && ctx.chapter !== null) {
      if (other && !other.low && toks.slice(other.end, i).some((x) => x.text === 'chapter')) {
        // "galatians chapter ... verse three" with a chapter we could not read: verse 3 is not in the last book.
        emit({ kind: 'context', book: other.book, chapter: null, confidence: 'high', startMs: t.startMs, endMs: t.endMs });
        mentioned = null;
        i += 1;
        continue;
      }
      const { items, unsure } = collectItems(toks, i, true);
      const parsed = items.length ? interpret(items, ctx.book, ctx.chapter) : null;
      if (parsed) {
        const res = resolveCandidates(parsed, ctx.book, bible);
        if (res && res.cand.verseStart !== null) {
          const endTok = toks[res.endIdx]!;
          const span = res.cand.verseEnd! - res.cand.verseStart + 1;
          emit({
            kind: 'verseInContext',
            book: ctx.book,
            chapter: ctx.chapter,
            verseStart: res.cand.verseStart,
            verseEnd: res.cand.verseEnd!,
            confidence: res.ambiguous || unsure || span > MAX_CONFIDENT_RANGE || ctx.low ? 'low' : 'high',
            heardAs: heard(toks, i, res.endIdx),
            startMs: t.startMs,
            endMs: endTok.endMs,
          });
          i = res.endIdx + 1;
          continue;
        }
      }
    }

    // Bare numbers with no "verse" word and no book are always ignored.
    i += 1;
  }
  return intents;
}
