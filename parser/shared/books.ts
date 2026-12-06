// The 66 books of the Protestant canon: ids, display names and canonical counts.
// The import script fails if any translation disagrees with CHAPTER_COUNTS.

import { VERSE_COUNTS } from './versification';
import type { Counts, VerseRef } from './types';

export type BookInfo = {
  id: number; // 1 Genesis .. 66 Revelation
  name: string; // display name
  short: string;
  ko: string; // 개역한글 book name
  chapters: number;
};

const RAW: [string, string, string][] = [
  ['Genesis', 'Gen', '창세기'],
  ['Exodus', 'Exod', '출애굽기'],
  ['Leviticus', 'Lev', '레위기'],
  ['Numbers', 'Num', '민수기'],
  ['Deuteronomy', 'Deut', '신명기'],
  ['Joshua', 'Josh', '여호수아'],
  ['Judges', 'Judg', '사사기'],
  ['Ruth', 'Ruth', '룻기'],
  ['1 Samuel', '1 Sam', '사무엘상'],
  ['2 Samuel', '2 Sam', '사무엘하'],
  ['1 Kings', '1 Kgs', '열왕기상'],
  ['2 Kings', '2 Kgs', '열왕기하'],
  ['1 Chronicles', '1 Chr', '역대상'],
  ['2 Chronicles', '2 Chr', '역대하'],
  ['Ezra', 'Ezra', '에스라'],
  ['Nehemiah', 'Neh', '느헤미야'],
  ['Esther', 'Esth', '에스더'],
  ['Job', 'Job', '욥기'],
  ['Psalms', 'Ps', '시편'],
  ['Proverbs', 'Prov', '잠언'],
  ['Ecclesiastes', 'Eccl', '전도서'],
  ['Song of Solomon', 'Song', '아가'],
  ['Isaiah', 'Isa', '이사야'],
  ['Jeremiah', 'Jer', '예레미야'],
  ['Lamentations', 'Lam', '예레미야애가'],
  ['Ezekiel', 'Ezek', '에스겔'],
  ['Daniel', 'Dan', '다니엘'],
  ['Hosea', 'Hos', '호세아'],
  ['Joel', 'Joel', '요엘'],
  ['Amos', 'Amos', '아모스'],
  ['Obadiah', 'Obad', '오바댜'],
  ['Jonah', 'Jonah', '요나'],
  ['Micah', 'Mic', '미가'],
  ['Nahum', 'Nah', '나훔'],
  ['Habakkuk', 'Hab', '하박국'],
  ['Zephaniah', 'Zeph', '스바냐'],
  ['Haggai', 'Hag', '학개'],
  ['Zechariah', 'Zech', '스가랴'],
  ['Malachi', 'Mal', '말라기'],
  ['Matthew', 'Matt', '마태복음'],
  ['Mark', 'Mark', '마가복음'],
  ['Luke', 'Luke', '누가복음'],
  ['John', 'John', '요한복음'],
  ['Acts', 'Acts', '사도행전'],
  ['Romans', 'Rom', '로마서'],
  ['1 Corinthians', '1 Cor', '고린도전서'],
  ['2 Corinthians', '2 Cor', '고린도후서'],
  ['Galatians', 'Gal', '갈라디아서'],
  ['Ephesians', 'Eph', '에베소서'],
  ['Philippians', 'Phil', '빌립보서'],
  ['Colossians', 'Col', '골로새서'],
  ['1 Thessalonians', '1 Thess', '데살로니가전서'],
  ['2 Thessalonians', '2 Thess', '데살로니가후서'],
  ['1 Timothy', '1 Tim', '디모데전서'],
  ['2 Timothy', '2 Tim', '디모데후서'],
  ['Titus', 'Titus', '디도서'],
  ['Philemon', 'Phlm', '빌레몬서'],
  ['Hebrews', 'Heb', '히브리서'],
  ['James', 'Jas', '야고보서'],
  ['1 Peter', '1 Pet', '베드로전서'],
  ['2 Peter', '2 Pet', '베드로후서'],
  ['1 John', '1 John', '요한일서'],
  ['2 John', '2 John', '요한이서'],
  ['3 John', '3 John', '요한삼서'],
  ['Jude', 'Jude', '유다서'],
  ['Revelation', 'Rev', '요한계시록'],
];

export const BOOKS: readonly BookInfo[] = RAW.map(([name, short, ko], i) => ({
  id: i + 1,
  name,
  short,
  ko,
  chapters: VERSE_COUNTS[i]!.length,
}));

/** Canonical chapter count per book id (index 0 unused). */
export const CHAPTER_COUNTS: readonly number[] = [0, ...BOOKS.map((b) => b.chapters)];

/** Books with a single chapter: "Jude 5" means Jude 1:5. */
export const SINGLE_CHAPTER_BOOKS: ReadonlySet<number> = new Set(BOOKS.filter((b) => b.chapters === 1).map((b) => b.id));

export function book(id: number): BookInfo {
  const b = BOOKS[id - 1];
  if (!b) throw new Error(`Unknown book id ${id}`);
  return b;
}

/** Counts from the canonical table. The app uses counts from the database instead. */
export const canonicalCounts: Counts = {
  chapters: (b) => VERSE_COUNTS[b - 1]?.length ?? 0,
  verses: (b, c) => VERSE_COUNTS[b - 1]?.[c - 1] ?? 0,
};

export function isValidRef(ref: VerseRef, counts: Counts): boolean {
  const { book: b, chapter, verseStart, verseEnd } = ref;
  if (!Number.isInteger(b) || b < 1 || b > 66) return false;
  if (chapter < 1 || chapter > counts.chapters(b)) return false;
  const n = counts.verses(b, chapter);
  return verseStart >= 1 && verseEnd >= verseStart && verseEnd <= n;
}

export function formatRef(ref: VerseRef, lang: 'en' | 'ko' = 'en'): string {
  const b = book(ref.book);
  const name = lang === 'ko' ? b.ko : b.name;
  const verses = ref.verseEnd > ref.verseStart ? `${ref.verseStart}-${ref.verseEnd}` : `${ref.verseStart}`;
  return `${name} ${ref.chapter}:${verses}`;
}

export function sameRef(a: VerseRef | null | undefined, b: VerseRef | null | undefined): boolean {
  return !!a && !!b && a.book === b.book && a.chapter === b.chapter && a.verseStart === b.verseStart && a.verseEnd === b.verseEnd;
}
