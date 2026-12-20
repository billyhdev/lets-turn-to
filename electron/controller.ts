// Session state machine: transcript in, verse cards out.
// Owns the timing rules (settle, consume, repeat guard, extension), the modes,
// navigation, corrections, the pending slot, history and hiding.
// No verse reaches the output without passing validation here.

import type { Counts, Intent, LanguagePack, ParserContext, Token, VerseRef } from '../parser/shared/types';
import { formatRef, isValidRef, sameRef } from '../parser/shared/books';
import { tokensFromText } from '../parser/en/normalise';
import type { TranscriptEvent } from './speech/engine';
import { type AppState, type Card, type CardText, initialState } from './state';
import { MAX_REMOTE_VERSES } from './apibible/content';
import { DEFAULT_HIDE_TIMING, type HideTiming, ReadAlong, hideAfterMs, words } from './readalong';

export const SETTLE_MS = 600;
export const WINDOW_MS = 12_000;
/** A single unbroken segment is still cut after this long. */
export const WINDOW_HARD_MS = 30_000;
export const REPEAT_GUARD_MS = 20_000;
export const EXTENSION_MS = 3_000;
export const CORRECTION_RECENT_MS = 15_000;
export const READ_DONE_HOLD_MS = DEFAULT_HIDE_TIMING.readDoneHoldMs;
const HISTORY_MAX = 20;
const NOTICES_MAX = 5;
const TAIL_CHARS = 200;

export interface BibleSource extends Counts {
  getVerses(translation: string, ref: VerseRef): { verse: number; text: string }[];
  translations(): { code: string; name: string; lang: 'en' | 'ko' }[];
  /** True for API.Bible translations, which are fetched when shown. */
  isRemote?(translation: string): boolean;
  /** Cached API.Bible text for ref, or null if it must be fetched. */
  remoteCached?(translation: string, ref: VerseRef): RemoteCardText | null;
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export type ControllerOptions = {
  bible: BibleSource;
  pack: LanguagePack;
  clock?: Clock;
  onState?: (s: AppState) => void;
  /** Phrases that hide the verse at once, e.g. "back to the slides". Empty by default. */
  dismissPhrases?: string[];
  /** When a live verse hides. Defaults to DEFAULT_HIDE_TIMING. */
  hideTiming?: HideTiming;
  /** Called when a card needs API.Bible text that is not cached; answer with fillRemote. */
  onNeedRemote?: (translation: string, ref: VerseRef) => void;
  initial?: Partial<AppState>;
};

type Settling = { key: string; since: number; confirmed: boolean; timer: unknown };

const RANGE_WORDS = new Set(['through', 'to', 'thru', 'and']);
const TENS_WORDS = new Set(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred']);

export class Controller {
  state: AppState;
  private readonly bible: BibleSource;
  private readonly pack: LanguagePack;
  private readonly clock: Clock;
  private readonly onState: (s: AppState) => void;
  private readonly dismissPhrases: string[];
  private hideTiming: HideTiming;
  private readonly onNeedRemote: (translation: string, ref: VerseRef) => void;

  // transcript buffer
  private finals: Token[] = [];
  private interim: Token[] = [];
  private segment = 0;
  private consumedUntilMs = -Infinity;
  private settling: Settling | null = null;
  private cutAtMs = NaN;

  // guards
  private lastFired: { ref: VerseRef; at: number; endMs: number; single: boolean } | null = null;
  private lastShownAt = -Infinity;
  private ctx: ParserContext = { book: null, chapter: null, lastVerse: null };

  // hiding
  private hideTimer: unknown = null;
  private readAlong: ReadAlong | null = null;
  private pageStarts: number[] = [];

  constructor(o: ControllerOptions) {
    this.bible = o.bible;
    this.pack = o.pack;
    this.clock = o.clock ?? realClock;
    this.onState = o.onState ?? (() => {});
    this.dismissPhrases = (o.dismissPhrases ?? []).map((p) => words(p).join(' ')).filter(Boolean);
    this.hideTiming = o.hideTiming ?? DEFAULT_HIDE_TIMING;
    this.onNeedRemote = o.onNeedRemote ?? (() => {});
    this.state = { ...initialState(), ...o.initial };
    // Keep only translations that exist (WEB may not have been imported; the API.Bible key may be gone).
    this.state.translations = this.usable(this.state.translations);
  }

  /** The chosen translations that exist, in order; the first English one if none do. */
  private usable(codes: string[]): string[] {
    const available = this.bible.translations();
    const ok = [...new Set(codes)].filter((c) => available.some((t) => t.code === c));
    if (ok.length) return ok;
    const firstEn = available.find((t) => t.lang === 'en' && !this.bible.isRemote?.(t.code)) ?? available[0];
    return firstEn ? [firstEn.code] : [];
  }

  // ---------------------------------------------------------------- transcript

  onTranscript(e: TranscriptEvent): void {
    const toks = this.toTokens(e);
    if (e.isFinal) {
      this.finals.push(...toks);
      this.interim = [];
      if (e.speechFinal) {
        const seg = this.finals.filter((t) => t.segment === this.segment);
        for (const t of seg) {
          t.segmentClosed = true;
          t.segmentSize = seg.length;
        }
        this.segment++;
      }
      if (e.text) this.heardFinal(e.text);
    } else {
      this.interim = toks; // an empty interim retracts the previous one
    }
    this.trimWindow(Math.max(e.endMs, this.finals[this.finals.length - 1]?.endMs ?? 0));
    this.state.transcriptTail = [...this.finals, ...this.interim]
      .map((t) => t.text)
      .join(' ')
      .slice(-TAIL_CHARS);
    this.process(true);
    this.emit();
  }

  /**
   * Keeps the last 12 seconds, trimming whole paused segments so a reference is never cut in half
   * ("first john" losing "first"). A segment longer than the hard cap is cut by time, and anything
   * starting at the cut is ignored.
   */
  private trimWindow(latest: number): void {
    const keepFrom = latest - WINDOW_MS;
    const hardFrom = latest - WINDOW_HARD_MS;
    const segEnd = new Map<number, number>();
    for (const t of this.finals) segEnd.set(t.segment!, Math.max(segEnd.get(t.segment!) ?? -Infinity, t.endMs));
    const recentSegment = (t: Token) => (segEnd.get(t.segment!) ?? -Infinity) >= keepFrom;
    const cutByCap = this.finals.some((t) => recentSegment(t) && t.endMs < hardFrom);
    this.finals = this.finals.filter((t) => recentSegment(t) && t.endMs >= hardFrom);
    if (cutByCap && this.finals[0]) this.cutAtMs = this.finals[0].startMs;
  }

  private toTokens(e: TranscriptEvent): Token[] {
    const base = { final: e.isFinal, segment: this.segment, segmentClosed: false };
    if (e.words?.length) return e.words.map((w) => ({ ...base, text: w.text, startMs: w.startMs, endMs: w.endMs }));
    const parts = e.text.split(/\s+/).filter(Boolean);
    const step = parts.length ? (e.endMs - e.startMs) / parts.length : 0;
    return parts.map((text, i) => ({ ...base, text, startMs: e.startMs + i * step, endMs: e.startMs + (i + 1) * step }));
  }

  private window(): Token[] {
    return [...this.finals, ...this.interim].filter((t) => t.startMs >= this.consumedUntilMs);
  }

  private lastFinalEnd(): number {
    return this.finals[this.finals.length - 1]?.endMs ?? -Infinity;
  }

  private parseWindow(): Intent[] {
    const intents = this.pack.parse(this.window(), this.parserContext(), this.bible);
    // Never act on something that starts exactly where the window was cut.
    return intents.filter((i) => i.startMs !== this.cutAtMs);
  }

  /** The most recently spoken context (not whatever card happens to be on screen). */
  private parserContext(): ParserContext {
    return { ...this.ctx };
  }

  /** True when an intent touches unsettled text: interim words, or a final that may still grow. */
  private unsettled(intent: Intent): boolean {
    if (intent.endMs > this.lastFinalEnd()) return true;
    // "romans eight twenty" as a final without a pause: the next final may add "eight".
    const toks = this.window();
    const last = toks[toks.length - 1];
    if (last && last.endMs === intent.endMs && !last.segmentClosed && TENS_WORDS.has(last.text.toLowerCase())) return true;
    return false;
  }

  private process(newEvent: boolean): void {
    this.tryExtension();
    const intents = this.parseWindow();
    if (this.settling && !intents.some((i) => i.kind !== 'context' && settleKey(i) === this.settling!.key)) this.cancelSettle();
    for (const intent of intents) {
      if (intent.kind === 'context') {
        // Context never consumes tokens: a longer reference may still grow out of them.
        this.ctx = { book: intent.book, chapter: intent.chapter, lastVerse: null, low: intent.confidence === 'low' };
        this.state.context = { book: intent.book, chapter: intent.chapter };
        continue;
      }
      if (!this.unsettled(intent)) {
        this.cancelSettle();
        this.fire(intent);
        continue;
      }
      // Wait SETTLE_MS, and fire only if a later event still contains it.
      const key = settleKey(intent);
      const now = this.clock.now();
      if (!this.settling || this.settling.key !== key) {
        this.cancelSettle();
        const timer = this.clock.setTimeout(() => this.onSettleTimer(), SETTLE_MS);
        this.settling = { key, since: now, confirmed: false, timer };
      } else if (newEvent) {
        this.settling.confirmed = true;
        if (now - this.settling.since >= SETTLE_MS) {
          this.cancelSettle();
          this.fire(intent);
          continue;
        }
      }
      break; // later intents wait behind this one
    }
  }

  private onSettleTimer(): void {
    const st = this.settling;
    if (!st) return;
    st.timer = null;
    if (!st.confirmed) return; // wait for the next event to confirm
    const intent = this.parseWindow().find((i) => i.kind !== 'context' && settleKey(i) === st.key);
    this.settling = null;
    if (intent) {
      this.fire(intent);
      this.emit();
    }
  }

  private cancelSettle(): void {
    if (this.settling?.timer) this.clock.clearTimeout(this.settling.timer);
    this.settling = null;
  }

  /** "John 3:16 ... through 18" said just after the single verse fired. */
  private tryExtension(): void {
    const lf = this.lastFired;
    if (!lf || !lf.single || this.clock.now() - lf.at > EXTENSION_MS) return;
    const toks = this.window();
    const first = toks[0];
    if (!first || !RANGE_WORDS.has(first.text.toLowerCase())) return;
    // Re-parse the real tokens behind a synthetic "verse N", so timings stay true.
    const lead: Token[] = [
      { text: 'verse', startMs: first.startMs - 2, endMs: first.startMs - 2, final: true },
      { text: String(lf.ref.verseStart), startMs: first.startMs - 1, endMs: first.startMs - 1, final: true },
    ];
    const rest = this.pack.parse([...lead, ...toks], { book: lf.ref.book, chapter: lf.ref.chapter, lastVerse: lf.ref.verseStart }, this.bible)[0];
    if (!rest || rest.kind !== 'verseInContext' || rest.verseStart !== lf.ref.verseStart || rest.verseEnd <= rest.verseStart) return;
    // Only once every word of the range is final.
    if (toks.some((t) => t.endMs <= rest.endMs && !t.final) || this.unsettled(rest)) return;
    const ref = { ...lf.ref, verseEnd: rest.verseEnd };
    if (!isValidRef(ref, this.bible)) return;
    this.consumedUntilMs = rest.endMs;
    this.lastFired = { ...lf, ref, single: false };
    const confidence = rest.confidence;
    const live = this.state.live;
    const pending = this.state.pending;
    if (live && sameRef(live.ref, lf.ref)) {
      const card = this.card(ref, live.heardAs, confidence);
      if (!card) return;
      if (confidence === 'high' && this.state.mode === 'auto') this.putLive(card, true);
      else this.state.pending = card; // a long range waits for the operator; the single verse stays up
    } else if (pending && sameRef(pending.ref, lf.ref)) {
      const card = this.card(ref, pending.heardAs, pending.confidence === 'low' ? 'low' : confidence);
      if (card) this.state.pending = card;
    }
  }

  // ---------------------------------------------------------------- firing

  private fire(intent: Intent): void {
    this.consumedUntilMs = Math.max(this.consumedUntilMs, intent.endMs);
    switch (intent.kind) {
      case 'reference':
        this.offer(intent.ref, intent.confidence, intent.heardAs);
        break;
      case 'verseInContext':
        this.offer(
          { book: intent.book, chapter: intent.chapter, verseStart: intent.verseStart, verseEnd: intent.verseEnd },
          intent.confidence,
          intent.heardAs,
        );
        break;
      case 'navigate':
        this.navigate(intent.action);
        break;
      case 'correction':
        this.correct(intent.replacement);
        break;
      case 'context':
        break;
    }
  }

  private resolve(intent: Intent): { ref: VerseRef; confidence: 'high' | 'low'; heardAs: string } | null {
    if (intent.kind === 'reference') return { ref: intent.ref, confidence: intent.confidence, heardAs: intent.heardAs };
    if (intent.kind === 'verseInContext') {
      return {
        ref: { book: intent.book, chapter: intent.chapter, verseStart: intent.verseStart, verseEnd: intent.verseEnd },
        confidence: intent.confidence,
        heardAs: intent.heardAs,
      };
    }
    return null;
  }

  /** A new reference from speech: validate, apply the repeat guard and the mode. */
  private offer(ref: VerseRef, confidence: 'high' | 'low', heardAs: string): void {
    if (!isValidRef(ref, this.bible)) return;
    const now = this.clock.now();
    if (this.lastFired && sameRef(this.lastFired.ref, ref) && now - this.lastFired.at < REPEAT_GUARD_MS) return;
    const card = this.card(ref, heardAs, confidence);
    if (!card) return;
    this.lastFired = { ref, at: now, endMs: this.consumedUntilMs, single: ref.verseStart === ref.verseEnd };
    if (this.state.mode === 'auto' && confidence === 'high') this.putLive(card);
    else this.state.pending = card;
    this.ctx = { book: ref.book, chapter: ref.chapter, lastVerse: ref.verseEnd, low: confidence === 'low' };
  }

  private correct(replacement: Intent): void {
    const r = this.resolve(replacement);
    if (!r) return;
    const recent = this.clock.now() - this.lastShownAt <= CORRECTION_RECENT_MS || this.state.pending !== null;
    if (!recent) {
      this.offer(r.ref, r.confidence, r.heardAs);
      return;
    }
    if (!isValidRef(r.ref, this.bible)) return;
    const card = this.card(r.ref, r.heardAs, r.confidence);
    if (!card) return;
    this.lastFired = { ref: r.ref, at: this.clock.now(), endMs: this.consumedUntilMs, single: r.ref.verseStart === r.ref.verseEnd };
    if (this.state.live && r.confidence === 'high' && this.state.mode === 'auto') {
      // Replace in place and drop the wrong reference from history.
      const wrong = this.state.live.ref;
      this.state.history = this.state.history.filter((h, i) => !(i === 0 && sameRef(h, wrong)));
      this.putLive(card);
    } else {
      this.state.pending = card;
      this.ctx = { book: r.ref.book, chapter: r.ref.chapter, lastVerse: r.ref.verseEnd, low: r.confidence === 'low' };
    }
  }

  private navigate(action: 'next' | 'previous'): void {
    const target = this.state.live ? 'live' : this.state.pending ? 'pending' : null;
    if (!target) return;
    const cur = (this.state.live ?? this.state.pending)!;
    const ref = stepRef(cur.ref, action, this.bible);
    if (!ref) return;
    // Navigating from an unconfirmed card keeps it unconfirmed.
    const confidence = target === 'pending' ? cur.confidence : 'high';
    const card = this.card(ref, action === 'next' ? 'next verse' : 'previous verse', confidence);
    if (!card) return;
    this.lastFired = { ref, at: this.clock.now(), endMs: this.consumedUntilMs, single: true };
    if (target === 'live') this.putLive(card);
    else {
      this.state.pending = card;
      this.ctx = { book: ref.book, chapter: ref.chapter, lastVerse: ref.verseEnd, low: confidence === 'low' };
    }
  }

  // ---------------------------------------------------------------- cards

  /**
   * Builds a card with the chosen translations in their on-screen order. Returns null if the first
   * translation lacks any verse of ref; a later one that lacks a verse is left off (never mismatched).
   * API.Bible texts not yet cached are marked loading and requested (see fillRemote).
   */
  private card(ref: VerseRef, heardAs: string, confidence: 'high' | 'low'): Card | null {
    const names = new Map(this.bible.translations().map((t) => [t.code, t]));
    const texts: CardText[] = [];
    const want = ref.verseEnd - ref.verseStart + 1;
    const requests: string[] = [];
    for (const [i, code] of this.state.translations.entries()) {
      const info = names.get(code);
      const name = info?.name ?? code;
      const missing = (why: string) => {
        if (i === 0) this.notice(`${why} Not shown.`);
        else this.notice(`${why} Left off the screen.`);
      };
      if (this.bible.isRemote?.(code)) {
        if (want > MAX_REMOTE_VERSES) {
          missing(`${code} can show at most ${MAX_REMOTE_VERSES} verses at a time; ${formatRef(ref)} is ${want}.`);
          if (i === 0) return null;
          continue;
        }
        const cached = this.bible.remoteCached?.(code, ref);
        // API.Bible translations may leave out a verse (with a footnote) or join verses: show what they give.
        if (cached && cached.verses.length > 0) texts.push(remoteText(code, cached));
        else {
          // Shown once the text arrives (fillRemote); the projector waits until then.
          texts.push({ lang: info?.lang ?? 'en', translation: code, translationName: code, verses: [], loading: true });
          requests.push(code);
        }
        continue;
      }
      const verses = this.bible.getVerses(code, ref);
      if (verses.length !== want) {
        missing(`${name} has no text for part of ${formatRef(ref)}.`);
        if (i === 0) return null;
        continue;
      }
      texts.push({ lang: info?.lang ?? 'en', translation: code, translationName: name, verses });
    }
    if (!texts.length) return null;
    for (const code of requests) this.onNeedRemote(code, ref);
    return { ref, label: { en: formatRef(ref, 'en'), ko: formatRef(ref, 'ko') }, texts, heardAs, confidence };
  }

  private putLive(card: Card, keepPage = false): void {
    const prev = this.state.live;
    this.state.live = {
      ...card,
      page: keepPage && prev ? prev.page : 1,
      pages: keepPage && prev ? prev.pages : 1,
      shownAt: this.clock.now(),
    };
    if (!this.state.history.length || !sameRef(this.state.history[0], card.ref)) {
      this.state.history = [card.ref, ...this.state.history].slice(0, HISTORY_MAX);
    }
    if (this.state.pending && sameRef(this.state.pending.ref, card.ref)) this.state.pending = null;
    this.state.blanked = false;
    this.lastShownAt = this.clock.now();
    this.ctx = { book: card.ref.book, chapter: card.ref.chapter, lastVerse: card.ref.verseEnd, low: false };
    this.pageStarts = [];
    this.readAlong = new ReadAlong(readingText(card));
    this.armHideTimer();
  }

  // ---------------------------------------------------------------- API.Bible text

  /**
   * API.Bible text arrived (or failed) for cards waiting on it. On failure, or if verses are missing,
   * the text is replaced by a built-in English translation not already on the card, or left off.
   */
  fillRemote(translation: string, ref: VerseRef, result: RemoteCardText | { error: string }): void {
    const want = ref.verseEnd - ref.verseStart + 1;
    const slot = (c: Card | null) =>
      c && sameRef(c.ref, ref) ? c.texts.findIndex((t) => t.translation === translation && t.loading) : -1;
    const liveAt = slot(this.state.live);
    const pendingAt = slot(this.state.pending);
    if (liveAt < 0 && pendingAt < 0) return;

    const ok = !('error' in result) && result.verses.length > 0;
    const replacement = (card: Card): CardText | null => {
      if (ok) return remoteText(translation, result as RemoteCardText);
      const fallback = this.bible
        .translations()
        .find((t) => t.lang === 'en' && !this.bible.isRemote?.(t.code) && !card.texts.some((x) => x.translation === t.code));
      const verses = fallback ? this.bible.getVerses(fallback.code, ref) : [];
      return fallback && verses.length === want ? { lang: 'en', translation: fallback.code, translationName: fallback.name, verses } : null;
    };
    const apply = (card: Card, at: number): boolean => {
      const t = replacement(card);
      if (t) card.texts[at] = t;
      else card.texts.splice(at, 1);
      return card.texts.length > 0;
    };

    if (!ok) {
      const why = 'error' in result ? result.error : `${translation} has no text for part of ${formatRef(ref)}`;
      const sample = this.state.live && liveAt >= 0 ? this.state.live : this.state.pending!;
      const t = replacement(sample);
      this.notice(`Could not show ${translation} for ${formatRef(ref)}: ${why}.${t ? ` Showing ${t.translationName} instead.` : ''}`);
    }

    const live = this.state.live;
    if (live && liveAt >= 0) {
      if (apply(live, liveAt)) {
        live.page = 1;
        live.pages = 1;
        this.pageStarts = [];
        this.readAlong = new ReadAlong(readingText(live));
        this.armHideTimer();
      } else this.clear();
    }
    const pending = this.state.pending;
    if (pending && pendingAt >= 0 && !apply(pending, pendingAt)) this.state.pending = null;
    this.emit();
  }

  // ---------------------------------------------------------------- hiding

  /** New timings apply from the next time the timer is set (a new verse, page or reading progress). */
  setHideTiming(t: HideTiming): void {
    this.hideTiming = t;
    // Turning auto-hide off keeps the verse that is up now on screen too.
    if (t.autoHide === false && this.hideTimer !== null) {
      this.clock.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private armHideTimer(ms?: number): void {
    if (this.hideTimer !== null) this.clock.clearTimeout(this.hideTimer);
    this.hideTimer = null;
    if (this.hideTiming.autoHide === false) return;
    const delay = ms ?? hideAfterMs(this.readAlong?.length ?? 0, this.hideTiming);
    this.hideTimer = this.clock.setTimeout(() => {
      this.hideTimer = null;
      this.state.live = null;
      this.readAlong = null;
      this.emit();
    }, delay);
  }

  private heardFinal(text: string): void {
    const said = words(text).join(' ');
    if (this.state.live && this.dismissPhrases.some((p) => said.includes(p))) {
      this.clear();
      return;
    }
    const ra = this.readAlong;
    const live = this.state.live;
    if (!ra || !live) return;
    if (!ra.hear(text)) return;
    // Paging: once the reader is past the verses of this page, show the next.
    const verse = live.ref.verseStart + ra.currentVerseIndex();
    if (this.pageStarts.length > 1) {
      const page = this.pageStarts.filter((s) => s <= verse).length;
      if (page > live.page) live.page = Math.min(page, live.pages);
    }
    if (ra.finished()) this.armHideTimer(this.hideTiming.readDoneHoldMs);
    else this.armHideTimer(); // progress pauses the fallback timer
  }

  // ---------------------------------------------------------------- operator commands

  /** Manual typed lookup: same parser, Enter sends straight to live. */
  lookup(text: string): boolean {
    const intents = this.pack.parse(tokensFromText(text), this.parserContext(), this.bible);
    for (const i of intents) {
      if (i.kind === 'context') {
        this.ctx = { book: i.book, chapter: i.chapter, lastVerse: null };
        this.state.context = { book: i.book, chapter: i.chapter };
      }
    }
    const last = [...intents].reverse().find((i) => i.kind !== 'context');
    let ref: VerseRef | null = null;
    if (last) {
      const inner = last.kind === 'correction' ? last.replacement : last;
      if (inner.kind === 'navigate') {
        this.navigate(inner.action);
        this.emit();
        return true;
      }
      ref = this.resolve(inner)?.ref ?? null;
    }
    if (!ref || !isValidRef(ref, this.bible)) {
      this.notice(`No verse found in "${text}".`);
      this.emit();
      return false;
    }
    const card = this.card(ref, text, 'high');
    if (!card) {
      this.emit();
      return false;
    }
    this.putLive(card);
    this.emit();
    return true;
  }

  /** Picked by hand from book, chapter and verse: no parsing, straight to live. */
  showRef(ref: VerseRef): boolean {
    if (!isValidRef(ref, this.bible)) {
      const label = Number.isInteger(ref.book) && ref.book >= 1 && ref.book <= 66 ? formatRef(ref) : 'That verse';
      this.notice(`${label} is not in the Bible text.`);
      this.emit();
      return false;
    }
    const card = this.card(ref, 'picked', 'high');
    if (card) this.putLive(card);
    this.emit();
    return !!card;
  }

  show(): void {
    if (!this.state.pending) return;
    const card = this.state.pending;
    this.state.pending = null;
    this.putLive(card);
    this.emit();
  }

  dismiss(): void {
    this.state.pending = null;
    this.emit();
  }

  /** Operator Next: pages before verses. */
  next(): void {
    const live = this.state.live;
    if (live && live.page < live.pages) {
      live.page++;
      this.armHideTimer();
    } else this.navigate('next');
    this.emit();
  }

  previous(): void {
    const live = this.state.live;
    if (live && live.page > 1) live.page--;
    else this.navigate('previous');
    this.emit();
  }

  /**
   * Clicker forward (Page Down): turns to the next page of the passage, and hides it after the last page.
   * Returns true when it hid the verse.
   */
  clickerForward(): boolean {
    const live = this.state.live;
    if (live && live.page < live.pages) {
      live.page++;
      this.armHideTimer();
      this.emit();
      return false;
    }
    this.clear();
    return true;
  }

  /** Clicker back (Page Up): goes back a page, and hides the verse from the first page. */
  clickerBack(): boolean {
    const live = this.state.live;
    if (live && live.page > 1) {
      live.page--;
      this.armHideTimer();
      this.emit();
      return false;
    }
    this.clear();
    return true;
  }

  blank(): void {
    this.state.blanked = !this.state.blanked;
    this.emit();
  }

  clear(): void {
    if (this.hideTimer !== null) this.clock.clearTimeout(this.hideTimer);
    this.hideTimer = null;
    this.state.live = null;
    this.readAlong = null;
    this.emit();
  }

  showHistory(index: number): void {
    const ref = this.state.history[index];
    if (!ref || !isValidRef(ref, this.bible)) return;
    const card = this.card(ref, 'history', 'high');
    if (card) this.putLive(card);
    this.emit();
  }

  setMode(mode: 'auto' | 'ask'): void {
    this.state.mode = mode;
    this.emit();
  }

  /** Which translations appear on screen, top to bottom. Rebuilds the cards on screen and waiting. */
  setTranslations(codes: string[]): void {
    this.state.translations = this.usable(codes);
    if (this.state.live) {
      const card = this.card(this.state.live.ref, this.state.live.heardAs, this.state.live.confidence);
      if (card) this.putLive(card);
      else this.clear();
    }
    if (this.state.pending) this.state.pending = this.card(this.state.pending.ref, this.state.pending.heardAs, this.state.pending.confidence);
    this.emit();
  }

  /** English translation above an optional Korean one (the original two-language setting). */
  setTranslation(primary: string, secondary: string | null): void {
    this.setTranslations(secondary ? [primary, secondary] : [primary]);
  }

  /** The output window reports how the live card was split into pages. */
  setPages(pages: number, pageStarts: number[]): void {
    if (!this.state.live) return;
    this.state.live.pages = Math.max(1, pages);
    this.state.live.page = Math.min(this.state.live.page, this.state.live.pages);
    this.pageStarts = pageStarts;
    this.emit();
  }

  /** Called when listening stops: forget the transcript but keep what is on screen. */
  resetTranscript(): void {
    this.cancelSettle();
    this.finals = [];
    this.interim = [];
    this.consumedUntilMs = -Infinity;
    this.cutAtMs = NaN;
    this.lastFired = this.lastFired ? { ...this.lastFired, single: false } : null;
    this.state.transcriptTail = '';
    this.emit();
  }

  notice(text: string): void {
    this.state.notices = [...this.state.notices, text].slice(-NOTICES_MAX);
  }

  patch(p: Partial<AppState>): void {
    Object.assign(this.state, p);
    this.emit();
  }

  private emit(): void {
    this.onState(this.state);
  }
}

function settleKey(i: Intent): string {
  switch (i.kind) {
    case 'reference':
      // The range end may still grow ("16" -> "16 through 18"), so it is not part of the key.
      return `r:${i.ref.book}:${i.ref.chapter}:${i.ref.verseStart}`;
    case 'verseInContext':
      return `v:${i.verseStart}`;
    case 'navigate':
      return `n:${i.action}:${i.startMs}`;
    case 'correction':
      return `c:${settleKey(i.replacement)}`;
    case 'context':
      return `x:${i.book}:${i.chapter}`;
  }
}

/** Next/previous verse; rolls across chapters, stops at the ends of the book. */
export function stepRef(ref: VerseRef, action: 'next' | 'previous', counts: Counts): VerseRef | null {
  if (action === 'next') {
    const v = ref.verseEnd + 1;
    if (v <= counts.verses(ref.book, ref.chapter)) return { ...ref, verseStart: v, verseEnd: v };
    if (ref.chapter < counts.chapters(ref.book)) return { ...ref, chapter: ref.chapter + 1, verseStart: 1, verseEnd: 1 };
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

/** API.Bible text as the controller needs it. */
export type RemoteCardText = {
  verses: { verse: number; text: string; label?: string }[];
  footnotes: { verse: number; text: string }[];
  copyright: string;
  fumsToken: string;
};

function remoteText(code: string, r: RemoteCardText): CardText {
  return {
    lang: 'en',
    translation: code,
    translationName: code, // the abbreviation goes with every verse
    verses: r.verses,
    notice: r.copyright || undefined,
    footnotes: r.footnotes.length ? r.footnotes : undefined,
    fumsToken: r.fumsToken || undefined,
  };
}

/** The text the pastor is expected to read aloud: the first English one that has arrived. */
function readingText(card: Card): { verse: number; text: string }[] {
  const ready = card.texts.filter((t) => !t.loading);
  return (ready.find((t) => t.lang === 'en') ?? ready[0])?.verses ?? [];
}
