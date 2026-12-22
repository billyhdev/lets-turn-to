// Read-only access to bible.sqlite. Runs in the main process.

import Database from 'better-sqlite3';
import type { Counts, VerseRef } from '../../parser/shared/types';

export type TranslationInfo = { code: string; name: string; lang: 'en' | 'ko'; licence: string; notice: string | null };
export type VerseText = { verse: number; text: string };

export class BibleStore implements Counts {
  private readonly db: Database.Database;
  private readonly chapterCounts = new Map<number, number>();
  private readonly verseCounts = new Map<string, number>();
  private readonly translationIds = new Map<string, number>();
  private readonly getStmt: Database.Statement;

  constructor(pathOrDb: string | Database.Database) {
    this.db = typeof pathOrDb === 'string' ? new Database(pathOrDb, { readonly: true, fileMustExist: true }) : pathOrDb;
    for (const r of this.db.prepare('SELECT id, chapters FROM book').all() as { id: number; chapters: number }[]) {
      this.chapterCounts.set(r.id, r.chapters);
    }
    for (const r of this.db.prepare('SELECT book_id, chapter, verses FROM chapter').all() as {
      book_id: number;
      chapter: number;
      verses: number;
    }[]) {
      this.verseCounts.set(`${r.book_id}:${r.chapter}`, r.verses);
    }
    for (const r of this.db.prepare('SELECT id, code FROM translation').all() as { id: number; code: string }[]) {
      this.translationIds.set(r.code, r.id);
    }
    this.getStmt = this.db.prepare(
      'SELECT verse, text FROM verse WHERE translation_id = ? AND book_id = ? AND chapter = ? AND verse BETWEEN ? AND ? ORDER BY verse',
    );
  }

  chapters(book: number): number {
    return this.chapterCounts.get(book) ?? 0;
  }

  verses(book: number, chapter: number): number {
    return this.verseCounts.get(`${book}:${chapter}`) ?? 0;
  }

  translations(): TranslationInfo[] {
    return this.db.prepare('SELECT code, name, lang, licence, notice FROM translation ORDER BY id').all() as TranslationInfo[];
  }

  /** Verses of ref in one translation. Missing verses are simply absent from the result. */
  getVerses(translation: string, ref: VerseRef): VerseText[] {
    const id = this.translationIds.get(translation);
    if (id === undefined) return [];
    return this.getStmt.all(id, ref.book, ref.chapter, ref.verseStart, ref.verseEnd) as VerseText[];
  }

  close(): void {
    this.db.close();
  }
}
