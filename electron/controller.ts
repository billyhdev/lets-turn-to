// Session state machine: transcript in, verse cards out.
// Owns the timing rules (settle, consume, repeat guard, extension), the modes,
// navigation, corrections, the pending slot, history and hiding.
// No verse reaches the output without passing validation here.

import type { Counts, Intent, LanguagePack, ParserContext, Token, VerseRef } from '../parser/shared/types';
import { formatRef, isValidRef, sameRef } from '../parser/shared/books';
import { tokensFromText } from '../parser/en/normalise';
import { ko, tokensFromText as koTokensFromText } from '../parser/ko';
import { type VoiceCommands, compactKorean, normaliseCommands, saidPhrase } from '../parser/shared/commands';
import type { TranscriptEvent } from './speech/engine';
import { type AppState, type Card, type CardText, initialState } from './state';
import { MAX_REMOTE_VERSES } from './apibible/content';
import { DEFAULT_HIDE_TIMING, type HideTiming, ReadAlong, hideAfterMs } from './readalong';

export const SETTLE_MS = 600;
export const WINDOW_MS = 12_000;
/** A single unbroken segment is still cut after this long. */
export const WINDOW_HARD_MS = 30_000;
export const REPEAT_GUARD_MS = 20_000;
export const EXTENSION_MS = 3_000;
export const CORRECTION_RECENT_MS = 15_000;
export const READ_DONE_HOLD_MS = DEFAULT_HIDE_TIMING.readDoneHoldMs;
/** With an interpreter, the same reference said in the other language this long after is not shown again. */
export const INTERPRETER_GUARD_MS = 60_000;
/** An interpreter's "next verse" this long after the pastor's "다음 절" is the same request, not a second one. */
export const INTERPRETER_NAV_MS = 20_000;
const HISTORY_MAX = 20;
const NOTICES_MAX = 5;
const TAIL_CHARS = 200;

type ListedBible = { code: string; name: string; lang: 'en' | 'ko'; notice?: string | null };

export interface BibleSource extends Counts {
  getVerses(translation: string, ref: VerseRef): { verse: number; text: string }[];
  /** notice: the credit a built-in text must carry on screen. API.Bible texts bring their own. */
  translations(): ListedBible[];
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
  /** Phrases that hide the verse at once, e.g. "back to the slides". Added to commands.hide. */
  dismissPhrases?: string[];
  /** Spoken commands (Settings). The defaults when absent. */
  commands?: Partial<VoiceCommands>;
  /** When a live verse hides. Defaults to DEFAULT_HIDE_TIMING. */
  hideTiming?: HideTiming;
  /** Called when a card needs API.Bible text that is not cached; answer with fillRemote. */
  onNeedRemote?: (translation: string, ref: VerseRef) => void;
  initial?: Partial<AppState>;
};

type NavAction = 'next' | 'previous' | 'nextPage' | 'previousPage';

type Settling = { key: string; since: number; confirmed: boolean; timer: unknown };

/** One transcript (one speech engine): the pastor in English, or in Korean, or the interpreter. */
type Stream = {
  id: string;
  pack: LanguagePack;
  finals: Token[];
  interim: Token[];
  segment: number;
  consumedUntilMs: number;
  settling: Settling | null;
  cutAtMs: number;
  tail: string;
};

const newStream = (id: string, pack: LanguagePack): Stream => ({
  id,
  pack,
  finals: [],
  interim: [],
  segment: 0,
  consumedUntilMs: -Infinity,
  settling: null,
  cutAtMs: NaN,
  tail: '',
});

const HANGUL = /[\uac00-\ud7a3]/;

const RANGE_WORDS = new Set(['through', 'to', 'thru', 'and']);
/** "부터 18절까지" or "18절까지" after a pause: the end of a range whose first verse has already fired. */
const KO_RANGE_END = /^(에서부터|부터|에서)?([\d영일이삼사오육륙칠팔구십백열스물무서른마흔쉰예순여든아한두세네다섯곱덟홉]+)절(말씀)?까지/;
const TENS_WORDS = new Set(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred']);

export class Controller {
  state: AppState;
  private readonly bible: BibleSource;
  private readonly pack: LanguagePack;
  private readonly clock: Clock;
  private readonly onState: (s: AppState) => void;
  private commands: VoiceCommands;
  private hideTiming: HideTiming;
  private readonly onNeedRemote: (translation: string, ref: VerseRef) => void;

  // transcripts: one per speech engine ('main' unless setStreams says otherwise)
  private streams: Stream[];

  // guards
  private lastFired: { ref: VerseRef; at: number; endMs: number; single: boolean; stream: string } | null = null;
  /** Every reference shown from speech recently, for the interpreter guard. */
  private recentFires: { ref: VerseRef; at: number; stream: string }[] = [];
  /** Spoken next/previous not yet echoed by the other language. */
  private recentNavs: { action: NavAction; at: number; stream: string }[] = [];
  private lastShownAt = -Infinity;
  private ctx: ParserContext = { book: null, chapter: null, lastVerse: null };

  // hiding
  private hideTimer: unknown = null;
  /** One per language being followed: the pastor reads one text, the interpreter the other. */
  private readAlongs = new Map<string, ReadAlong>();
  private pageStarts: number[] = [];

  constructor(o: ControllerOptions) {
    this.bible = o.bible;
    this.pack = o.pack;
    this.streams = [newStream('main', o.pack)];
    this.clock = o.clock ?? realClock;
    this.onState = o.onState ?? (() => {});
    const c = normaliseCommands(o.commands);
    this.commands = { ...c, hide: [...c.hide, ...(o.dismissPhrases ?? [])] };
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

  /**
   * Which transcripts feed the controller, e.g. [{id:'ko', pack: ko}, {id:'en', pack: en}] for a Korean
   * sermon with an English interpreter. Resets the transcripts but keeps what is on screen.
   */
  setStreams(list: { id: string; pack: LanguagePack }[]): void {
    for (const st of this.streams) this.cancelSettle(st);
    this.streams = (list.length ? list : [{ id: 'main', pack: this.pack }]).map((x) => newStream(x.id, x.pack));
    this.recentNavs = [];
    this.rebuildReadAlongs();
    this.updateTail();
    this.emit();
  }

  private stream(id: string): Stream {
    return this.streams.find((x) => x.id === id) ?? this.streams[0]!;
  }

  private get interpreted(): boolean {
    return this.streams.length > 1;
  }

  onTranscript(e: TranscriptEvent, streamId = 'main'): void {
    const st = this.stream(streamId);
    const toks = this.toTokens(st, e);
    if (e.isFinal) {
      st.finals.push(...toks);
      st.interim = [];
      if (e.speechFinal) {
        const seg = st.finals.filter((t) => t.segment === st.segment);
        for (const t of seg) {
          t.segmentClosed = true;
          t.segmentSize = seg.length;
        }
        st.segment++;
      }
      if (e.text) this.heardFinal(st, e.text);
    } else {
      st.interim = toks; // an empty interim retracts the previous one
    }
    this.trimWindow(st, Math.max(e.endMs, st.finals[st.finals.length - 1]?.endMs ?? 0));
    const said = [...st.finals, ...st.interim].map((t) => t.text).join(' ');
    st.tail = this.shown(st, said).slice(-TAIL_CHARS);
    this.updateTail();
    this.process(st, true);
    this.emit();
  }

  /** What was heard, as the operator should see it. */
  private shown(st: Stream, said: string): string {
    return st.pack.showTranscript?.(said) ?? said;
  }

  private updateTail(): void {
    if (!this.interpreted) {
      this.state.transcriptTail = this.streams[0]!.tail;
      return;
    }
    const half = Math.floor(TAIL_CHARS / this.streams.length);
    this.state.transcriptTail = this.streams
      .filter((x) => x.tail)
      .map((x) => `${x.id.toUpperCase()}: ${x.tail.slice(-half)}`)
      .join('  ·  ');
  }

  /**
   * Keeps the last 12 seconds, trimming whole paused segments so a reference is never cut in half
   * ("first john" losing "first"). A segment longer than the hard cap is cut by time, and anything
   * starting at the cut is ignored.
   */
  private trimWindow(st: Stream, latest: number): void {
    const keepFrom = latest - WINDOW_MS;
    const hardFrom = latest - WINDOW_HARD_MS;
    const segEnd = new Map<number, number>();
    for (const t of st.finals) segEnd.set(t.segment!, Math.max(segEnd.get(t.segment!) ?? -Infinity, t.endMs));
    const recentSegment = (t: Token) => (segEnd.get(t.segment!) ?? -Infinity) >= keepFrom;
    const cutByCap = st.finals.some((t) => recentSegment(t) && t.endMs < hardFrom);
    st.finals = st.finals.filter((t) => recentSegment(t) && t.endMs >= hardFrom);
    if (cutByCap && st.finals[0]) st.cutAtMs = st.finals[0].startMs;
  }

  private toTokens(st: Stream, e: TranscriptEvent): Token[] {
    const base = { final: e.isFinal, segment: st.segment, segmentClosed: false };
    if (e.words?.length) return e.words.map((w) => ({ ...base, text: w.text, startMs: w.startMs, endMs: w.endMs }));
    const parts = e.text.split(/\s+/).filter(Boolean);
    const step = parts.length ? (e.endMs - e.startMs) / parts.length : 0;
    return parts.map((text, i) => ({ ...base, text, startMs: e.startMs + i * step, endMs: e.startMs + (i + 1) * step }));
  }

  private window(st: Stream): Token[] {
    return [...st.finals, ...st.interim].filter((t) => t.startMs >= st.consumedUntilMs);
  }

  private lastFinalEnd(st: Stream): number {
    return st.finals[st.finals.length - 1]?.endMs ?? -Infinity;
  }

  private parseWindow(st: Stream): Intent[] {
    const intents = st.pack.parse(this.window(st), this.parserContext(), this.bible);
    // Never act on something that starts exactly where the window was cut.
    return intents.filter((i) => i.startMs !== st.cutAtMs);
  }

  /** The most recently spoken context (not whatever card happens to be on screen). */
  private parserContext(): ParserContext {
    const { nextVerse, previousVerse, correction } = this.commands;
    return { ...this.ctx, commands: { nextVerse, previousVerse, correction } };
  }

  /** New spoken command phrases apply at once. */
  setCommands(c: Partial<VoiceCommands>): void {
    this.commands = normaliseCommands(c);
  }

  /** True when an intent touches unsettled text: interim words, or a final that may still grow. */
  private unsettled(st: Stream, intent: Intent): boolean {
    if (intent.endMs > this.lastFinalEnd(st)) return true;
    // "romans eight twenty" as a final without a pause: the next final may add "eight".
    const toks = this.window(st);
    const last = toks[toks.length - 1];
    if (last && last.endMs === intent.endMs && !last.segmentClosed && TENS_WORDS.has(last.text.toLowerCase())) return true;
    return false;
  }

  private process(st: Stream, newEvent: boolean): void {
    this.tryExtension(st);
    const intents = this.parseWindow(st);
    if (st.settling && !intents.some((i) => i.kind !== 'context' && settleKey(i) === st.settling!.key)) this.cancelSettle(st);
    for (const intent of intents) {
      if (intent.kind === 'context') {
        // Context never consumes tokens: a longer reference may still grow out of them.
        this.ctx = { book: intent.book, chapter: intent.chapter, lastVerse: null, low: intent.confidence === 'low' };
        this.state.context = intent.book === null ? null : { book: intent.book, chapter: intent.chapter };
        continue;
      }
      if (!this.unsettled(st, intent)) {
        this.cancelSettle(st);
        this.fire(st, intent);
        continue;
      }
      // Wait SETTLE_MS, and fire only if a later event still contains it.
      const key = settleKey(intent);
      const now = this.clock.now();
      if (!st.settling || st.settling.key !== key) {
        this.cancelSettle(st);
        const timer = this.clock.setTimeout(() => this.onSettleTimer(st), SETTLE_MS);
        st.settling = { key, since: now, confirmed: false, timer };
      } else if (newEvent) {
        st.settling.confirmed = true;
        if (now - st.settling.since >= SETTLE_MS) {
          this.cancelSettle(st);
          this.fire(st, intent);
          continue;
        }
      }
      break; // later intents wait behind this one
    }
  }

  private onSettleTimer(st: Stream): void {
    const settling = st.settling;
    if (!settling || !this.streams.includes(st)) return;
    settling.timer = null;
    if (!settling.confirmed) return; // wait for the next event to confirm
    const intent = this.parseWindow(st).find((i) => i.kind !== 'context' && settleKey(i) === settling.key);
    st.settling = null;
    if (intent) {
      this.fire(st, intent);
      this.emit();
    }
  }

  private cancelSettle(st: Stream): void {
    if (st.settling?.timer) this.clock.clearTimeout(st.settling.timer);
    st.settling = null;
  }

  /** "John 3:16 ... through 18" said just after the single verse fired (by the same speaker). */
  private tryExtension(st: Stream): void {
    const lf = this.lastFired;
    if (!lf || !lf.single || lf.stream !== st.id || this.clock.now() - lf.at > EXTENSION_MS) return;
    const toks = this.window(st);
    const first = toks[0];
    if (!first) return;
    // Re-parse the real tokens behind a synthetic "verse N", so timings stay true.
    const before = (text: string, ms: number): Token => ({ text, startMs: first.startMs - ms, endMs: first.startMs - ms, final: true });
    let lead: Token[];
    if (st.pack.code === 'ko') {
      const end = KO_RANGE_END.exec(compactKorean(toks.map((t) => t.text).join('')));
      if (!end) return;
      lead = [before(`${lf.ref.verseStart}절${end[1] ? '' : '부터'}`, 1)];
    } else {
      if (!RANGE_WORDS.has(first.text.toLowerCase())) return;
      lead = [before('verse', 2), before(String(lf.ref.verseStart), 1)];
    }
    const rest = st.pack.parse([...lead, ...toks], { book: lf.ref.book, chapter: lf.ref.chapter, lastVerse: lf.ref.verseStart }, this.bible)[0];
    if (!rest || rest.kind !== 'verseInContext' || rest.verseStart !== lf.ref.verseStart || rest.verseEnd <= rest.verseStart) return;
    // Only once every word of the range is final.
    if (toks.some((t) => t.endMs <= rest.endMs && !t.final) || this.unsettled(st, rest)) return;
    const ref = { ...lf.ref, verseEnd: rest.verseEnd };
    if (!isValidRef(ref, this.bible)) return;
    st.consumedUntilMs = rest.endMs;
    this.lastFired = { ...lf, ref, single: false };
    this.recentFires.push({ ref, at: lf.at, stream: st.id });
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

  private fire(st: Stream, intent: Intent): void {
    st.consumedUntilMs = Math.max(st.consumedUntilMs, intent.endMs);
    switch (intent.kind) {
      case 'reference':
        this.offer(st, intent.ref, intent.confidence, intent.heardAs);
        break;
      case 'verseInContext':
        this.offer(
          st,
          { book: intent.book, chapter: intent.chapter, verseStart: intent.verseStart, verseEnd: intent.verseEnd },
          intent.confidence,
          intent.heardAs,
        );
        break;
      case 'navigate':
        if (this.navEcho(st, intent.action)) break;
        this.navigate(intent.action, st.id);
        break;
      case 'correction':
        this.correct(st, intent.replacement);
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

  /**
   * True if ref was just shown: by the same speaker as the last reference within 20 s, or (with an
   * interpreter) by the other language within a minute, so a verse said twice is shown once.
   */
  private repeated(st: Stream, ref: VerseRef): boolean {
    const now = this.clock.now();
    if (this.lastFired && sameRef(this.lastFired.ref, ref) && now - this.lastFired.at < REPEAT_GUARD_MS) return true;
    this.recentFires = this.recentFires.filter((f) => now - f.at < INTERPRETER_GUARD_MS);
    return this.recentFires.some((f) => f.stream !== st.id && sameRef(f.ref, ref));
  }

  private remember(st: Stream, ref: VerseRef, single: boolean): void {
    const at = this.clock.now();
    this.lastFired = { ref, at, endMs: st.consumedUntilMs, single, stream: st.id };
    if (this.interpreted) this.recentFires.push({ ref, at, stream: st.id });
  }

  /** The interpreter repeating the pastor's "next verse" (or the other way round): already done. */
  private navEcho(st: Stream, action: NavAction): boolean {
    if (!this.interpreted) return false;
    const now = this.clock.now();
    this.recentNavs = this.recentNavs.filter((n) => now - n.at < INTERPRETER_NAV_MS);
    const i = this.recentNavs.findIndex((n) => n.stream !== st.id && n.action === action);
    if (i >= 0) {
      this.recentNavs.splice(i, 1);
      return true;
    }
    this.recentNavs.push({ action, at: now, stream: st.id });
    return false;
  }

  /** A new reference from speech: validate, apply the repeat guard and the mode. */
  private offer(st: Stream, ref: VerseRef, confidence: 'high' | 'low', heardAs: string): void {
    if (!isValidRef(ref, this.bible)) return;
    if (this.repeated(st, ref)) return;
    const card = this.card(ref, this.shown(st, heardAs), confidence);
    if (!card) return;
    this.remember(st, ref, ref.verseStart === ref.verseEnd);
    if (this.state.mode === 'auto' && confidence === 'high') this.putLive(card);
    else this.state.pending = card;
    this.ctx = { book: ref.book, chapter: ref.chapter, lastVerse: ref.verseEnd, low: confidence === 'low' };
  }

  private correct(st: Stream, replacement: Intent): void {
    const r = this.resolve(replacement);
    if (!r) return;
    const recent = this.clock.now() - this.lastShownAt <= CORRECTION_RECENT_MS || this.state.pending !== null;
    if (!recent) {
      this.offer(st, r.ref, r.confidence, r.heardAs);
      return;
    }
    if (!isValidRef(r.ref, this.bible)) return;
    // The interpreter repeating a correction the pastor already made.
    if (this.interpreted && this.recentFires.some((f) => f.stream !== st.id && sameRef(f.ref, r.ref) && this.clock.now() - f.at < INTERPRETER_GUARD_MS)) return;
    const card = this.card(r.ref, this.shown(st, r.heardAs), r.confidence);
    if (!card) return;
    this.remember(st, r.ref, r.ref.verseStart === r.ref.verseEnd);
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

  private navigate(action: 'next' | 'previous', stream = 'operator'): void {
    const target = this.state.live ? 'live' : this.state.pending ? 'pending' : null;
    if (!target) return;
    const cur = (this.state.live ?? this.state.pending)!;
    const ref = stepRef(cur.ref, action, this.bible);
    if (!ref) return;
    // Navigating from an unconfirmed card keeps it unconfirmed.
    const confidence = target === 'pending' ? cur.confidence : 'high';
    const card = this.card(ref, action === 'next' ? 'next verse' : 'previous verse', confidence);
    if (!card) return;
    this.lastFired = { ref, at: this.clock.now(), endMs: this.stream(stream).consumedUntilMs, single: true, stream };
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
        if (cached && cached.verses.length > 0) texts.push(remoteText(code, info?.lang ?? 'en', cached));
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
      texts.push({ lang: info?.lang ?? 'en', translation: code, translationName: name, verses, notice: info?.notice ?? undefined });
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
    this.rebuildReadAlongs();
    this.armHideTimer();
  }

  /** Read-along for each language being listened to, from the live card or a built-in text. */
  private rebuildReadAlongs(): void {
    this.readAlongs.clear();
    const live = this.state.live;
    if (!live) return;
    for (const st of this.streams) {
      const lang = st.pack.code;
      if (this.readAlongs.has(lang)) continue;
      const verses = readingText(live, lang) ?? this.builtInText(lang, live.ref);
      // No text in that language (no Korean Bible was imported): nothing to follow, and nothing to wait for.
      if (verses.length) this.readAlongs.set(lang, new ReadAlong(verses));
    }
  }

  /** The first built-in translation in lang, when the card does not show that language. */
  private builtInText(lang: 'en' | 'ko', ref: VerseRef): { verse: number; text: string }[] {
    const t = this.bible.translations().find((x) => x.lang === lang && !this.bible.isRemote?.(x.code));
    return t ? this.bible.getVerses(t.code, ref) : [];
  }

  private readLength(): number {
    const followed = [...this.readAlongs.values()].map((r) => r.length);
    if (followed.length) return Math.max(...followed);
    // Nobody can be followed: time it by what is on screen.
    return Math.max(0, ...(this.state.live?.texts ?? []).map((t) => new ReadAlong(t.verses).length));
  }

  // ---------------------------------------------------------------- API.Bible text

  /**
   * API.Bible text arrived (or failed) for cards waiting on it. On failure, or if verses are missing,
   * the text is replaced by a built-in translation in its language that is not already on the card.
   * With none, it is left off, though a Korean text that was alone on the card is replaced by English.
   */
  fillRemote(translation: string, ref: VerseRef, result: RemoteCardText | { error: string }): void {
    const want = ref.verseEnd - ref.verseStart + 1;
    const slot = (c: Card | null) =>
      c && sameRef(c.ref, ref) ? c.texts.findIndex((t) => t.translation === translation && t.loading) : -1;
    const liveAt = slot(this.state.live);
    const pendingAt = slot(this.state.pending);
    if (liveAt < 0 && pendingAt < 0) return;

    const ok = !('error' in result) && result.verses.length > 0;
    const lang = this.bible.translations().find((t) => t.code === translation)?.lang ?? 'en';
    const replacement = (card: Card): CardText | null => {
      if (ok) return remoteText(translation, lang, result as RemoteCardText);
      const builtIn = (l: 'en' | 'ko'): CardText | null => {
        const t = this.bible
          .translations()
          .find((x) => x.lang === l && !this.bible.isRemote?.(x.code) && !card.texts.some((y) => y.translation === x.code));
        const verses = t ? this.bible.getVerses(t.code, ref) : [];
        return t && verses.length === want ? { lang: l, translation: t.code, translationName: t.name, verses, notice: t.notice ?? undefined } : null;
      };
      // No Korean to use instead: leave it off rather than add a second English text, unless nothing else is on the card.
      return builtIn(lang) ?? (lang === 'ko' && card.texts.length === 1 ? builtIn('en') : null);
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
      this.notice(`Could not show ${translation} for ${formatRef(ref)}: ${why}.${t ? ` Showing ${t.translationName} instead.` : ' Left off the screen.'}`);
    }

    const live = this.state.live;
    if (live && liveAt >= 0) {
      if (apply(live, liveAt)) {
        live.page = 1;
        live.pages = 1;
        this.pageStarts = [];
        this.rebuildReadAlongs();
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
    const delay = ms ?? hideAfterMs(this.readLength(), this.hideTiming);
    this.hideTimer = this.clock.setTimeout(() => {
      this.hideTimer = null;
      this.state.live = null;
      this.readAlongs.clear();
      this.emit();
    }, delay);
  }

  private heardFinal(st: Stream, text: string): void {
    const says = (list: string[]) => list.some((p) => saidPhrase(text, p));
    if (this.state.live && says(this.commands.hide)) {
      this.clear();
      return;
    }
    // Page turns by voice ("next page"); with an interpreter, the echo in the other language is skipped.
    const live0 = this.state.live;
    if (live0 && live0.pages > 1) {
      const turn = says(this.commands.nextPage) ? 'nextPage' : says(this.commands.previousPage) ? 'previousPage' : null;
      if (turn) {
        if (!this.navEcho(st, turn)) {
          if (turn === 'nextPage' && live0.page < live0.pages) live0.page++;
          else if (turn === 'previousPage' && live0.page > 1) live0.page--;
          this.armHideTimer();
        }
        return;
      }
    }
    const ra = this.readAlongs.get(st.pack.code);
    const live = this.state.live;
    if (!ra || !live) return;
    if (!ra.hear(text)) return;
    // Paging: once the reader is past the verses of this page, show the next.
    const verse = live.ref.verseStart + ra.currentVerseIndex();
    if (this.pageStarts.length > 1) {
      const page = this.pageStarts.filter((s) => s <= verse).length;
      if (page > live.page) live.page = Math.min(page, live.pages);
    }
    // With an interpreter the verse stays up until both have read it (or the fallback timer ends).
    const all = [...this.readAlongs.values()];
    if (all.every((r) => r.finished())) this.armHideTimer(this.hideTiming.readDoneHoldMs);
    else this.armHideTimer(); // progress pauses the fallback timer
  }

  // ---------------------------------------------------------------- operator commands

  /** Manual typed lookup: same parser, Enter sends straight to live. */
  lookup(text: string): boolean {
    const intents = HANGUL.test(text)
      ? ko.parse(koTokensFromText(text), this.parserContext(), this.bible)
      : this.pack.parse(tokensFromText(text), this.parserContext(), this.bible);
    for (const i of intents) {
      if (i.kind === 'context') {
        this.ctx = { book: i.book, chapter: i.chapter, lastVerse: null };
        this.state.context = i.book === null ? null : { book: i.book, chapter: i.chapter };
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
    this.readAlongs.clear();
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
    for (const st of this.streams) {
      this.cancelSettle(st);
      Object.assign(st, newStream(st.id, st.pack));
    }
    this.lastFired = this.lastFired ? { ...this.lastFired, single: false } : null;
    this.recentNavs = [];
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

function remoteText(code: string, lang: 'en' | 'ko', r: RemoteCardText): CardText {
  return {
    lang,
    translation: code,
    translationName: code, // the abbreviation goes with every verse
    verses: r.verses,
    notice: r.copyright || undefined,
    footnotes: r.footnotes.length ? r.footnotes : undefined,
    fumsToken: r.fumsToken || undefined,
  };
}

/** The text a reader in lang is expected to read aloud: the first one in that language that has arrived. */
function readingText(card: Card, lang: 'en' | 'ko'): { verse: number; text: string }[] | null {
  const ready = card.texts.filter((t) => !t.loading);
  return ready.find((t) => t.lang === lang)?.verses ?? null;
}
