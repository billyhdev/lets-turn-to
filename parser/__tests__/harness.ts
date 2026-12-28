// Shared helpers for the parser table tests. Turns fixture text into contexts
// and resolves navigation / in-context intents the way the controller does.

import { BOOKS, canonicalCounts, formatRef } from '../shared/books';
import type { Counts, Intent, ParserContext, VerseRef } from '../shared/types';
import { parse } from '../en/reference';
import { tokensFromText } from '../en/normalise';

const NAMES = [...BOOKS].sort((a, b) => b.name.length - a.name.length);

export function parseRefText(s: string): VerseRef {
  const b = NAMES.find((x) => s.startsWith(x.name + ' '));
  if (!b) throw new Error(`Unknown book in "${s}"`);
  const m = /^(\d+):(\d+)(?:-(\d+))?$/.exec(s.slice(b.name.length + 1).trim());
  if (!m) throw new Error(`Bad reference "${s}"`);
  const v = Number(m[2]);
  return { book: b.id, chapter: Number(m[1]), verseStart: v, verseEnd: m[3] ? Number(m[3]) : v };
}

export function contextFrom(col: string): ParserContext {
  if (col === 'none' || col === '') return { book: null, chapter: null, lastVerse: null };
  if (col.endsWith(' live')) {
    const r = parseRefText(col.slice(0, -5));
    return { book: r.book, chapter: r.chapter, lastVerse: r.verseEnd };
  }
  const b = NAMES.find((x) => col.startsWith(x.name + ' '));
  if (!b) throw new Error(`Bad context "${col}"`);
  return { book: b.id, chapter: Number(col.slice(b.name.length + 1)), lastVerse: null };
}

/** Next/previous verse, rolling into the next chapter; null past the end of the book. */
export function step(ref: VerseRef, action: 'next' | 'previous', counts: Counts): VerseRef | null {
  if (action === 'next') {
    const v = ref.verseEnd + 1;
    if (v <= counts.verses(ref.book, ref.chapter)) return { ...ref, verseStart: v, verseEnd: v };
    if (ref.chapter + 1 <= counts.chapters(ref.book)) return { ...ref, chapter: ref.chapter + 1, verseStart: 1, verseEnd: 1 };
    return null;
  }
  const v = ref.verseStart - 1;
  if (v >= 1) return { ...ref, verseStart: v, verseEnd: v };
  if (ref.chapter > 1) {
    const n = counts.verses(ref.book, ref.chapter - 1);
    return { ...ref, chapter: ref.chapter - 1, verseStart: n, verseEnd: n };
  }
  return null;
}

/** Renders one intent in the fixture "expected" language. */
export function describe(intent: Intent, ctx: ParserContext, counts: Counts = canonicalCounts): string {
  switch (intent.kind) {
    case 'reference':
      return `${formatRef(intent.ref)} ${intent.confidence}`;
    case 'context':
      return `context ${intent.book === null ? 'unknown' : BOOKS[intent.book - 1]!.name} ${intent.chapter}`;
    case 'verseInContext':
      return `${formatRef({ book: ctx.book!, chapter: ctx.chapter!, verseStart: intent.verseStart, verseEnd: intent.verseEnd })} ${intent.confidence}`;
    case 'navigate': {
      const live = { book: ctx.book!, chapter: ctx.chapter!, verseStart: ctx.lastVerse!, verseEnd: ctx.lastVerse! };
      const r = step(live, intent.action, counts);
      return r ? formatRef(r) : 'nothing';
    }
    case 'correction': {
      const inner = describe(intent.replacement, ctx, counts).replace(/ (high|low)$/, '');
      return `correction ${inner}`;
    }
  }
}

export function run(context: string, spoken: string): { ctx: ParserContext; intents: Intent[]; text: string } {
  const ctx = contextFrom(context);
  const intents = parse(tokensFromText(spoken), ctx, canonicalCounts);
  const text = intents.length === 0 ? 'nothing' : intents.map((x) => describe(x, ctx)).join(' | ');
  return { ctx, intents, text };
}

/** Navigation fixtures omit the confidence; others may too. */
export function matches(actual: string, expected: string): boolean {
  if (actual === expected) return true;
  return actual.replace(/ (high|low)$/, '') === expected && !/ (high|low)$/.test(expected);
}
