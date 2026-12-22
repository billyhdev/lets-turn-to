// Replays saved transcript events through the real controller and scores them against hand labels.
// Reports per sermon: announced, correct, missed, wrong, false alarms, median and worst delay.
//   npm run replay            (all recordings/*.events.json that have a .labels.tsv)
//   npm run replay -- --misses  (also list each miss, wrong result and false alarm)

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BibleStore } from '../electron/bible/store';
import { type Clock, Controller } from '../electron/controller';
import type { TranscriptEvent } from '../electron/speech/engine';
import { BOOKS, formatRef } from '../parser/shared/books';
import { en } from '../parser/en';
import { ko } from '../parser/ko';
import type { LanguagePack, VerseRef } from '../parser/shared/types';

const DIR = join(import.meta.dirname, '..', 'recordings');
const MATCH_WINDOW_MS = 10_000; // a detection counts for a label if it fires within 10 s after it

class SimClock implements Clock {
  t = 0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private id = 1;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    this.timers.push({ at: this.t + ms, fn, id: this.id++ });
    return this.id - 1;
  };
  clearTimeout = (h: unknown) => {
    this.timers = this.timers.filter((x) => x.id !== h);
  };
  advanceTo(t: number) {
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at);
      const n = this.timers[0];
      if (!n || n.at > t) break;
      this.timers.shift();
      this.t = n.at;
      n.fn();
    }
    this.t = Math.max(this.t, t);
  }
}

function parseLabel(s: string): VerseRef {
  const b = [...BOOKS].sort((a, c) => c.name.length - a.name.length).find((x) => s.startsWith(x.name + ' '));
  const m = b && /^(\d+):(\d+)(?:-(\d+))?$/.exec(s.slice(b.name.length + 1).trim());
  if (!b || !m) throw new Error(`Bad label "${s}"`);
  return { book: b.id, chapter: Number(m[1]), verseStart: Number(m[2]), verseEnd: Number(m[3] ?? m[2]) };
}

type Detection = { ref: VerseRef; atMs: number; where: 'live' | 'pending' };

export function replay(events: TranscriptEvent[], bible: BibleStore, pack: LanguagePack = en): Detection[] {
  const clock = new SimClock();
  const found: Detection[] = [];
  let lastLive = '';
  let lastPending = '';
  const c = new Controller({
    bible,
    pack,
    clock,
    onState: (s) => {
      const l = s.live ? formatRef(s.live.ref) : '';
      const p = s.pending ? formatRef(s.pending.ref) : '';
      if (s.live && l !== lastLive) found.push({ ref: s.live.ref, atMs: clock.t, where: 'live' });
      if (s.pending && p !== lastPending) found.push({ ref: s.pending.ref, atMs: clock.t, where: 'pending' });
      lastLive = l;
      lastPending = p;
    },
  });
  for (const e of events) {
    // Audio time drives the clock; the event arrives when its audio ends.
    clock.advanceTo(e.endMs);
    c.onTranscript(e);
  }
  clock.advanceTo((events.at(-1)?.endMs ?? 0) + 5_000);
  return found;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
}

function main(): void {
  const showMisses = process.argv.includes('--misses');
  const bible = new BibleStore(join(import.meta.dirname, '..', 'data', 'bible.sqlite'));
  const names = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.events.json')).map((f) => f.replace('.events.json', '')) : [];
  if (!names.length) console.log('No recordings/*.events.json found. See recordings/README.md.');
  for (const name of names) {
    const labelsFile = join(DIR, `${name}.labels.tsv`);
    if (!existsSync(labelsFile)) {
      console.log(`${name}: no labels, skipped`);
      continue;
    }
    const events = JSON.parse(readFileSync(join(DIR, `${name}.events.json`), 'utf8')) as TranscriptEvent[];
    const labels = readFileSync(labelsFile, 'utf8')
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#'))
      .map((l) => {
        const [t = '0', ref = ''] = l.split('\t');
        return { atMs: Number(t) * 1000, ref: parseLabel(ref.trim()) };
      });
    const found = replay(events, bible, name.endsWith('.ko') ? ko : en);
    const used = new Set<number>();
    let correct = 0;
    let wrong = 0;
    const delays: number[] = [];
    const notes: string[] = [];
    for (const l of labels) {
      const i = found.findIndex((d, k) => !used.has(k) && d.atMs >= l.atMs - 2000 && d.atMs <= l.atMs + MATCH_WINDOW_MS);
      const d = found[i];
      if (!d) {
        notes.push(`MISS   ${(l.atMs / 1000).toFixed(1)}s ${formatRef(l.ref)}`);
        continue;
      }
      used.add(i);
      const same = d.ref.book === l.ref.book && d.ref.chapter === l.ref.chapter && d.ref.verseStart === l.ref.verseStart;
      if (same) {
        correct++;
        delays.push(Math.max(0, d.atMs - l.atMs));
      } else {
        wrong++;
        notes.push(`WRONG  ${(l.atMs / 1000).toFixed(1)}s expected ${formatRef(l.ref)}, got ${formatRef(d.ref)} (${d.where})`);
      }
    }
    const falseAlarms = found.filter((_, k) => !used.has(k));
    for (const f of falseAlarms) notes.push(`FALSE  ${(f.atMs / 1000).toFixed(1)}s ${formatRef(f.ref)} (${f.where})`);
    const missed = labels.length - correct - wrong;
    console.log(
      `${name}: announced ${labels.length}, correct ${correct}, missed ${missed}, wrong ${wrong}, false alarms ${falseAlarms.length}, ` +
        `delay median ${(median(delays) / 1000).toFixed(2)}s worst ${(Math.max(0, ...delays) / 1000).toFixed(2)}s`,
    );
    if (showMisses) for (const n of notes) console.log(`  ${n}`);
  }
}

if (process.argv[1]?.endsWith('replay-report.ts')) main();
