// The Bible the controller sees: built-in translations from bible.sqlite plus API.Bible ones.
// Verse counts and reference checks always come from the built-in database.

import type { VerseRef } from '../../parser/shared/types';
import type { RemoteBibles } from '../apibible/remote';
import type { BibleSource, RemoteCardText } from '../controller';
import type { BibleStore } from './store';

export type ListedTranslation = { code: string; name: string; lang: 'en' | 'ko'; remote: boolean; notice?: string | null };

export class CompositeBible implements BibleSource {
  constructor(
    readonly local: BibleStore,
    readonly remote: RemoteBibles,
  ) {}

  chapters(book: number): number {
    return this.local.chapters(book);
  }

  verses(book: number, chapter: number): number {
    return this.local.verses(book, chapter);
  }

  translations(): ListedTranslation[] {
    const local = this.local.translations().map(({ code, name, lang, notice }) => ({ code, name, lang, remote: false, notice }));
    const taken = new Set(local.map((t) => t.code));
    const remote = this.remote
      .list()
      .filter((t) => !taken.has(t.code))
      .map((t) => ({ code: t.code, name: `${t.code} (${t.name})`, lang: t.lang ?? ('en' as const), remote: true }));
    return [...local, ...remote];
  }

  getVerses(translation: string, ref: VerseRef): { verse: number; text: string }[] {
    if (this.isRemote(translation)) return this.remote.cached(translation, ref)?.verses ?? [];
    return this.local.getVerses(translation, ref);
  }

  isRemote(translation: string): boolean {
    return this.remote.has(translation) && !this.local.translations().some((t) => t.code === translation);
  }

  remoteCached(translation: string, ref: VerseRef): RemoteCardText | null {
    return this.remote.cached(translation, ref);
  }
}
