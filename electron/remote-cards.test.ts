// API.Bible translations in the controller: fetched when shown, ordered on screen, safe fallbacks.
import { beforeEach, describe, expect, it } from 'vitest';
import { canonicalCounts, formatRef } from '../parser/shared/books';
import { en } from '../parser/en';
import type { VerseRef } from '../parser/shared/types';
import { type BibleSource, type Clock, Controller, type RemoteCardText } from './controller';

const clock: Clock = { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} };

const remoteCache = new Map<string, RemoteCardText>();
const key = (code: string, ref: VerseRef) => `${code}|${formatRef(ref)}`;

const bible: BibleSource = {
  ...canonicalCounts,
  chapters: canonicalCounts.chapters,
  verses: canonicalCounts.verses,
  translations: () => [
    { code: 'WEB', name: 'World English Bible', lang: 'en' },
    { code: 'KJV', name: 'King James Version', lang: 'en' },
    { code: 'KRV', name: '개역한글', lang: 'ko' },
    { code: 'NIV', name: 'NIV (New International Version)', lang: 'en' },
  ],
  getVerses: (tr, ref) => {
    if (tr === 'NIV') return remoteCache.get(key(tr, ref))?.verses ?? [];
    const out = [];
    for (let v = ref.verseStart; v <= ref.verseEnd; v++) out.push({ verse: v, text: `${tr} ${ref.chapter}:${v}` });
    return out;
  },
  isRemote: (tr) => tr === 'NIV',
  remoteCached: (tr, ref) => remoteCache.get(key(tr, ref)) ?? null,
};

const niv = (ref: VerseRef): RemoteCardText => {
  const verses = [];
  for (let v = ref.verseStart; v <= ref.verseEnd; v++) verses.push({ verse: v, text: `NIV ${ref.chapter}:${v}` });
  return { verses, footnotes: [{ verse: ref.verseStart, text: 'Or his only begotten Son' }], copyright: 'NIV® © Biblica, Inc.® Biblica.com', fumsToken: 'tok' };
};

let c: Controller;
let asked: { code: string; ref: VerseRef }[];
const live = () => c.state.live;
const codes = () => live()?.texts.map((t) => t.translation);

beforeEach(() => {
  remoteCache.clear();
  asked = [];
  c = new Controller({
    bible,
    pack: en,
    clock,
    onNeedRemote: (code, ref) => asked.push({ code, ref }),
    initial: { translations: ['NIV', 'KRV'] },
  });
});

describe('API.Bible text', () => {
  it('asks for uncached text and waits, then fills it in with its notice and footnotes', () => {
    c.lookup('john 3:16');
    expect(asked.map((a) => a.code)).toEqual(['NIV']);
    expect(live()!.texts[0]).toMatchObject({ translation: 'NIV', loading: true, verses: [] });
    c.fillRemote('NIV', asked[0]!.ref, niv(asked[0]!.ref));
    expect(live()!.texts[0]).toMatchObject({ translation: 'NIV', translationName: 'NIV', notice: 'NIV® © Biblica, Inc.® Biblica.com', fumsToken: 'tok' });
    expect(live()!.texts[0]!.loading).toBeUndefined();
    expect(live()!.texts[0]!.footnotes).toHaveLength(1);
    expect(codes()).toEqual(['NIV', 'KRV']);
  });

  it('uses cached text at once, without asking again', () => {
    const ref = { book: 43, chapter: 3, verseStart: 16, verseEnd: 16 };
    remoteCache.set(key('NIV', ref), niv(ref));
    c.lookup('john 3:16');
    expect(asked).toEqual([]);
    expect(live()!.texts[0]!.verses[0]!.text).toBe('NIV 3:16');
  });

  it('falls back to a built-in English translation when API.Bible fails, and says why', () => {
    c.lookup('john 3:16');
    c.fillRemote('NIV', asked[0]!.ref, { error: 'API.Bible could not be reached' });
    expect(codes()).toEqual(['WEB', 'KRV']);
    expect(c.state.notices.at(-1)).toMatch(/Could not show NIV.*could not be reached.*Showing World English Bible instead/);
  });

  it('shows a passage where the translation leaves out a verse', () => {
    c.lookup('matthew 17:20-22');
    const ref = asked[0]!.ref;
    c.fillRemote('NIV', ref, { ...niv(ref), verses: niv(ref).verses.filter((v) => v.verse !== 21) });
    expect(codes()).toEqual(['NIV', 'KRV']);
    expect(live()!.texts[0]!.verses.map((v) => v.verse)).toEqual([20, 22]);
  });

  it('treats an empty passage as a failure', () => {
    c.lookup('john 3:16-17');
    const ref = asked[0]!.ref;
    c.fillRemote('NIV', ref, { ...niv(ref), verses: [] });
    expect(codes()).toEqual(['WEB', 'KRV']);
  });

  it('ignores text that arrives after the card has moved on', () => {
    c.lookup('john 3:16');
    const first = asked[0]!.ref;
    c.lookup('romans 8:28');
    c.fillRemote('NIV', first, niv(first));
    expect(formatRef(live()!.ref)).toBe('Romans 8:28');
    expect(live()!.texts[0]!.loading).toBe(true);
  });

  it('shows at most 25 verses of an API.Bible translation', () => {
    expect(c.lookup('psalm 119:1-26')).toBe(false);
    expect(live()).toBeNull();
    expect(c.state.notices.at(-1)).toMatch(/at most 25 verses/);
    expect(c.lookup('psalm 119:1-25')).toBe(true);
  });

  it('a later API.Bible translation over the limit is left off, not the whole card', () => {
    c.setTranslations(['WEB', 'NIV']);
    c.lookup('psalm 119:1-26');
    expect(codes()).toEqual(['WEB']);
  });
});

describe('on-screen order', () => {
  it('shows the chosen translations top to bottom', () => {
    c.setTranslations(['KRV', 'KJV', 'WEB']);
    c.lookup('john 3:16');
    expect(codes()).toEqual(['KRV', 'KJV', 'WEB']);
  });

  it('drops unknown codes and keeps at least one translation', () => {
    c.setTranslations(['XYZ', 'KJV', 'KJV']);
    expect(c.state.translations).toEqual(['KJV']);
    c.setTranslations([]);
    expect(c.state.translations).toEqual(['WEB']);
  });

  it('reorders the verse already on screen', () => {
    c.setTranslations(['WEB', 'KRV']);
    c.lookup('john 3:16');
    c.setTranslations(['KRV', 'WEB']);
    expect(codes()).toEqual(['KRV', 'WEB']);
  });
});

describe('Korean from API.Bible, with none built in', () => {
  const klb: BibleSource = {
    ...bible,
    translations: () => [
      { code: 'WEB', name: 'World English Bible', lang: 'en' },
      { code: 'KJV', name: 'King James Version', lang: 'en' },
      { code: 'KLB', name: 'KLB (Korean Living Bible)', lang: 'ko' },
    ],
    getVerses: (tr, ref) => (tr === 'KLB' ? [] : bible.getVerses(tr, ref)),
    isRemote: (tr) => tr === 'KLB',
  };
  const start = (translations: string[]) =>
    (c = new Controller({ bible: klb, pack: en, clock, onNeedRemote: (code, ref) => asked.push({ code, ref }), initial: { translations } }));

  it('shows it as Korean, in its place', () => {
    start(['WEB', 'KLB']);
    c.lookup('john 3:16');
    const { ref } = asked[0]!;
    c.fillRemote('KLB', ref, niv(ref));
    expect(live()!.texts.map((t) => [t.translation, t.lang])).toEqual([
      ['WEB', 'en'],
      ['KLB', 'ko'],
    ]);
  });

  it('is left off when it fails, not replaced by a second English text', () => {
    start(['WEB', 'KLB']);
    c.lookup('john 3:16');
    c.fillRemote('KLB', asked[0]!.ref, { error: 'API.Bible could not be reached' });
    expect(codes()).toEqual(['WEB']);
    expect(c.state.notices.at(-1)).toMatch(/Could not show KLB.*Left off the screen/);
  });

  it('falls back to English when it was the only text', () => {
    start(['KLB']);
    c.lookup('john 3:16');
    c.fillRemote('KLB', asked[0]!.ref, { error: 'API.Bible could not be reached' });
    expect(codes()).toEqual(['WEB']);
  });
});

describe('built-in Korean', () => {
  const NOTICE = '성경전서 개역한글판 © 대한성서공회 1961';
  let missing = false; // the built-in Korean has no text for the verse
  const both: BibleSource = {
    ...bible,
    translations: () => [
      { code: 'WEB', name: 'World English Bible', lang: 'en' },
      { code: 'KRV', name: '개역한글', lang: 'ko', notice: NOTICE },
      { code: 'KLB', name: 'KLB (Korean Living Bible)', lang: 'ko' },
    ],
    getVerses: (tr, ref) => (tr === 'KLB' || (tr === 'KRV' && missing) ? [] : bible.getVerses(tr, ref)),
    isRemote: (tr) => tr === 'KLB',
  };
  const start = (translations: string[]) =>
    (c = new Controller({ bible: both, pack: en, clock, onNeedRemote: (code, ref) => asked.push({ code, ref }), initial: { translations } }));
  const failKlb = () => c.fillRemote('KLB', asked[0]!.ref, { error: 'API.Bible could not be reached' });

  beforeEach(() => (missing = false));

  it('carries its credit on every card, and English has none', () => {
    start(['WEB', 'KRV']);
    c.lookup('john 3:16');
    expect(live()!.texts.map((t) => t.notice)).toEqual([undefined, NOTICE]);
  });

  it('stands in for a Korean API.Bible text that fails, with its credit', () => {
    start(['WEB', 'KLB']);
    c.lookup('john 3:16');
    failKlb();
    expect(codes()).toEqual(['WEB', 'KRV']);
    expect(live()!.texts[1]!.notice).toBe(NOTICE);
    expect(c.state.notices.at(-1)).toMatch(/Could not show KLB.*Showing 개역한글 instead/);
  });

  it('is not shown twice when it is already on the card', () => {
    start(['KRV', 'KLB']);
    c.lookup('john 3:16');
    failKlb();
    expect(codes()).toEqual(['KRV']);
  });

  it('gives way to English when it lacks the verse and nothing else is on the card', () => {
    missing = true;
    start(['KLB']);
    c.lookup('john 3:16');
    failKlb();
    expect(codes()).toEqual(['WEB']);
  });
});
