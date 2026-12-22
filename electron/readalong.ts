// Read-along: follows the pastor reading the displayed passage aloud.
// First version, to be tuned on recorded sermons (the plan assigns tuning to a review pass).
//  - progress: each heard word is looked for a few words ahead of the current position
//  - finished: the last words of the passage have been matched in order, allowing small differences
//  - paging: when the words on the current page are covered, the next page should show

import { editDistanceAtMostOne } from '../parser/en/normalise';

const LOOKAHEAD = 6;
const TAIL = 5;
const TAIL_NEEDED = 3; // of the last five words, allowing for mishearings and translation differences

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean);
}

function similar(a: string, b: string): boolean {
  return a === b || (a.length >= 4 && b.length >= 4 && editDistanceAtMostOne(a, b));
}

const HANGUL = /[\uac00-\ud7a3]/;
// Korean is followed syllable by syllable: engines space Korean words unpredictably and particles
// (이/가, 을/를) are often misheard, so a heard word is looked for inside the passage's syllables.
const KO_LOOKAHEAD = 20; // syllables
const KO_TAIL = 8;
const KO_TAIL_NEEDED = 4;

export class ReadAlong {
  private readonly passage: string[];
  /** Index where each verse ends (exclusive), for paging. */
  private readonly verseEnds: number[];
  private pos = 0;
  private readonly matched = new Set<number>();
  /** Korean passages are matched by syllable; the passage then holds one syllable per entry. */
  private readonly syllables: boolean;
  private readonly wordCount: number;

  constructor(verses: { verse: number; text: string }[]) {
    this.passage = [];
    this.verseEnds = [];
    this.syllables = verses.some((v) => HANGUL.test(v.text));
    let count = 0;
    for (const v of verses) {
      const ws = words(v.text);
      count += ws.length;
      if (this.syllables) this.passage.push(...ws.join('').split('').filter((c) => HANGUL.test(c)));
      else this.passage.push(...ws);
      this.verseEnds.push(this.passage.length);
    }
    this.wordCount = count;
  }

  /** Words in the passage (for the fallback timer). */
  get length(): number {
    return this.wordCount;
  }

  get position(): number {
    return this.pos;
  }

  /** Feeds heard words. Returns true if the reader moved forward. */
  hear(text: string): boolean {
    return this.syllables ? this.hearKorean(text) : this.hearWords(text);
  }

  private hearWords(text: string): boolean {
    let moved = false;
    for (const w of words(text)) {
      for (let j = this.pos; j < Math.min(this.passage.length, this.pos + LOOKAHEAD); j++) {
        if (similar(w, this.passage[j]!)) {
          this.matched.add(j);
          this.pos = j + 1;
          moved = true;
          break;
        }
      }
    }
    return moved;
  }

  private hearKorean(text: string): boolean {
    let moved = false;
    for (const w of words(text)) {
      const syl = w.split('').filter((c) => HANGUL.test(c));
      if (!syl.length) continue;
      // The whole word, or without its last syllable (a misheard particle) when it is long enough.
      const tries = syl.length >= 3 ? [syl, syl.slice(0, -1)] : [syl];
      // A single syllable is too common to move on its own unless it is the very next one.
      const reach = syl.length === 1 ? 1 : KO_LOOKAHEAD;
      found: for (const t of tries) {
        const last = Math.min(this.passage.length - t.length, this.pos + reach - 1);
        for (let j = this.pos; j <= last; j++) {
          if (t.every((c, k) => this.passage[j + k] === c)) {
            for (let k = 0; k < t.length; k++) this.matched.add(j + k);
            this.pos = j + t.length;
            moved = true;
            break found;
          }
        }
      }
    }
    return moved;
  }

  finished(): boolean {
    const n = this.passage.length;
    if (n === 0) return false;
    const [tail, needed, slack] = this.syllables ? [KO_TAIL, KO_TAIL_NEEDED, 2] : [TAIL, TAIL_NEEDED, 1];
    const tailStart = Math.max(0, n - tail);
    let hits = 0;
    for (let j = tailStart; j < n; j++) if (this.matched.has(j)) hits++;
    return this.pos >= n - slack && hits >= Math.min(needed, n - tailStart);
  }

  /** Index of the verse (0-based within the passage) the reader is in. */
  currentVerseIndex(): number {
    const i = this.verseEnds.findIndex((end) => this.pos < end);
    return i === -1 ? this.verseEnds.length - 1 : i;
  }
}

/** When a live verse hides. All values in milliseconds; adjustable in Settings. */
export type HideTiming = {
  /** Hold after the pastor finishes reading the passage. */
  readDoneHoldMs: number;
  /** Fallback timer: base time, plus perWordMs for each word, kept between minMs and maxMs. */
  baseMs: number;
  perWordMs: number;
  minMs: number;
  maxMs: number;
  /** False: the verse never hides on its own (only the clicker, operator, shortcut or a hide phrase). Default true. */
  autoHide?: boolean;
};

export const DEFAULT_HIDE_TIMING: HideTiming = {
  readDoneHoldMs: 4_000,
  baseMs: 5_000,
  perWordMs: 500,
  minMs: 12_000,
  maxMs: 90_000,
};

/** Timer fallback: by default 5 s plus 0.5 s per word, at least 12 s and at most 90 s. */
export function hideAfterMs(wordCount: number, t: HideTiming = DEFAULT_HIDE_TIMING): number {
  const max = Math.max(t.minMs, t.maxMs);
  return Math.min(max, Math.max(t.minMs, t.baseMs + t.perWordMs * wordCount));
}
