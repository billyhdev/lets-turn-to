// The 66 books of the Protestant canon: ids, display names and canonical counts.
// The import script fails if any translation disagrees with CHAPTER_COUNTS.

import { VERSE_COUNTS } from './versification';
import type { Counts, Lang, VerseRef } from './types';

export type BookInfo = {
  id: number; // 1 Genesis .. 66 Revelation
  name: string; // display name
  short: string;
  ko: string; // 개역한글 book name
  km: string; // Khmer Standard Version (2005) book name
  chapters: number;
};

const RAW: [string, string, string, string][] = [
  ['Genesis', 'Gen', '창세기', 'លោកុប្បត្តិ'],
  ['Exodus', 'Exod', '출애굽기', 'និក្ខមនំ'],
  ['Leviticus', 'Lev', '레위기', 'លេវីវិន័យ'],
  ['Numbers', 'Num', '민수기', 'ជនគណនា'],
  ['Deuteronomy', 'Deut', '신명기', 'ទុតិយកថា'],
  ['Joshua', 'Josh', '여호수아', 'យ៉ូស្វេ'],
  ['Judges', 'Judg', '사사기', 'ចៅហ្វាយ'],
  ['Ruth', 'Ruth', '룻기', 'នាងរស់'],
  ['1 Samuel', '1 Sam', '사무엘상', '១ សាំយូអែល'],
  ['2 Samuel', '2 Sam', '사무엘하', '២ សាំយូអែល'],
  ['1 Kings', '1 Kgs', '열왕기상', '១ ពង្សាវតារក្សត្រ'],
  ['2 Kings', '2 Kgs', '열왕기하', '២ ពង្សាវតារក្សត្រ'],
  ['1 Chronicles', '1 Chr', '역대상', '១ របាក្សត្រ'],
  ['2 Chronicles', '2 Chr', '역대하', '២ របាក្សត្រ'],
  ['Ezra', 'Ezra', '에스라', 'អែសរ៉ា'],
  ['Nehemiah', 'Neh', '느헤미야', 'នេហេមា'],
  ['Esther', 'Esth', '에스더', 'នាងអេសធើរ'],
  ['Job', 'Job', '욥기', 'យ៉ូប'],
  ['Psalms', 'Ps', '시편', 'ទំនុកតម្កើង'],
  ['Proverbs', 'Prov', '잠언', 'សុភាសិត'],
  ['Ecclesiastes', 'Eccl', '전도서', 'សាស្ដា'],
  ['Song of Solomon', 'Song', '아가', 'បទចំរៀង'],
  ['Isaiah', 'Isa', '이사야', 'អេសាយ'],
  ['Jeremiah', 'Jer', '예레미야', 'យេរេមា'],
  ['Lamentations', 'Lam', '예레미야애가', 'បរិទេវ'],
  ['Ezekiel', 'Ezek', '에스겔', 'អេសេគាល'],
  ['Daniel', 'Dan', '다니엘', 'ដានីយ៉ែល'],
  ['Hosea', 'Hos', '호세아', 'ហូសេ'],
  ['Joel', 'Joel', '요엘', 'យ៉ូអែល'],
  ['Amos', 'Amos', '아모스', 'អេម៉ុស'],
  ['Obadiah', 'Obad', '오바댜', 'អូបាឌា'],
  ['Jonah', 'Jonah', '요나', 'យ៉ូណាស'],
  ['Micah', 'Mic', '미가', 'មីកា'],
  ['Nahum', 'Nah', '나훔', 'ណាហ៊ូម'],
  ['Habakkuk', 'Hab', '하박국', 'ហាបាគូក'],
  ['Zephaniah', 'Zeph', '스바냐', 'សេផានា'],
  ['Haggai', 'Hag', '학개', 'ហាកាយ'],
  ['Zechariah', 'Zech', '스가랴', 'សាការី'],
  ['Malachi', 'Mal', '말라기', 'ម៉ាឡាគី'],
  ['Matthew', 'Matt', '마태복음', 'ម៉ាថាយ'],
  ['Mark', 'Mark', '마가복음', 'ម៉ាកុស'],
  ['Luke', 'Luke', '누가복음', 'លូកា'],
  ['John', 'John', '요한복음', 'យ៉ូហាន'],
  ['Acts', 'Acts', '사도행전', 'កិច្ចការ'],
  ['Romans', 'Rom', '로마서', 'រ៉ូម'],
  ['1 Corinthians', '1 Cor', '고린도전서', '១ កូរិនថូស'],
  ['2 Corinthians', '2 Cor', '고린도후서', '២ កូរិនថូស'],
  ['Galatians', 'Gal', '갈라디아서', 'កាឡាទី'],
  ['Ephesians', 'Eph', '에베소서', 'អេភេសូ'],
  ['Philippians', 'Phil', '빌립보서', 'ភីលីព'],
  ['Colossians', 'Col', '골로새서', 'កូឡូស'],
  ['1 Thessalonians', '1 Thess', '데살로니가전서', '១ ថេស្សាឡូនិក'],
  ['2 Thessalonians', '2 Thess', '데살로니가후서', '២ ថេស្សាឡូនិក'],
  ['1 Timothy', '1 Tim', '디모데전서', '១ ធីម៉ូថេ'],
  ['2 Timothy', '2 Tim', '디모데후서', '២ ធីម៉ូថេ'],
  ['Titus', 'Titus', '디도서', 'ទីតុស'],
  ['Philemon', 'Phlm', '빌레몬서', 'ភីលេម៉ូន'],
  ['Hebrews', 'Heb', '히브리서', 'ហេប្រឺ'],
  ['James', 'Jas', '야고보서', 'យ៉ាកុប'],
  ['1 Peter', '1 Pet', '베드로전서', '១ ពេត្រុស'],
  ['2 Peter', '2 Pet', '베드로후서', '២ ពេត្រុស'],
  ['1 John', '1 John', '요한일서', '១ យ៉ូហាន'],
  ['2 John', '2 John', '요한이서', '២ យ៉ូហាន'],
  ['3 John', '3 John', '요한삼서', '៣ យ៉ូហាន'],
  ['Jude', 'Jude', '유다서', 'យូដាស'],
  ['Revelation', 'Rev', '요한계시록', 'វិវរណៈ'],
];

export const BOOKS: readonly BookInfo[] = RAW.map(([name, short, ko, km], i) => ({
  id: i + 1,
  name,
  short,
  ko,
  km,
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

/** "3:16" -> "៣:១៦", as Khmer Bibles print it. */
const khmerDigits = (x: string): string => x.replace(/\d/g, (d) => String.fromCharCode(0x17e0 + Number(d)));

export function formatRef(ref: VerseRef, lang: Lang = 'en'): string {
  const b = book(ref.book);
  const verses = ref.verseEnd > ref.verseStart ? `${ref.verseStart}-${ref.verseEnd}` : `${ref.verseStart}`;
  if (lang === 'km') return `${b.km} ${khmerDigits(`${ref.chapter}:${verses}`)}`;
  return `${lang === 'ko' ? b.ko : b.name} ${ref.chapter}:${verses}`;
}

export function sameRef(a: VerseRef | null | undefined, b: VerseRef | null | undefined): boolean {
  return !!a && !!b && a.book === b.book && a.chapter === b.chapter && a.verseStart === b.verseStart && a.verseEnd === b.verseEnd;
}
