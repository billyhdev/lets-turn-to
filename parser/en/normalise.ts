// English normalisation, in the order the plan specifies:
//  1. lower-case; colon/period between digits -> ":" token, dash between digits -> "through"; strip other punctuation
//  2. ordinals and prefixes before a numbered book -> 1/2/3
//  3. number words -> number tokens, one per spoken group
//  4. book matching (longest alias first, up to four tokens, one edit for long aliases) — see matchBook
//  5. filler words are dropped by the parser, which records them for confidence

import type { Token } from '../shared/types';
import { readNumberGroup } from './numbers';
import { ALIAS_ENTRIES, FUZZY_STOPLIST, NUMBERED_BOOK_BASES } from './aliases';

export type NTok = {
  text: string;
  num?: number;
  /** Set when the number came from a run of digits, e.g. "316". */
  digits?: string;
  /** Set when the token is a numbered-book prefix (the "1" in "1 john"). */
  prefix?: boolean;
  startMs: number;
  endMs: number;
  final: boolean;
  segment?: number;
  segmentClosed?: boolean;
  segmentSize?: number;
};

/** Sounds of hesitation, dropped so that "chapter uh two" is "chapter two". */
const HESITATIONS = new Set(['uh', 'um', 'uhh', 'umm', 'erm', 'hmm']);

const PREFIX_WORDS: Record<string, number> = {
  first: 1, '1st': 1, one: 1, i: 1, '1': 1,
  second: 2, '2nd': 2, two: 2, ii: 2, '2': 2,
  third: 3, '3rd': 3, three: 3, iii: 3, '3': 3,
};

function splitRaw(raw: string): string[] {
  let s = raw.toLowerCase().replace(/[’']/g, '');
  if (/^[-–—]+$/.test(s)) return ['through'];
  s = s.replace(/(\d)\s*[:.]\s*(?=\d)/g, '$1 : ');
  s = s.replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1 through ');
  s = s.replace(/[^\p{L}\p{N}:\s]/gu, ' ');
  return s.split(/\s+/).filter(Boolean);
}

/** Steps 1-3. */
export function normalise(tokens: Token[]): NTok[] {
  // Step 1
  const words: NTok[] = [];
  for (const t of tokens) {
    for (const w of splitRaw(t.text)) {
      if (HESITATIONS.has(w)) continue;
      words.push({
        text: w === 'colon' ? ':' : w,
        startMs: t.startMs,
        endMs: t.endMs,
        final: t.final,
        segment: t.segment,
        segmentClosed: t.segmentClosed,
        segmentSize: t.segmentSize,
      });
    }
  }

  // Step 2: prefixes, only when a numbered book base follows
  for (let i = 0; i < words.length - 1; i++) {
    const w = words[i]!;
    const n = PREFIX_WORDS[w.text];
    const next = words[i + 1]!.text;
    if (n !== undefined && NUMBERED_BOOK_BASES.has(next) && (n < 3 || next === 'john')) {
      w.text = String(n);
      w.prefix = true;
    }
  }

  // Step 3: number words
  const out: NTok[] = [];
  const texts = words.map((w) => w.text);
  for (let i = 0; i < words.length; ) {
    const w = words[i]!;
    if (w.prefix) {
      out.push(w);
      i += 1;
      continue;
    }
    const g = readNumberGroup(texts, i);
    // A group must not swallow a following prefix token ("two one john").
    if (g && !words.slice(i, i + g.len).some((x) => x.prefix)) {
      const last = words[i + g.len - 1]!;
      out.push({
        text: String(g.value),
        num: g.value,
        digits: g.digits,
        startMs: w.startMs,
        endMs: last.endMs,
        final: words.slice(i, i + g.len).every((x) => x.final),
        segment: w.segment,
        segmentClosed: last.segmentClosed,
        segmentSize: w.segmentSize,
      });
      i += g.len;
    } else {
      out.push(w);
      i += 1;
    }
  }
  return out;
}

/** Tokenises typed text (manual lookup) as one closed, final segment. */
export function tokensFromText(text: string, segment = 0): Token[] {
  const parts = text.split(/\s+/).filter(Boolean);
  return parts.map((w, i) => ({
    text: w,
    startMs: i * 100,
    endMs: i * 100 + 90,
    final: true,
    segment,
    segmentClosed: true,
    segmentSize: parts.length,
  }));
}

export function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (la > lb) i++;
    else if (lb > la) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (la - i) + (lb - j) <= 1;
}

export type BookMatch = { book: number; len: number; fuzzy: boolean; confidence: 'high' | 'low'; ambiguous: boolean };

/** Step 4: longest alias first, across up to four tokens. */
export function matchBook(toks: NTok[], i: number): BookMatch | null {
  for (const a of ALIAS_ENTRIES) {
    const n = a.tokens.length;
    if (n > 4 || i + n > toks.length) continue;
    let ok = true;
    for (let k = 0; k < n; k++) {
      const t = toks[i + k]!;
      const want = a.tokens[k]!;
      // Prefix digits must be prefix tokens, not verse numbers.
      if (/^\d$/.test(want) ? !(t.prefix && t.text === want) : t.text !== want) {
        ok = false;
        break;
      }
    }
    if (ok) return { book: a.book, len: n, fuzzy: false, confidence: a.confidence, ambiguous: a.ambiguous };
  }
  // Fuzzy: one edit, single-word aliases of six letters or more, never for common words.
  const t = toks[i];
  if (!t || t.num !== undefined || t.prefix || t.text.length < 5 || FUZZY_STOPLIST.has(t.text)) return null;
  for (const a of ALIAS_ENTRIES) {
    if (a.tokens.length !== 1 || a.tokens[0]!.length < 6 || a.ambiguous) continue;
    if (editDistanceAtMostOne(t.text, a.tokens[0]!)) {
      return { book: a.book, len: 1, fuzzy: true, confidence: 'low', ambiguous: false };
    }
  }
  return null;
}
