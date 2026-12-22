import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { VERSE_COUNTS } from '../parser/shared/versification';
import { USFM_CODES, type Row, type Source, checkChapterCounts, cleanText, correctCsv, createSchema, importTranslation, readCsv, readVpl } from './bible-db';
import { BibleStore } from '../electron/bible/store';

/** A complete skeleton Bible: every verse present, text "<code> b:c:v". */
function fullRows(tag: string, drop: (r: Row) => boolean = () => false): Row[] {
  const rows: Row[] = [];
  VERSE_COUNTS.forEach((chapters, bi) =>
    chapters.forEach((n, ci) => {
      for (let v = 1; v <= n; v++) {
        const r = { book: bi + 1, chapter: ci + 1, verse: v, text: `${tag} ${bi + 1}:${ci + 1}:${v}` };
        if (!drop(r)) rows.push(r);
      }
    }),
  );
  return rows;
}

const src = (code: string, lang: 'en' | 'ko'): Source => ({ code, name: code, lang, licence: 'test', source: 'test', file: '', format: 'vpl' });

describe('text cleanup', () => {
  it('strips footnotes, cross references and word markers', () => {
    expect(cleanText('In the beginning\\f + \\fr 1:1 \\ft note\\f*, God \\w created|strong="H1254"\\w* the heavens.')).toBe(
      'In the beginning, God created the heavens.',
    );
    expect(cleanText('He said \\x - \\xo 1:1 \\xt Gen 2:4\\x*hello')).toBe('He said hello');
    expect(cleanText('line one\n   line two')).toBe('line one line two');
    expect(cleanText('hath not the Father: [but] he', true)).toBe('hath not the Father: but he');
    expect(cleanText('א ALEPH. Blessed are the undefiled')).toBe('Blessed are the undefiled');
  });
});

describe('readers', () => {
  it('reads eBible verse-per-line', () => {
    expect(readVpl('GEN 1:1 In the beginning.\nPS1 1:1 skip\nREV 22:21 Amen.')).toEqual([
      { book: 1, chapter: 1, verse: 1, text: 'In the beginning.' },
      { book: 66, chapter: 22, verse: 21, text: 'Amen.' },
    ]);
    expect(USFM_CODES).toHaveLength(66);
  });
  it('reads quoted CSV fields', () => {
    const header = 'Book,Chapter,Verse,Text\n';
    const lines = Array.from({ length: 66 }, (_, i) => `B${i},1,1,"x, ""y"""`).join('\n');
    const rows = readCsv(header + lines);
    expect(rows[0]).toEqual({ book: 1, chapter: 1, verse: 1, text: 'x, "y"' });
    expect(rows[65]!.book).toBe(66);
  });
});

describe('corrections to a source file', () => {
  const csv = 'Book,Chapter,Verse,Text\nMark,1,1,wrnog\nMark,1,2,"right, as it is"';

  it('replaces only the verses listed', () => {
    expect(correctCsv(csv, '# note\nMark\t1\t1\twrong, no longer\n')).toBe(
      'Book,Chapter,Verse,Text\nMark,1,1,"wrong, no longer"\nMark,1,2,"right, as it is"',
    );
  });
  it('fails loudly on a verse that is not in the file', () => {
    expect(() => correctCsv(csv, 'Mark\t9\t99\tx')).toThrow(/Mark,9,99/);
  });
});

describe('import', () => {
  it('fails loudly when a book has the wrong chapter count', () => {
    const rows = fullRows('X', (r) => r.book === 19 && r.chapter === 150);
    expect(() => checkChapterCounts('X', rows)).toThrow(/Psalms: 149 chapters, expected 150/);
  });

  it('imports two translations and serves both through the store', () => {
    const db = new Database(':memory:');
    createSchema(db);
    importTranslation(db, src('EN', 'en'), fullRows('EN'));
    const ko = importTranslation(db, src('KO', 'ko'), fullRows('KO', (r) => r.book === 64 && r.verse === 15));
    expect(ko.countDisagreements).toEqual(['3 John 1: KO has 14, table has 15']);

    const store = new BibleStore(db);
    expect(store.chapters(43)).toBe(21);
    expect(store.verses(43, 3)).toBe(36);
    expect(store.verses(64, 1)).toBe(15); // larger count kept
    expect(store.getVerses('EN', { book: 43, chapter: 3, verseStart: 16, verseEnd: 18 }).map((v) => v.text)).toEqual([
      'EN 43:3:16',
      'EN 43:3:17',
      'EN 43:3:18',
    ]);
    expect(store.getVerses('KO', { book: 64, chapter: 1, verseStart: 15, verseEnd: 15 })).toEqual([]);
    expect(store.translations().map((t) => t.code)).toEqual(['EN', 'KO']);
  });

  it('keeps the credit a text must carry, and none for the others', () => {
    const db = new Database(':memory:');
    createSchema(db);
    importTranslation(db, src('EN', 'en'), fullRows('EN'));
    importTranslation(db, { ...src('KO', 'ko'), notice: '© KO 1961' }, fullRows('KO'));
    expect(new BibleStore(db).translations().map((t) => t.notice)).toEqual([null, '© KO 1961']);
  });

  it('leaves out a verse that holds only a note, so the note is never shown as Bible text', () => {
    const db = new Database(':memory:');
    createSchema(db);
    const notes = ['(없음)', '상동', '12절과 상동', '8절과 같음', '(앞절과 동일)'];
    const rows = fullRows('KO').map((r) => (r.book === 1 && r.chapter === 1 ? { ...r, text: notes[r.verse - 1] ?? r.text } : r));
    importTranslation(db, src('KO', 'ko'), rows);
    expect(new BibleStore(db).getVerses('KO', { book: 1, chapter: 1, verseStart: 1, verseEnd: 6 }).map((v) => v.verse)).toEqual([6]);
  });
});
