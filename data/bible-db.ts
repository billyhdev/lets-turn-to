// Building blocks for bible.sqlite: schema, source readers, text cleanup, import.
// Used by build-bible-db.ts and by tests. Runs in Node only.

import type Database from 'better-sqlite3';
import { BOOKS, CHAPTER_COUNTS } from '../parser/shared/books';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS translation (
  id        INTEGER PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,     -- 'WEB', 'KJV', 'KRV'
  name      TEXT NOT NULL,
  lang      TEXT NOT NULL,            -- 'en' | 'ko'
  licence   TEXT NOT NULL,
  notice    TEXT,                     -- credit shown under every verse, if the text needs one
  source    TEXT NOT NULL             -- where the text file came from
);

CREATE TABLE IF NOT EXISTS book (
  id        INTEGER PRIMARY KEY,      -- 1 Genesis .. 66 Revelation
  name      TEXT NOT NULL,            -- display name, 'Song of Solomon'
  short     TEXT NOT NULL,            -- 'Song'
  ko        TEXT NOT NULL,            -- '아가'
  chapters  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chapter (
  book_id   INTEGER NOT NULL REFERENCES book(id),
  chapter   INTEGER NOT NULL,
  verses    INTEGER NOT NULL,         -- verse count, used for validation
  PRIMARY KEY (book_id, chapter)
);

CREATE TABLE IF NOT EXISTS verse (
  translation_id INTEGER NOT NULL REFERENCES translation(id),
  book_id   INTEGER NOT NULL REFERENCES book(id),
  chapter   INTEGER NOT NULL,
  verse     INTEGER NOT NULL,
  text      TEXT NOT NULL,
  PRIMARY KEY (translation_id, book_id, chapter, verse)
) WITHOUT ROWID;
`;

/** USFM / eBible book codes in canonical order. */
export const USFM_CODES = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST',
  'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM',
  'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL',
  '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV',
];

export type Row = { book: number; chapter: number; verse: number; text: string };

export type Source = {
  code: string;
  name: string;
  lang: 'en' | 'ko';
  licence: string;
  /** Credit shown under every verse on the projector, for a text that needs one. */
  notice?: string;
  source: string;
  file: string;
  format: 'vpl' | 'csv';
  /** Remove [brackets] but keep their contents (KJV marks supplied words this way). */
  stripBrackets?: boolean;
  /** File of verses to replace because the source file has them wrong (CSV only). */
  corrections?: string;
};

/**
 * Removes USFM footnotes, cross-references, word attributes and other markers,
 * and joins poetry lines with spaces.
 */
export function cleanText(raw: string, stripBrackets = false): string {
  let s = raw;
  s = s.replace(/\\f\s.*?\\f\*/g, ''); // footnotes
  s = s.replace(/\\fe\s.*?\\fe\*/g, '');
  s = s.replace(/\\x\s.*?\\x\*/g, ''); // cross references
  s = s.replace(/\\\+?w\s+([^|\\]*?)(\|[^\\]*)?\\\+?w\*/g, '$1'); // \w word|strong="H1234"\w*
  s = s.replace(/\\[a-z]+\d*\*?/gi, ' '); // any other marker
  s = s.replace(/[¶]/g, ' ');
  s = s.replace(/^\s*[\u05D0-\u05EA]\s+[A-Z]+\.\s*/, ''); // Psalm 119 acrostic headings, e.g. "א ALEPH."

  if (stripBrackets) s = s.replace(/\[([^\]]*)\]/g, '$1');
  return s.replace(/\s+/g, ' ').trim();
}

/** eBible verse-per-line: "GEN 1:1 In the beginning..." */
export function readVpl(text: string): Row[] {
  const rows: Row[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^([1-3A-Z]{3})\s+(\d+):(\d+)\s+(.*)$/.exec(line.trim());
    if (!m) continue;
    const book = USFM_CODES.indexOf(m[1]!) + 1;
    if (book === 0) continue; // deuterocanon and front matter are ignored
    rows.push({ book, chapter: Number(m[2]), verse: Number(m[3]), text: m[4]! });
  }
  return rows;
}

/** Minimal RFC 4180 CSV line splitter. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * scrollmapper/bible_databases CSV: "Book,Chapter,Verse,Text".
 * Books are numbered in order of first appearance and must come to exactly 66.
 */
export function readCsv(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const header = splitCsvLine(lines[0] ?? '').map((h) => h.trim().toLowerCase());
  if (header.join(',') !== 'book,chapter,verse,text') throw new Error(`Unexpected CSV header: ${lines[0]}`);
  const order: string[] = [];
  const rows: Row[] = [];
  for (const line of lines.slice(1)) {
    const [name = '', c = '', v = '', ...rest] = splitCsvLine(line);
    if (!order.includes(name)) order.push(name);
    rows.push({ book: order.indexOf(name) + 1, chapter: Number(c), verse: Number(v), text: rest.join(',') });
  }
  if (order.length !== 66) throw new Error(`Expected 66 books in CSV, found ${order.length}`);
  return rows;
}

/**
 * Replaces verses that were copied wrongly in a source file. Lines are "Book<tab>chapter<tab>verse<tab>whole verse",
 * with the book named as in the CSV; lines starting with # are comments. Throws if a line matches no verse.
 */
export function correctCsv(csv: string, corrections: string): string {
  const fixes = new Map<string, string>();
  for (const line of corrections.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [book, chapter, verse, text] = line.split('\t');
    if (!book || !chapter || !verse || !text) throw new Error(`Bad correction line: ${line}`);
    fixes.set(`${book},${chapter},${verse}`, text);
  }
  const lines = csv.split(/\r?\n/).map((line) => {
    const key = splitCsvLine(line).slice(0, 3).join(',');
    const text = fixes.get(key);
    if (text === undefined) return line;
    fixes.delete(key);
    return `${key},"${text.replaceAll('"', '""')}"`;
  });
  if (fixes.size) throw new Error(`Corrections for verses that are not in the file: ${[...fixes.keys()].join('; ')}`);
  return lines.join('\n');
}

export function createSchema(db: Database.Database): void {
  db.exec(SCHEMA);
  const insert = db.prepare('INSERT OR REPLACE INTO book (id, name, short, ko, chapters) VALUES (?, ?, ?, ?, ?)');
  for (const b of BOOKS) insert.run(b.id, b.name, b.short, b.ko, b.chapters);
}

/** Throws if any book's chapter count differs from the canonical table. */
export function checkChapterCounts(code: string, rows: Row[]): void {
  const max = new Map<number, number>();
  for (const r of rows) max.set(r.book, Math.max(max.get(r.book) ?? 0, r.chapter));
  const errors: string[] = [];
  for (const b of BOOKS) {
    const got = max.get(b.id) ?? 0;
    if (got !== CHAPTER_COUNTS[b.id]) errors.push(`${b.name}: ${got} chapters, expected ${CHAPTER_COUNTS[b.id]}`);
  }
  if (errors.length) throw new Error(`${code} chapter counts do not match:\n  ${errors.join('\n  ')}`);
}

/**
 * Notes that stand where a verse would be in 개역한글, such as "(없음)" (none) or "12절과 상동" (same as
 * verse 12, where two verses are joined). They are not Bible text, so the verse counts as missing.
 */
const NOTE_NOT_VERSE = /^\(?((\d+|앞)절과 )?(상동|같음|동일|없음)\)?$/;

export type ImportReport = { verses: number; countDisagreements: string[] };

/**
 * Imports one translation. The chapter table is filled from the first import;
 * if a later translation disagrees on a verse count, it is logged and the larger number kept.
 */
export function importTranslation(db: Database.Database, src: Source, rawRows: Row[]): ImportReport {
  const rows = rawRows
    .map((r) => ({ ...r, text: cleanText(r.text, src.stripBrackets) }))
    .filter((r) => r.text.length > 0 && !NOTE_NOT_VERSE.test(r.text));
  checkChapterCounts(src.code, rows);

  const report: ImportReport = { verses: rows.length, countDisagreements: [] };
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM verse WHERE translation_id IN (SELECT id FROM translation WHERE code = ?)').run(src.code);
    db.prepare(
      `INSERT INTO translation (code, name, lang, licence, notice, source) VALUES (@code, @name, @lang, @licence, @notice, @source)
       ON CONFLICT(code) DO UPDATE SET name = excluded.name, lang = excluded.lang, licence = excluded.licence, notice = excluded.notice, source = excluded.source`,
    ).run({ ...src, notice: src.notice ?? null });
    const { id } = db.prepare('SELECT id FROM translation WHERE code = ?').get(src.code) as { id: number };
    const ins = db.prepare('INSERT OR REPLACE INTO verse (translation_id, book_id, chapter, verse, text) VALUES (?, ?, ?, ?, ?)');
    const counts = new Map<string, number>();
    for (const r of rows) {
      ins.run(id, r.book, r.chapter, r.verse, r.text);
      const k = `${r.book}:${r.chapter}`;
      counts.set(k, Math.max(counts.get(k) ?? 0, r.verse));
    }
    const get = db.prepare('SELECT verses FROM chapter WHERE book_id = ? AND chapter = ?');
    const put = db.prepare('INSERT OR REPLACE INTO chapter (book_id, chapter, verses) VALUES (?, ?, ?)');
    for (const [k, n] of counts) {
      const [b, c] = k.split(':').map(Number) as [number, number];
      const existing = get.get(b, c) as { verses: number } | undefined;
      if (existing && existing.verses !== n) {
        report.countDisagreements.push(`${BOOKS[b - 1]!.name} ${c}: ${src.code} has ${n}, table has ${existing.verses}`);
      }
      if (!existing || n > existing.verses) put.run(b, c, n);
    }
  });
  tx();
  return report;
}
