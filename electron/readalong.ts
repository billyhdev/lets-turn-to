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

export class ReadAlong {
  private readonly passage: string[];
  /** Word index where each verse ends (exclusive), for paging. */
  private readonly verseEnds: number[];
  private pos = 0;
  private readonly matched = new Set<number>();

  constructor(verses: { verse: number; text: string }[]) {
    this.passage = [];
    this.verseEnds = [];
    for (const v of verses) {
      this.passage.push(...words(v.text));
      this.verseEnds.push(this.passage.length);
    }
  }

  get length(): number {
    return this.passage.length;
  }

  get position(): number {
    return this.pos;
  }

  /** Feeds heard words. Returns true if the reader moved forward. */
  hear(text: string): boolean {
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

  finished(): boolean {
    const n = this.passage.length;
    if (n === 0) return false;
    const tailStart = Math.max(0, n - TAIL);
    let hits = 0;
    for (let j = tailStart; j < n; j++) if (this.matched.has(j)) hits++;
    return this.pos >= n - 1 && hits >= Math.min(TAIL_NEEDED, n - tailStart);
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
