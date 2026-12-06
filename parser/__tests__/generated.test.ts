// Generated suite: for each of the 66 books, build references in every accepted
// form from random valid chapter and verse numbers, render the numbers as words,
// and assert a round trip. Ground truth comes from the canonical counts.

import { describe, expect, it } from 'vitest';
import { BOOKS, canonicalCounts, formatRef } from '../shared/books';
import { parse } from '../en/reference';
import { tokensFromText } from '../en/normalise';
import type { VerseRef } from '../shared/types';

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

export function words(n: number, style = 0): string {
  if (n < 10) return ONES[n]!;
  if (n < 20) return TEENS[n - 10]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? ' ' + ONES[n % 10]! : '');
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (r === 0) return `${ONES[h]} hundred`;
  if (style === 1 && r < 10) return `${ONES[h]} oh ${ONES[r]}`;
  if (style === 2 && r >= 10) return `${ONES[h]} ${words(r)}`;
  return `${ONES[h]} hundred and ${words(r)}`;
}

const PREFIX = ['', 'first', 'second', 'third'];
function spokenBook(name: string): string {
  const m = /^(\d) (.+)$/.exec(name);
  if (m) return `${PREFIX[Number(m[1])]} ${m[2]!.toLowerCase()}`;
  if (name === 'Psalms') return 'psalm';
  return name.toLowerCase();
}

// Small deterministic PRNG so failures reproduce.
function rng(seed: number) {
  let s = seed >>> 0;
  return (max: number) => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return 1 + (s % max);
  };
}

/** True when the bare pair "c v" could also be heard as one chapter number. */
function bareIsAmbiguous(book: number, c: number, v: number): boolean {
  return c >= 1 && c <= 9 && v >= 10 && v <= 99 && c * 100 + v <= canonicalCounts.chapters(book);
}

type Case = { spoken: string; ref: VerseRef; form: string };

function casesFor(bookId: number, r: (n: number) => number): Case[] {
  const b = BOOKS[bookId - 1]!;
  const name = spokenBook(b.name);
  const c = r(b.chapters);
  const n = canonicalCounts.verses(bookId, c);
  const v = r(n);
  const ref = { book: bookId, chapter: c, verseStart: v, verseEnd: v };
  const out: Case[] = [
    { form: 'explicit', spoken: `${name} chapter ${words(c, r(3) - 1)} verse ${words(v, r(3) - 1)}`, ref },
    { form: 'digits', spoken: `${b.name.toLowerCase()} ${c}:${v}`, ref },
  ];
  if (b.chapters === 1) {
    out.push({ form: 'single-chapter', spoken: `${name} ${words(v)}`, ref });
  } else if (!bareIsAmbiguous(bookId, c, v)) {
    out.push({ form: 'bare', spoken: `${name} ${words(c)} ${words(v)}`, ref });
  }
  if (v < n) {
    const k = Math.min(n, v + r(Math.min(9, n - v)));
    const range = { ...ref, verseEnd: k };
    out.push({ form: 'range', spoken: `${name} chapter ${words(c)} verses ${words(v)} through ${words(k)}`, ref: range });
    out.push({ form: 'digit-range', spoken: `${b.name.toLowerCase()} ${c}:${v}-${k}`, ref: range });
  }
  return out;
}

describe('generated round trips', () => {
  const r = rng(316);
  const cases: Case[] = [];
  for (let round = 0; round < 4; round++) for (const b of BOOKS) cases.push(...casesFor(b.id, r));

  it(`covers every book (${cases.length} cases)`, () => {
    expect(new Set(cases.map((c) => c.ref.book)).size).toBe(66);
  });

  it.each(cases)('$form: "$spoken"', ({ spoken, ref }) => {
    const intents = parse(tokensFromText(spoken), { book: null, chapter: null, lastVerse: null }, canonicalCounts);
    expect(intents).toHaveLength(1);
    const i = intents[0]!;
    expect(i.kind).toBe('reference');
    if (i.kind === 'reference') {
      expect(formatRef(i.ref)).toBe(formatRef(ref));
      expect(i.confidence).toBe('high');
    }
  });
});
