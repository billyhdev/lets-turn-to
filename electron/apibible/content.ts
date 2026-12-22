// Pure helpers for API.Bible: passage ids and turning a JSON passage into per-verse text.
// No Electron, no network. The text is never edited: only whitespace between pieces is joined.

import type { VerseRef } from '../../parser/shared/types';

/** USFM book codes for book ids 1 (Genesis) to 66 (Revelation), as API.Bible uses them. */
export const USFM = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB',
  'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP',
  'HAG', 'ZEC', 'MAL', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI',
  '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV',
] as const;

/** API.Bible shows at most this many verses at a time (licence terms). */
export const MAX_REMOTE_VERSES = 25;

export function verseId(book: number, chapter: number, verse: number): string {
  const code = USFM[book - 1];
  if (!code) throw new Error(`No book ${book}`);
  return `${code}.${chapter}.${verse}`;
}

/** "JHN.3.16" for one verse, "JHN.3.16-JHN.3.18" for a range. */
export function passageId(ref: VerseRef): string {
  const a = verseId(ref.book, ref.chapter, ref.verseStart);
  return ref.verseEnd > ref.verseStart ? `${a}-${verseId(ref.book, ref.chapter, ref.verseEnd)}` : a;
}

export type Footnote = { verse: number; text: string };
/** label is set when a translation joins verses into one block, e.g. "16–18" in The Message. */
export type PassageText = { verses: { verse: number; text: string; label?: string }[]; footnotes: Footnote[] };

type Node = {
  type?: string;
  name?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  items?: Node[];
};

/** Verse number from a verse id such as "JHN.3.16" (or "JHN.3.16-17": the first verse). */
function verseOf(id: unknown, ref: VerseRef): number | null {
  if (typeof id !== 'string') return null;
  const parts = id.split('.');
  if (parts.length < 3) return null;
  const n = parseInt(parts[2]!, 10);
  if (!Number.isFinite(n) || n < ref.verseStart || n > ref.verseEnd) return null;
  return n;
}

/** Last verse of a joined id such as "JHN.3.16-JHN.3.18", else null. */
function spanEnd(id: unknown): number | null {
  if (typeof id !== 'string' || !id.includes('-')) return null;
  const last = id.split('-').pop()!.split('.');
  const n = parseInt(last[last.length - 1]!, 10);
  return Number.isFinite(n) ? n : null;
}

function textOf(n: Node): string {
  if (n.type === 'text') return n.text ?? '';
  return (n.items ?? []).map(textOf).join('');
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Reads content-type=json passage content. Verse text comes from text nodes tagged with a verseId;
 * verse-number tags are skipped; footnotes (note tags) are collected separately, keyed to their verse.
 */
export function parsePassageJson(content: unknown, ref: VerseRef): PassageText {
  const verses = new Map<number, string>();
  const spans = new Map<number, number>(); // first verse -> last verse of a joined block
  const notes: Footnote[] = [];
  let current: number | null = null;

  const walk = (n: Node): void => {
    if (n.type === 'text') {
      const v = verseOf(n.attrs?.verseId, ref);
      if (v !== null) {
        current = v;
        const end = spanEnd(n.attrs?.verseId);
        if (end !== null && end > v) spans.set(v, end);
        verses.set(v, (verses.get(v) ?? '') + (n.text ?? ''));
      }
      return;
    }
    if (n.name === 'verse') {
      const sid = n.attrs?.sid;
      if (typeof sid === 'string') {
        const m = /:(\d+)/.exec(sid);
        if (m) current = parseInt(m[1]!, 10);
      }
      return; // the verse number itself is not text
    }
    if (n.name === 'note') {
      const first = (n.items ?? []).find((i) => i.attrs?.verseId);
      const v = verseOf(first?.attrs?.verseId, ref) ?? current;
      // Drop the leading "3:16" origin reference (style fr); keep the note text as given.
      const body = (n.items ?? []).filter((i) => i.attrs?.style !== 'fr').map(textOf).join('');
      const text = tidy(body);
      if (v !== null && text) notes.push({ verse: v, text });
      return;
    }
    for (const c of n.items ?? []) walk(c);
    // Separate paragraphs and poetry lines by a space so words do not run together.
    if (n.name === 'para' && current !== null) verses.set(current, (verses.get(current) ?? '') + ' ');
  };

  if (Array.isArray(content)) for (const n of content as Node[]) walk(n);
  return {
    verses: [...verses.entries()]
      .map(([verse, text]) => (spans.has(verse) ? { verse, text: tidy(text), label: `${verse}–${spans.get(verse)}` } : { verse, text: tidy(text) }))
      .filter((v) => v.text)
      .sort((a, b) => a.verse - b.verse),
    footnotes: notes,
  };
}

/** API.Bible info fields are HTML; the credits view shows plain text. */
export function htmlToText(html: string): string {
  return tidy(
    html
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&copy;/g, '©')
      .replace(/&reg;/g, '®')
      .replace(/&trade;/g, '™'),
  );
}

/** The best-known translations on API.Bible, and how to recognise them in /bibles. */
export const WANTED = [
  { code: 'NIV', lang: 'en', abbreviations: ['NIV', 'NIV11', 'NIV2011'], name: /new international version/i, publisherSite: 'Biblica.com' },
  { code: 'NLT', lang: 'en', abbreviations: ['NLT', 'NLT15'], name: /new living translation/i, publisherSite: 'Tyndale.com' },
  { code: 'MSG', lang: 'en', abbreviations: ['MSG', 'TM'], name: /\bmessage\b/i, publisherSite: 'NavPress.com' },
  { code: 'KLB', lang: 'ko', abbreviations: ['KLB', 'KLB85', 'KLB1985'], name: /korean living bible|현대인의\s*성경/i, publisherSite: 'Biblica.com' },
] as const;

export type BibleSummary = {
  id: string;
  abbreviation?: string;
  abbreviationLocal?: string;
  name?: string;
  nameLocal?: string;
  language?: { id?: string };
  /** Only with include-full-details, and not promised by the API's documentation. */
  copyright?: string;
  info?: string;
};

/** Already in the app, so not offered a second time. */
const BUILT_IN = new Set(['WEB', 'KJV']);

/** These number psalms or verses differently from the app's references, so they could show the wrong verse. */
const OTHER_NUMBERING = /septuagint|brenton|\blxx|douay|rheims|vulgate|tanakh|jewish publication|\bjps\b/i;

export type PickedBible = { code: string; lang: 'en' | 'ko'; publisherSite: string; bible: BibleSummary };

const clean = (x: string | undefined) => (x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** "engASV" -> "ASV": API.Bible often puts the language in front. */
const shortName = (b: BibleSummary) => clean((b.abbreviationLocal || b.abbreviation || '').replace(/^(eng|kor)(?=[A-Z])/, '')) || clean(b.id).slice(0, 6);

/**
 * Every English and Korean Bible the key can use, as the versions to offer. The ones in WANTED come
 * first and keep their usual code (an exact abbreviation first, then the name); the rest go by name.
 */
export function pickBibles(bibles: BibleSummary[]): PickedBible[] {
  const out: PickedBible[] = [];
  const english = bibles.filter((b) => !b.language?.id || b.language.id === 'eng');
  const korean = bibles.filter((b) => b.language?.id === 'kor');
  for (const w of WANTED) {
    const candidates = w.lang === 'ko' ? korean : english;
    const byAbbr = candidates.find((b) => [b.abbreviation, b.abbreviationLocal].some((a) => (w.abbreviations as readonly string[]).includes(clean(a))));
    const bible = byAbbr ?? candidates.find((b) => w.name.test(b.name ?? '') || w.name.test(b.nameLocal ?? ''));
    if (bible) out.push({ code: w.code, lang: w.lang, publisherSite: w.publisherSite, bible });
  }
  const ids = new Set(out.map((p) => p.bible.id));
  const codes = new Set<string>([...BUILT_IN, ...WANTED.map((w) => w.code)]);
  const rest = [...english, ...korean].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id));
  for (const bible of rest) {
    const short = shortName(bible);
    if (ids.has(bible.id) || BUILT_IN.has(short) || OTHER_NUMBERING.test(`${bible.name ?? ''} ${bible.abbreviation ?? ''}`)) continue;
    // The id keeps two editions with the same abbreviation apart, and stays the same at every check.
    const code = codes.has(short) ? `${short}-${clean(bible.id).slice(0, 6)}` : short;
    ids.add(bible.id);
    codes.add(code);
    out.push({ code, lang: bible.language?.id === 'kor' ? 'ko' : 'en', publisherSite: '', bible });
  }
  return out;
}
