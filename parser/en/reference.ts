// English reference parser: transcript tokens + context -> intents.
// It never returns a reference it cannot validate against the counts, and
// anything ambiguous comes back as low confidence so it goes to the operator.

import type { Confidence, Counts, Intent, ParserContext, Token, VerseRef } from '../shared/types';
import { SINGLE_CHAPTER_BOOKS, isValidRef } from '../shared/books';
import { type NTok, matchBook, normalise } from './normalise';

const FILLERS = new Set(['the', 'of', 'at']);
const RANGE_WORDS = new Set(['through', 'to', 'thru']);
const CORRECTION_MARKERS: string[][] = [['no'], ['sorry'], ['i', 'mean'], ['i', 'meant'], ['rather'], ['make', 'that'], ['correction']];
const NAV_PHRASES: { words: string[]; action: 'next' | 'previous' }[] = [
  { words: ['the', 'next', 'verse'], action: 'next' },
  { words: ['next', 'verse'], action: 'next' },
  { words: ['the', 'following', 'verse'], action: 'next' },
  { words: ['following', 'verse'], action: 'next' },
  { words: ['the', 'previous', 'verse'], action: 'previous' },
  { words: ['previous', 'verse'], action: 'previous' },
  { words: ['back', 'a', 'verse'], action: 'previous' },
  { words: ['the', 'verse', 'before'], action: 'previous' },
];
const SINGLE_NAV: Record<string, 'next' | 'previous'> = { next: 'next', back: 'previous', previous: 'previous' };

/** Correction must be followed by its reference within this many ms. */
export const CORRECTION_WINDOW_MS = 4000;
/** Ranges longer than this are low confidence. */
const MAX_CONFIDENT_RANGE = 10;
const MAX_NUMBERS = 5;

type Item =
  | { kind: 'num'; tok: NTok; idx: number }
  | { kind: 'chapter'; idx: number }
  | { kind: 'verse'; idx: number }
  | { kind: 'colon'; idx: number }
  | { kind: 'range'; via: 'through' | 'and'; idx: number };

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

/** Collects the numbers, markers and connectors that follow position j. */
function collectItems(toks: NTok[], j: number, strictStart: boolean): { items: Item[]; next: number } {
  const items: Item[] = [];
  let k = j;
  let nums = 0;
  let sawVerseMarker = false;
  while (k < toks.length) {
    const t = toks[k]!;
    const first = items.length === 0;
    const prev = items[items.length - 1];
    const nextTok = toks[k + 1];
    if (t.num !== undefined) {
      if (++nums > MAX_NUMBERS) break;
      items.push({ kind: 'num', tok: t, idx: k });
    } else if (t.text === 'chapter' && !sawVerseMarker && !items.some((x) => x.kind === 'num')) {
      items.push({ kind: 'chapter', idx: k });
    } else if ((t.text === 'verse' || t.text === 'verses') && !sawVerseMarker) {
      sawVerseMarker = true;
      items.push({ kind: 'verse', idx: k });
    } else if (t.text === ':' && prev?.kind === 'num' && !sawVerseMarker) {
      sawVerseMarker = true;
      items.push({ kind: 'colon', idx: k });
    } else if (RANGE_WORDS.has(t.text) && prev?.kind === 'num' && nextTok?.num !== undefined) {
      items.push({ kind: 'range', via: 'through', idx: k });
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
  return { items, next: lastItem ? lastItem.idx + 1 : j };
}

type Parsed = { candidates: Candidate[]; range: { k: number; via: 'through' | 'and' } | null; endIdx: number };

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
      ? { k: rangeVals[0]!, via: (items[rangeAt] as { via: 'through' | 'and' }).via }
      : null;
  const lastIdx = items[items.length - 1]?.idx ?? 0;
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
    return { candidates, range, endIdx: lastIdx };
  }

  const bare = numsIn(0, end);
  if (bare.length === 0) {
    // "romans chapter" with no number, or nothing at all
    return null;
  }
  if (single && bare.length === 1 && !(bare[0]!.digits && bare[0]!.digits.length >= 3)) {
    const v = bare[0]!.num!;
    candidates.push({ chapter: 1, verseStart: v, verseEnd: v });
    return { candidates, range, endIdx: lastIdx };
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
  return { candidates, range, endIdx: lastIdx };
}

function applyRange(c: Candidate, range: Parsed['range'], counts: Counts, book: number): Candidate | null {
  if (!range) return c;
  if (c.verseStart === null) return null;
  const n = counts.verses(book, c.chapter);
  const k = range.k;
  if (range.via === 'and') {
    return k === c.verseStart + 1 && k <= n ? { ...c, verseEnd: k } : null;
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
): { cand: Candidate; ambiguous: boolean } | null {
  let valid: Candidate[] = [];
  for (const raw of parsed.candidates) {
    let c = applyRange(raw, parsed.range, counts, book);
    // An "and" that does not make a valid range just ends the reference.
    if (!c && parsed.range?.via === 'and') c = raw;
    if (c && validCandidate(c, book, counts)) valid.push(c);
  }
  const key = (c: Candidate) => `${c.chapter}:${c.verseStart}-${c.verseEnd}`;
  valid = [...new Map(valid.map((c) => [key(c), c])).values()];
  if (valid.length === 0) return null;
  valid.sort((a, b) => a.chapter - b.chapter || (a.verseStart ?? 0) - (b.verseStart ?? 0));
  return { cand: valid[0]!, ambiguous: valid.length > 1 };
}

export function parse(window: Token[], ctx: ParserContext, bible: Counts): Intent[] {
  const toks = normalise(window);
  return parseNormalised(toks, ctx, bible);
}

export function parseNormalised(toks: NTok[], ctxIn: ParserContext, bible: Counts): Intent[] {
  const ctx: ParserContext = { ...ctxIn };
  const intents: Intent[] = [];
  const st: { marker: { startMs: number; endMs: number } | null } = { marker: null };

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
    } else if (intent.kind === 'context') {
      ctx.book = intent.book;
      ctx.chapter = intent.chapter;
      ctx.lastVerse = null;
    } else if (intent.kind === 'verseInContext') {
      ctx.lastVerse = intent.verseEnd;
    }
  };

  let i = 0;
  while (i < toks.length) {
    const t = toks[i]!;

    // Correction markers
    const cm = CORRECTION_MARKERS.find((m) => startsWith(toks, i, m));
    if (cm) {
      st.marker = { startMs: st.marker?.startMs ?? t.startMs, endMs: toks[i + cm.length - 1]!.endMs };
      i += cm.length;
      continue;
    }

    // Navigation phrases
    const nav = NAV_PHRASES.find((p) => startsWith(toks, i, p.words));
    if (nav) {
      if (ctx.lastVerse !== null) {
        emit({ kind: 'navigate', action: nav.action, startMs: t.startMs, endMs: toks[i + nav.words.length - 1]!.endMs });
      }
      i += nav.words.length;
      continue;
    }
    const singleNav = SINGLE_NAV[t.text];
    if (singleNav && t.num === undefined && t.segment !== undefined && t.segmentClosed) {
      const alone = toks.filter((x) => x.segment === t.segment).length === 1;
      if (alone && ctx.lastVerse !== null) {
        emit({ kind: 'navigate', action: singleNav, startMs: t.startMs, endMs: t.endMs });
        i += 1;
        continue;
      }
    }

    // A book name followed by numbers
    const bm = matchBook(toks, i);
    if (bm) {
      const j = i + bm.len;
      const { items } = collectItems(toks, j, bm.ambiguous);
      const parsed = items.length ? interpret(items, bm.book) : null;
      const res = parsed ? resolveCandidates(parsed, bm.book, bible) : null;
      if (parsed && res) {
        const endTok = toks[parsed.endIdx]!;
        const { cand } = res;
        if (cand.verseStart === null) {
          emit({ kind: 'context', book: bm.book, chapter: cand.chapter, startMs: t.startMs, endMs: endTok.endMs });
        } else {
          const ref: VerseRef = { book: bm.book, chapter: cand.chapter, verseStart: cand.verseStart, verseEnd: cand.verseEnd! };
          let confidence: Confidence = bm.confidence === 'low' || bm.fuzzy || res.ambiguous ? 'low' : 'high';
          if (ref.verseEnd - ref.verseStart + 1 > MAX_CONFIDENT_RANGE) confidence = 'low';
          emit({ kind: 'reference', ref, confidence, heardAs: heard(toks, i, parsed.endIdx), startMs: t.startMs, endMs: endTok.endMs });
        }
        i = parsed.endIdx + 1;
        continue;
      }
      i += bm.len;
      continue;
    }

    // "chapter N [verse M]" in the context book
    if (t.text === 'chapter' && ctx.book !== null) {
      const { items } = collectItems(toks, i, true);
      const parsed = items.length ? interpret(items, ctx.book) : null;
      const res = parsed ? resolveCandidates(parsed, ctx.book, bible) : null;
      if (parsed && res) {
        const endTok = toks[parsed.endIdx]!;
        const { cand } = res;
        if (cand.verseStart === null) {
          emit({ kind: 'context', book: ctx.book, chapter: cand.chapter, startMs: t.startMs, endMs: endTok.endMs });
        } else {
          emit({
            kind: 'reference',
            ref: { book: ctx.book, chapter: cand.chapter, verseStart: cand.verseStart, verseEnd: cand.verseEnd! },
            confidence: res.ambiguous ? 'low' : 'high',
            heardAs: heard(toks, i, parsed.endIdx),
            startMs: t.startMs,
            endMs: endTok.endMs,
          });
        }
        i = parsed.endIdx + 1;
        continue;
      }
    }

    // "verse M [through K]" in the context chapter
    if ((t.text === 'verse' || t.text === 'verses') && ctx.book !== null && ctx.chapter !== null) {
      const { items } = collectItems(toks, i, true);
      const parsed = items.length ? interpret(items, ctx.book, ctx.chapter) : null;
      if (parsed) {
        const res = resolveCandidates(parsed, ctx.book, bible);
        if (res && res.cand.verseStart !== null) {
          const endTok = toks[parsed.endIdx]!;
          const span = res.cand.verseEnd! - res.cand.verseStart + 1;
          emit({
            kind: 'verseInContext',
            verseStart: res.cand.verseStart,
            verseEnd: res.cand.verseEnd!,
            confidence: res.ambiguous || span > MAX_CONFIDENT_RANGE ? 'low' : 'high',
            heardAs: heard(toks, i, parsed.endIdx),
            startMs: t.startMs,
            endMs: endTok.endMs,
          });
          i = parsed.endIdx + 1;
          continue;
        }
      }
    }

    // Bare numbers with no "verse" word and no book are always ignored.
    i += 1;
  }
  return intents;
}
