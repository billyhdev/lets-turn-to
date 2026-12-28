import { beforeEach, describe, expect, it } from 'vitest';
import { canonicalCounts, formatRef } from '../parser/shared/books';
import { en } from '../parser/en';
import { ko } from '../parser/ko';
import type { VerseRef } from '../parser/shared/types';
import { type BibleSource, type Clock, Controller, INTERPRETER_GUARD_MS, READ_DONE_HOLD_MS, SETTLE_MS } from './controller';
import type { TranscriptEvent } from './speech/engine';
import { DEFAULT_HIDE_TIMING } from './readalong';

class FakeClock implements Clock {
  t = 0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 1;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = this.nextId++;
    this.timers.push({ at: this.t + ms, fn, id });
    return id;
  };
  clearTimeout = (h: unknown) => {
    this.timers = this.timers.filter((x) => x.id !== h);
  };
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at);
      const next = this.timers[0];
      if (!next || next.at > end) break;
      this.timers.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
}

/** Canonical counts; English text "EN b:c:v", Korean "KO b:c:v" except 3 John 1:15. */
const bible: BibleSource = {
  ...canonicalCounts,
  chapters: canonicalCounts.chapters,
  verses: canonicalCounts.verses,
  translations: () => [
    { code: 'WEB', name: 'World English Bible', lang: 'en' },
    { code: 'KRV', name: '개역한글', lang: 'ko' },
  ],
  getVerses: (tr: string, ref: VerseRef) => {
    const out = [];
    for (let v = ref.verseStart; v <= ref.verseEnd; v++) {
      if (tr === 'KRV' && ref.book === 64 && v === 15) continue;
      if (tr === 'WEB' && ref.book === 43 && ref.chapter === 3 && v === 16)
        out.push({ verse: v, text: 'For God so loved the world, that he gave his one and only Son, that whoever believes in him should not perish, but have eternal life.' });
      else if (tr === 'KRV' && ref.book === 43 && ref.chapter === 3 && v === 16)
        out.push({ verse: v, text: '하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니 이는 저를 믿는 자마다 멸망치 않고 영생을 얻게 하려 하심이니라' });
      else out.push({ verse: v, text: `${tr === 'WEB' ? 'EN' : 'KO'} ${ref.book}:${ref.chapter}:${v}` });
    }
    return out;
  },
};

let clock: FakeClock;
let c: Controller;
let audioMs = 0;

/** Speaks words as one segment ending now; final unless interim is set. */
function say(text: string, o: { interim?: boolean; pause?: boolean; stream?: string } = {}): void {
  const words = text.split(' ');
  const start = audioMs;
  const ev: TranscriptEvent = {
    text,
    isFinal: !o.interim,
    speechFinal: !o.interim && (o.pause ?? true),
    startMs: start,
    endMs: start + words.length * 300,
    receivedAt: clock.t,
    words: words.map((w, i) => ({ text: w, startMs: start + i * 300, endMs: start + i * 300 + 280 })),
  };
  if (!o.interim) audioMs = ev.endMs + 100;
  c.onTranscript(ev, o.stream);
}

const live = () => (c.state.live ? formatRef(c.state.live.ref) : null);
const pending = () => (c.state.pending ? formatRef(c.state.pending.ref) : null);

beforeEach(() => {
  clock = new FakeClock();
  audioMs = 0;
  c = new Controller({ bible, pack: en, clock, dismissPhrases: ['back to the slides'], initial: { translations: ['WEB', 'KRV'] } });
});

describe('auto mode', () => {
  it('shows a high-confidence reference when it is final', () => {
    say('for god so loved the world john three sixteen');
    expect(live()).toBe('John 3:16');
    expect(c.state.live!.texts.map((t) => t.lang)).toEqual(['en', 'ko']);
    expect(c.state.live!.label.ko).toBe('요한복음 3:16');
  });

  it.each([
    [['galatians um chapter two verse three'], 0],
    [['galatians', 'chapter two verse three'], 0],
    [["let's turn to the book of galatians", 'chapter two verse three'], 30_000],
  ])('switches from Genesis on %j', (parts, gapMs) => {
    say('genesis chapter one verse one');
    expect(live()).toBe('Genesis 1:1');
    for (const part of parts) {
      audioMs += gapMs;
      clock.advance(gapMs);
      say(part);
    }
    expect(live()).toBe('Galatians 2:3');
    say('verse four');
    expect(live()).toBe('Galatians 2:4');
  });

  it('shows a whole chapter for "all of"', () => {
    say('all of psalm ninety eight');
    expect(live()).toBe('Psalms 98:1-9');
    expect(c.state.live!.texts[0]!.verses).toHaveLength(9);
  });

  it('shows a long whole chapter straight away; it is paged on the projector', () => {
    say('let us read all of romans chapter eight');
    expect(live()).toBe('Romans 8:1-39');
  });

  it('shows whole psalms of any length, and with changed voice commands', () => {
    say('all of psalm twenty three');
    expect(live()).toBe('Psalms 23:1-6');
    c.setCommands({ nextVerse: ['onward'], correction: ['oops'] });
    say('all of psalm one nineteen');
    expect(live()).toBe('Psalms 119:1-176');
    expect(pending()).toBeNull();
  });

  it('sends low confidence to pending', () => {
    say('habakuk two four');
    expect(live()).toBeNull();
    expect(pending()).toBe('Habakkuk 2:4');
    c.show();
    expect(live()).toBe('Habakkuk 2:4');
    expect(pending()).toBeNull();
  });

  it('ask mode sends everything to pending', () => {
    c.setMode('ask');
    say('romans eight twenty eight');
    expect(live()).toBeNull();
    expect(pending()).toBe('Romans 8:28');
  });

  it('pending holds one item; a newer intent replaces it', () => {
    c.setMode('ask');
    say('romans eight twenty eight');
    say('john three sixteen');
    expect(pending()).toBe('John 3:16');
  });
});

describe('settle', () => {
  it('waits 600 ms for an interim-only reference and a confirming event, then fires', () => {
    say('john three sixteen', { interim: true });
    clock.advance(300);
    say('john three sixteen', { interim: true }); // confirms
    expect(live()).toBeNull();
    clock.advance(SETTLE_MS - 301);
    expect(live()).toBeNull();
    clock.advance(1);
    expect(live()).toBe('John 3:16');
  });

  it('does not fire on a single interim with no confirming event', () => {
    say('romans eight twenty', { interim: true });
    clock.advance(2_000);
    expect(live()).toBeNull();
  });

  it('a retracted interim cancels the candidate', () => {
    say('john three sixteen', { interim: true });
    clock.advance(300);
    say('', { interim: true });
    clock.advance(2_000);
    expect(live()).toBeNull();
  });

  it('a final ending on a tens word waits for the rest of the number', () => {
    say('romans eight twenty', { pause: false });
    expect(live()).toBeNull();
    say('eight');
    expect(live()).toBe('Romans 8:28');
  });

  it('fires at once if the text is finalised first', () => {
    say('john three sixteen', { interim: true });
    clock.advance(200);
    say('john three sixteen');
    expect(live()).toBe('John 3:16');
  });

  it('restarts the timer when the candidate changes', () => {
    say('john three', { interim: true });
    clock.advance(400);
    say('john three sixteen', { interim: true });
    clock.advance(400);
    say('john three sixteen', { interim: true });
    expect(live()).toBeNull();
    clock.advance(200);
    expect(live()).toBe('John 3:16');
  });

  it('a settled range that grew in interim fires as the range', () => {
    say('john three sixteen', { interim: true });
    clock.advance(300);
    say('john three sixteen through eighteen', { interim: true });
    clock.advance(SETTLE_MS);
    expect(live()).toBe('John 3:16-18');
  });
});

describe('consume, repeat guard and extension', () => {
  it('never fires the same tokens twice', () => {
    say('john three sixteen', { pause: false });
    c.clear();
    say('and then');
    expect(live()).toBeNull();
  });

  it('the same reference does not fire twice within 20 seconds', () => {
    say('john three sixteen');
    c.clear();
    clock.advance(5_000);
    say('again john three sixteen');
    expect(live()).toBeNull();
    clock.advance(16_000);
    say('john three sixteen');
    expect(live()).toBe('John 3:16');
  });

  it('allows a repeat if a different reference fired in between', () => {
    say('john three sixteen');
    say('romans eight twenty eight');
    say('john three sixteen');
    expect(live()).toBe('John 3:16');
  });

  it('extends a single verse into a range said within 3 seconds', () => {
    say('john three sixteen', { pause: false });
    expect(live()).toBe('John 3:16');
    clock.advance(1_000);
    say('through eighteen');
    expect(live()).toBe('John 3:16-18');
  });

  it('does not extend after 3 seconds', () => {
    say('john three sixteen', { pause: false });
    clock.advance(4_000);
    say('through eighteen');
    expect(live()).toBe('John 3:16');
  });
});

describe('navigation, context and corrections', () => {
  it('next verse and previous verse', () => {
    say('john three sixteen');
    say('next verse');
    expect(live()).toBe('John 3:17');
    say('previous verse');
    expect(live()).toBe('John 3:16');
  });

  it('a lone "next" as its own paused segment navigates', () => {
    say('john three sixteen');
    say('next');
    expect(live()).toBe('John 3:17');
  });

  it('chapter-only sets context and "verse four" then shows it', () => {
    say('turn to psalm twenty three');
    expect(live()).toBeNull();
    expect(c.state.context).toEqual({ book: 19, chapter: 23 });
    say('verse four');
    expect(live()).toBe('Psalms 23:4');
  });

  it('a correction replaces the live verse in place', () => {
    say('john three sixteen');
    clock.advance(3_000);
    say('no i meant verse fifteen');
    expect(live()).toBe('John 3:15');
    expect(c.state.history.map((r) => formatRef(r))).toEqual(['John 3:15']);
  });

  it('operator next advances pages before verses', () => {
    say('john three sixteen through eighteen');
    c.setPages(2, [16, 18]);
    c.next();
    expect(c.state.live!.page).toBe(2);
    c.next();
    expect(live()).toBe('John 3:19');
  });
});

describe('auto-hide off', () => {
  it('keeps the verse up through reading and timers until the clicker or a hide phrase', () => {
    c.setHideTiming({ ...DEFAULT_HIDE_TIMING, autoHide: false });
    say('john three sixteen');
    say('for god so loved the world that he gave his one and only son that whoever believes in him shall not perish but have eternal life');
    clock.advance(10 * 60_000);
    expect(live()).toBe('John 3:16');
    say('back to the slides');
    expect(live()).toBeNull();
  });

  it('turning it off keeps the verse that is already up', () => {
    say('john three sixteen');
    c.setHideTiming({ ...DEFAULT_HIDE_TIMING, autoHide: false });
    clock.advance(10 * 60_000);
    expect(live()).toBe('John 3:16');
  });
});

describe('clicker', () => {
  it('turns every page of a long passage before hiding it', () => {
    say('john three sixteen through eighteen');
    c.setPages(3, [16, 17, 18]);
    expect(c.clickerForward()).toBe(false);
    expect(c.state.live!.page).toBe(2);
    expect(c.clickerForward()).toBe(false);
    expect(c.state.live!.page).toBe(3);
    expect(c.clickerForward()).toBe(true);
    expect(c.state.live).toBeNull();
  });

  it('goes back a page, and hides from the first page', () => {
    say('john three sixteen through eighteen');
    c.setPages(2, [16, 18]);
    c.clickerForward();
    expect(c.clickerBack()).toBe(false);
    expect(c.state.live!.page).toBe(1);
    expect(c.clickerBack()).toBe(true);
    expect(c.state.live).toBeNull();
  });

  it('hides a one-page verse on the first press', () => {
    say('john three sixteen');
    expect(c.clickerForward()).toBe(true);
    expect(c.state.live).toBeNull();
  });
});

describe('bilingual card', () => {
  it('shows English alone when the Korean verse is missing, and says so', () => {
    c.lookup('3 john 1:15');
    expect(live()).toBe('3 John 1:15');
    expect(c.state.live!.texts.map((t) => t.lang)).toEqual(['en']);
    expect(c.state.notices.at(-1)).toMatch(/Left off the screen/);
  });

  it('secondary can be set to none', () => {
    c.setTranslation('WEB', null);
    c.lookup('john 3:16');
    expect(c.state.live!.texts).toHaveLength(1);
  });
});

describe('manual lookup', () => {
  it('runs typed text through the parser and goes straight to live', () => {
    expect(c.lookup('ephesians 2:8-10')).toBe(true);
    expect(live()).toBe('Ephesians 2:8-10');
  });
  it('looks up a whole chapter', () => {
    expect(c.lookup('all of Psalm 98')).toBe(true);
    expect(live()).toBe('Psalms 98:1-9');
  });
  it('reports text with no verse', () => {
    expect(c.lookup('hello there')).toBe(false);
    expect(live()).toBeNull();
    expect(c.state.notices.at(-1)).toMatch(/No verse found/);
  });
  it('typed low-confidence still goes live because the operator chose it', () => {
    c.lookup('job 121');
    expect(live()).toBe('Job 1:21');
  });
});

describe('picked by book, chapter and verse', () => {
  it('goes straight to live without the parser', () => {
    expect(c.showRef({ book: 43, chapter: 3, verseStart: 16, verseEnd: 16 })).toBe(true);
    expect(live()).toBe('John 3:16');
    expect(c.state.history.map((r) => formatRef(r))).toEqual(['John 3:16']);
  });
  it('shows a picked range', () => {
    c.showRef({ book: 49, chapter: 2, verseStart: 8, verseEnd: 10 });
    expect(live()).toBe('Ephesians 2:8-10');
  });
  it('Next steps on from a picked verse', () => {
    c.showRef({ book: 45, chapter: 8, verseStart: 28, verseEnd: 28 });
    c.next();
    expect(live()).toBe('Romans 8:29');
  });
  it('refuses a verse that does not exist', () => {
    expect(c.showRef({ book: 43, chapter: 3, verseStart: 99, verseEnd: 99 })).toBe(false);
    expect(c.showRef({ book: 70, chapter: 1, verseStart: 1, verseEnd: 1 })).toBe(false);
    expect(live()).toBeNull();
    expect(c.state.notices.at(-1)).toMatch(/not in the Bible text/);
  });
});

describe('hiding', () => {
  it('hides on the timer when no reading is detected', () => {
    c.lookup('romans 8:28'); // 3 words of fake text -> minimum 12 s
    clock.advance(11_999);
    expect(live()).toBe('Romans 8:28');
    clock.advance(1);
    expect(live()).toBeNull();
    expect(c.state.history.map((r) => formatRef(r))).toEqual(['Romans 8:28']);
  });

  it('hides 4 seconds after the pastor finishes reading the verse', () => {
    say('john three sixteen');
    say('for god so loved the world that he gave his one and only son');
    clock.advance(2_000);
    expect(live()).toBe('John 3:16');
    say('that whoever believes in him should not perish but have eternal life');
    clock.advance(READ_DONE_HOLD_MS - 1);
    expect(live()).toBe('John 3:16');
    clock.advance(1);
    expect(live()).toBeNull();
  });

  it('uses configured timings for the backup timer', () => {
    c.setHideTiming({ readDoneHoldMs: 4_000, baseMs: 5_000, perWordMs: 500, minMs: 30_000, maxMs: 90_000 });
    c.lookup('romans 8:28');
    clock.advance(29_999);
    expect(live()).toBe('Romans 8:28');
    clock.advance(1);
    expect(live()).toBeNull();
  });

  it('caps the backup timer at the configured longest time', () => {
    c.setHideTiming({ readDoneHoldMs: 4_000, baseMs: 60_000, perWordMs: 0, minMs: 1_000, maxMs: 8_000 });
    c.lookup('romans 8:28');
    clock.advance(7_999);
    expect(live()).toBe('Romans 8:28');
    clock.advance(1);
    expect(live()).toBeNull();
  });

  it('uses the configured hold after the reading finishes', () => {
    const c2 = new Controller({
      bible,
      pack: en,
      clock,
      hideTiming: { readDoneHoldMs: 10_000, baseMs: 5_000, perWordMs: 500, minMs: 60_000, maxMs: 90_000 },
    });
    c = c2;
    say('john three sixteen');
    say('for god so loved the world that he gave his one and only son');
    say('that whoever believes in him should not perish but have eternal life');
    clock.advance(9_999);
    expect(live()).toBe('John 3:16');
    clock.advance(1);
    expect(live()).toBeNull();
  });

  it('a configured spoken phrase hides at once', () => {
    say('john three sixteen');
    say('okay back to the slides');
    expect(live()).toBeNull();
  });

  it('blank toggles a black screen; clear removes the verse', () => {
    c.lookup('john 3:16');
    c.blank();
    expect(c.state.blanked).toBe(true);
    c.blank();
    c.clear();
    expect(live()).toBeNull();
  });
});

describe('review regressions', () => {
  it('verse-in-context uses the chapter just named, not the card on screen', () => {
    say('john three sixteen');
    say('now turn to psalm twenty three and look at verse four');
    expect(live()).toBe('Psalms 23:4');
  });

  it('verse-in-context after an unconfirmed low card stays low', () => {
    say('habakuk two four');
    expect(pending()).toBe('Habakkuk 2:4');
    say('verse five');
    expect(live()).toBeNull();
    expect(pending()).toBe('Habakkuk 2:5');
  });

  it('a live card does not capture "verse N" after a low pending reference', () => {
    say('john three sixteen');
    say('genesis 121');
    expect(pending()).toBe('Genesis 1:21');
    say('verse two');
    expect(live()).toBe('John 3:16');
    expect(pending()).toBe('Genesis 1:2');
  });

  it('window ageing never turns "first john" into "john"', () => {
    say('turn to first john chapter four');
    for (let k = 0; k < 6; k++) say('and so we see what love really means for us');
    say('verse eight');
    expect(live()).toBe('1 John 4:8');
  });

  it('a lone "next" counts the whole segment, not what is left after consumption', () => {
    say('we will read john three sixteen next', { pause: true });
    expect(live()).toBe('John 3:16');
  });

  it('"through verse K" gives a range', () => {
    say('john three verse sixteen through verse eighteen');
    expect(live()).toBe('John 3:16-18');
  });

  it('a long extension goes to pending and leaves the single verse up', () => {
    say('john three sixteen', { pause: false });
    clock.advance(500);
    say('through thirty six');
    expect(live()).toBe('John 3:16');
    expect(pending()).toBe('John 3:16-36');
  });

  it('detection survives the stream clock restarting after a reconnect', () => {
    audioMs = 2_400_000;
    say('john three sixteen');
    c.resetTranscript();
    audioMs = 0;
    say('romans eight twenty eight');
    expect(live()).toBe('Romans 8:28');
  });

  it('never shows a card whose primary translation lacks a verse', () => {
    const missing: BibleSource = { ...bible, getVerses: (tr, ref) => (tr === 'WEB' && ref.book === 64 ? [] : bible.getVerses(tr, ref)) };
    const c2 = new Controller({ bible: missing, pack: en, clock });
    c2.lookup('3 john 1:14');
    expect(c2.state.live).toBeNull();
  });

  it('the repeat guard follows navigation', () => {
    say('john three sixteen');
    say('next verse');
    say('john three sixteen');
    expect(live()).toBe('John 3:16');
  });
});

describe('validation', () => {
  it('never shows an invalid reference, even from history', () => {
    c.state.history = [{ book: 66, chapter: 22, verseStart: 25, verseEnd: 25 }];
    c.showHistory(0);
    expect(live()).toBeNull();
  });
});

describe('Korean speech', () => {
  beforeEach(() => c.setStreams([{ id: 'ko', pack: ko }]));

  it('shows a Korean spoken reference', () => {
    say('오늘 본문은 요한복음 삼 장 십육 절 입니다', { stream: 'ko' });
    expect(live()).toBe('John 3:16');
  });

  it('extends the verse when the end of the range comes after a pause', () => {
    say('로마서 8장 28절부터', { stream: 'ko' });
    expect(live()).toBe('Romans 8:28');
    clock.advance(1000);
    say('30절까지 읽겠습니다', { stream: 'ko' });
    expect(live()).toBe('Romans 8:28-30');
  });

  it('extends the verse when the engine cuts the sentence before 부터', () => {
    say('로마서 8장 28절', { stream: 'ko', pause: false });
    say('부터 삼십 절까지', { stream: 'ko' });
    expect(live()).toBe('Romans 8:28-30');
  });

  it.each([
    ['이제 로마서로 가겠습니다', '8장 28절'],
    ['로마서를 펴 주시기 바랍니다', '8장 28절'],
  ])('stays in the new book long after "%s"', (turn, verse) => {
    say('요한복음 3장 16절', { stream: 'ko' });
    say(turn, { stream: 'ko' });
    expect(c.state.context).toEqual({ book: 45, chapter: null });
    audioMs += 60_000; // the pastor talks on, and the book name leaves the window
    clock.advance(60_000);
    say(verse, { stream: 'ko' });
    expect(live()).toBe('Romans 8:28');
    say('29절', { stream: 'ko' });
    expect(live()).toBe('Romans 8:29');
  });

  it.each(['갈라디아서 2장 3절', '갈라디아 2장 3절', '갈라티아서 2장 3절', 'Galatians 2장 3절', '갈라디아서 두 장 세 절', '갈라디아서 두 장 3절'])('switches from Genesis on "%s"', (text) => {
    say('창세기 1장 1절', { stream: 'ko' });
    expect(live()).toBe('Genesis 1:1');
    audioMs += 60_000;
    clock.advance(60_000);
    say(text, { stream: 'ko' });
    expect(live()).toBe('Galatians 2:3');
    say('4절', { stream: 'ko' });
    expect(live()).toBe('Galatians 2:4');
  });

  it('shows native verse numbers as digits in the transcript', () => {
    say('갈라디아서 두 장 세 절', { stream: 'ko', interim: true });
    expect(c.state.transcriptTail).toContain('갈라디아서 2장 3절');
  });

  it('takes the book, the chapter and the verse one at a time', () => {
    for (const text of ['요한복음 3장 16절', '로마서를 펴 주시기 바랍니다', '8장', '28절']) {
      say(text, { stream: 'ko' });
      audioMs += 60_000;
      clock.advance(60_000);
    }
    expect(c.state.history[0] && formatRef(c.state.history[0])).toBe('Romans 8:28');
  });

  it('shows nothing from the earlier book once a new one is named', () => {
    for (const text of ['로마서를 보겠습니다', '사무엘 3장을 보겠습니다']) {
      say('요한복음 3장 16절', { stream: 'ko' });
      say(text, { stream: 'ko' });
      audioMs += 60_000;
      clock.advance(60_000);
      say('17절', { stream: 'ko' });
      expect(live()).not.toBe('John 3:17');
      expect(c.state.pending).toBeNull();
    }
  });

  it('does not show a misheard book as the book read before', () => {
    say('로마서 8장 28절', { stream: 'ko' });
    say('하바꾹 3장 2절', { stream: 'ko' });
    expect(live()).toBe('Romans 8:28');
    expect(c.state.pending && formatRef(c.state.pending.ref)).toBe('Habakkuk 3:2');
  });

  it('follows the pastor reading the Korean text and hides after', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    expect(live()).toBe('John 3:16');
    say('하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니', { stream: 'ko' });
    say('이는 저를 믿는 자마다 멸망치 않고 영생을 얻게 하려 하심이니라', { stream: 'ko' });
    clock.advance(READ_DONE_HOLD_MS);
    expect(live()).toBeNull();
  });

  it('times the verse by the text on screen when there is no Korean text to follow', () => {
    const english: BibleSource = { ...bible, translations: () => [{ code: 'WEB', name: 'World English Bible', lang: 'en' }] };
    c = new Controller({ bible: english, pack: en, clock });
    c.setStreams([{ id: 'ko', pack: ko }]);
    say('요한복음 3장 16절', { stream: 'ko' });
    clock.advance(DEFAULT_HIDE_TIMING.minMs);
    expect(live()).toBe('John 3:16'); // 25 words need longer than the shortest time
  });

  it('typed Korean lookups work in any mode', () => {
    expect(c.lookup('요 3:16')).toBe(true);
    expect(live()).toBe('John 3:16');
  });
});

describe('Korean sermon with an English interpreter', () => {
  beforeEach(() =>
    c.setStreams([
      { id: 'ko', pack: ko },
      { id: 'en', pack: en },
    ]),
  );

  it('shows a verse once when the pastor and the interpreter both say it', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    expect(live()).toBe('John 3:16');
    clock.advance(25_000); // past the ordinary 20 s guard; the verse has timed out by now
    say('john three sixteen', { stream: 'en' });
    expect(live()).toBeNull();
    expect(pending()).toBeNull();
  });

  it('does not bring back an earlier verse when the interpreter catches up', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    clock.advance(5_000);
    say('로마서 8장 28절', { stream: 'ko' });
    expect(live()).toBe('Romans 8:28');
    clock.advance(3_000);
    say('john three sixteen', { stream: 'en' });
    expect(live()).toBe('Romans 8:28');
    say('romans eight twenty eight', { stream: 'en' });
    expect(live()).toBe('Romans 8:28');
  });

  it('shows the verse again once the guard has passed', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    clock.advance(5_000);
    say('로마서 8장 28절', { stream: 'ko' });
    clock.advance(INTERPRETER_GUARD_MS);
    say('john three sixteen', { stream: 'en' });
    expect(live()).toBe('John 3:16');
  });

  it('the interpreter can show a verse the pastor said that was missed', () => {
    say('john three sixteen', { stream: 'en' });
    expect(live()).toBe('John 3:16');
  });

  it('the interpreter can ask for a whole chapter', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    say('all of psalm ninety eight', { stream: 'en' });
    expect(live()).toBe('Psalms 98:1-9');
  });

  it('moves one verse when "next verse" is said in both languages', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    say('다음 절', { stream: 'ko' });
    expect(live()).toBe('John 3:17');
    clock.advance(4_000);
    say('next verse', { stream: 'en' });
    expect(live()).toBe('John 3:17');
    // A second pair moves again.
    say('다음 절', { stream: 'ko' });
    expect(live()).toBe('John 3:18');
    say('next verse', { stream: 'en' });
    expect(live()).toBe('John 3:18');
  });

  it('keeps the verse up until both have read it', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    say('하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니 이는 저를 믿는 자마다 멸망치 않고 영생을 얻게 하려 하심이니라', { stream: 'ko' });
    clock.advance(READ_DONE_HOLD_MS + 1_000);
    expect(live()).toBe('John 3:16'); // the interpreter has not read it yet
    say('for god so loved the world that he gave his one and only son', { stream: 'en' });
    say('that whoever believes in him should not perish but have eternal life', { stream: 'en' });
    clock.advance(READ_DONE_HOLD_MS);
    expect(live()).toBeNull();
  });

  it('hides once the interpreter has read it when there is no Korean text to follow', () => {
    const english: BibleSource = { ...bible, translations: () => [{ code: 'WEB', name: 'World English Bible', lang: 'en' }] };
    c = new Controller({ bible: english, pack: en, clock });
    c.setStreams([
      { id: 'ko', pack: ko },
      { id: 'en', pack: en },
    ]);
    say('요한복음 3장 16절', { stream: 'ko' });
    say('for god so loved the world that he gave his one and only son', { stream: 'en' });
    say('that whoever believes in him should not perish but have eternal life', { stream: 'en' });
    clock.advance(READ_DONE_HOLD_MS);
    expect(live()).toBeNull();
  });

  it('shows both transcripts to the operator', () => {
    say('요한복음 3장 16절', { stream: 'ko' });
    say('john three sixteen', { stream: 'en' });
    expect(c.state.transcriptTail).toContain('KO: 요한복음');
    expect(c.state.transcriptTail).toContain('EN: john');
  });
});

describe('voice commands', () => {
  it('turns pages with "next page" and "previous page"', () => {
    c.lookup('psalm 119:1-8');
    c.setPages(3, [1, 4, 7]);
    say('next page');
    expect(c.state.live!.page).toBe(2);
    say('다음 페이지');
    expect(c.state.live!.page).toBe(3);
    say('next page'); // already on the last page
    expect(c.state.live!.page).toBe(3);
    expect(live()).toBe('Psalms 119:1-8');
    say('previous page');
    expect(c.state.live!.page).toBe(2);
  });

  it('uses the words set in Settings', () => {
    c.setCommands({ nextVerse: ['onward'], nextPage: ['turn the page'], hide: ['amen'] });
    c.lookup('psalm 119:1-8');
    c.setPages(2, [1, 5]);
    say('next page');
    expect(c.state.live!.page).toBe(1);
    say('please turn the page');
    expect(c.state.live!.page).toBe(2);
    say('onward');
    expect(live()).toBe('Psalms 119:9');
    say('next verse'); // no longer a command
    expect(live()).toBe('Psalms 119:9');
    say('amen');
    expect(live()).toBeNull();
  });

  it('uses new Korean words too', () => {
    c.setStreams([{ id: 'ko', pack: ko }]);
    c.setCommands({ nextVerse: ['넘어가세요'] });
    c.lookup('john 3:16');
    say('넘어 가세요', { stream: 'ko' });
    expect(live()).toBe('John 3:17');
    say('다음 절', { stream: 'ko' }); // removed
    expect(live()).toBe('John 3:17');
  });

  it('page turns said in both languages turn one page', () => {
    c.setStreams([
      { id: 'ko', pack: ko },
      { id: 'en', pack: en },
    ]);
    c.lookup('psalm 119:1-8');
    c.setPages(3, [1, 4, 7]);
    say('다음 페이지', { stream: 'ko' });
    say('next page', { stream: 'en' });
    expect(c.state.live!.page).toBe(2);
  });

  it('a removed correction word no longer corrects', () => {
    c.setCommands({ correction: ['oops'] });
    say('john three sixteen');
    say('oops john three seventeen');
    expect(live()).toBe('John 3:17');
    expect(c.state.history).toHaveLength(1);
  });
});
