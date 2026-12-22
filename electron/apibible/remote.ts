// API.Bible translations (NIV, NLT, MSG, and KLB in Korean): fetched when shown, cached encrypted for at most 30 days,
// usage reported to FUMS each time a verse is displayed. The key stays in the main process.
// Electron-free: storage, encryption and fetch are injected so this can be tested.

import { randomUUID } from 'node:crypto';
import type { VerseRef } from '../../parser/shared/types';
import { type BibleSummary, type Footnote, MAX_REMOTE_VERSES, WANTED, htmlToText, parsePassageJson, passageId, pickBibles } from './content';

export const API_BASE = 'https://rest.api.bible/v1';
export const FUMS_URL = 'https://fums.api.bible/f3';
export const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** One API.Bible translation available to the key. Saved in settings so it is known at startup. */
export type RemoteTranslation = {
  code: string; // our code and the abbreviation shown with every verse: NIV, NLT, MSG, KLB
  lang?: 'en' | 'ko'; // absent in lists saved before Korean was offered: English
  bibleId: string;
  name: string; // e.g. "New International Version 2011"
  copyright: string; // short notice from the API, shown under the verse
  info: string; // full notices (plain text), shown in Credits
  publisherSite: string;
};

export type RemoteText = {
  verses: { verse: number; text: string }[];
  footnotes: Footnote[];
  copyright: string;
  fumsToken: string;
};

type CacheEntry = RemoteText & { fetchedAt: number };

export type Deps = {
  getKey: () => string | null;
  fetch: typeof fetch;
  now: () => number;
  /** Encrypted cache blob: read returns null when absent; write(null) deletes it. */
  readCache: () => string | null;
  writeCache: (data: string | null) => void;
  encrypt: (s: string) => string;
  decrypt: (s: string) => string;
  loadTranslations: () => RemoteTranslation[];
  saveTranslations: (t: RemoteTranslation[]) => void;
  deviceId: string;
  /** Called for each request to API.Bible's content API (not FUMS), for the usage meter. */
  onRequest?: () => void;
  log?: (msg: string) => void;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Plain-language reason for the operator. */
export function describeError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return 'the API.Bible key was refused';
    if (e.status === 403) return 'this key is not licensed for that translation';
    if (e.status === 404) return 'API.Bible has no text for that passage';
    if (e.status === 429) return 'the API.Bible usage limit was reached';
    return `API.Bible error ${e.status}`;
  }
  return 'API.Bible could not be reached (check the internet connection)';
}

export class RemoteBibles {
  private translations: RemoteTranslation[];
  private cache = new Map<string, CacheEntry>();
  private cacheOpened = false;
  private inflight = new Map<string, Promise<RemoteText>>();
  /** A new id every time the app starts, as FUMS asks. */
  readonly sessionId = randomUUID();

  constructor(private readonly d: Deps) {
    this.translations = d.loadTranslations();
  }

  /**
   * Reads the saved verses and drops expired ones. Not done in the constructor: decrypting can make
   * macOS ask for a password, and that must wait until the app's window is up.
   */
  openCache(): void {
    if (this.cacheOpened) return;
    this.cacheOpened = true;
    this.loadCache();
  }

  list(): RemoteTranslation[] {
    return this.translations;
  }

  has(code: string): boolean {
    return this.translations.some((t) => t.code === code);
  }

  private find(code: string): RemoteTranslation | undefined {
    return this.translations.find((t) => t.code === code);
  }

  // ------------------------------------------------------------------ cache

  private loadCache(): void {
    const blob = this.d.readCache();
    if (!blob) return;
    try {
      const entries = JSON.parse(this.d.decrypt(blob)) as [string, CacheEntry][];
      const now = this.d.now();
      const ids = new Set(this.translations.map((t) => t.bibleId));
      for (const [k, v] of entries) {
        // Refresh at least every 30 days; drop anything for a translation the key no longer has.
        if (now - v.fetchedAt < CACHE_MAX_AGE_MS && ids.has(k.split('|')[0]!)) this.cache.set(k, v);
      }
    } catch {
      this.d.writeCache(null); // unreadable (e.g. a different machine): start again
    }
    if (this.cache.size === 0) this.d.writeCache(null);
  }

  private saveCache(): void {
    if (this.cache.size === 0) {
      this.d.writeCache(null);
      return;
    }
    try {
      this.d.writeCache(this.d.encrypt(JSON.stringify([...this.cache.entries()])));
    } catch (e) {
      // No secure storage: keep verses in memory only, never on disk unencrypted.
      this.d.writeCache(null);
      this.d.log?.(`API.Bible cache not saved: ${String(e)}`);
    }
  }

  /** Clears every saved verse (key removed or changed, licence ended). */
  clearCache(bibleId?: string): void {
    this.openCache();
    if (bibleId) {
      for (const k of [...this.cache.keys()]) if (k.startsWith(`${bibleId}|`)) this.cache.delete(k);
    } else this.cache.clear();
    this.saveCache();
  }

  /** Cached text if fresh and complete, else null. Synchronous, for building a card at once. */
  cached(code: string, ref: VerseRef): RemoteText | null {
    this.openCache();
    const t = this.find(code);
    if (!t) return null;
    const k = `${t.bibleId}|${passageId(ref)}`;
    const e = this.cache.get(k);
    if (!e) return null;
    if (this.d.now() - e.fetchedAt >= CACHE_MAX_AGE_MS) {
      this.cache.delete(k);
      this.saveCache();
      return null;
    }
    return e;
  }

  // ------------------------------------------------------------------ network

  private async get<T>(path: string): Promise<T> {
    const key = this.d.getKey();
    if (!key) throw new ApiError('No API.Bible key', 401);
    this.d.onRequest?.();
    const res = await this.d.fetch(`${API_BASE}${path}`, { headers: { 'api-key': key, accept: 'application/json' } });
    if (!res.ok) throw new ApiError(`API.Bible ${res.status} for ${path}`, res.status);
    return (await res.json()) as T;
  }

  /**
   * Asks API.Bible which Bibles the key can use, and keeps the English and Korean ones.
   * Clears saved verses of any translation the key no longer has.
   */
  async refresh(): Promise<{ found: string[]; missing: string[] }> {
    if (!this.d.getKey()) {
      this.translations = [];
      this.d.saveTranslations([]);
      this.clearCache();
      return { found: [], missing: WANTED.map((w) => w.code) };
    }
    let list: { data: BibleSummary[] };
    try {
      list = await this.get<{ data: BibleSummary[] }>('/bibles?language=eng&include-full-details=true');
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        this.translations = [];
        this.d.saveTranslations([]);
        this.clearCache();
      }
      throw e;
    }
    const picked = pickBibles([...(list.data ?? []), ...(await this.koreanBibles())]);
    const next: RemoteTranslation[] = [];
    for (const { code, lang, publisherSite, bible } of picked) {
      let copyright = htmlToText(bible.copyright ?? '');
      let info = htmlToText(bible.info ?? '');
      // One request each, so only for the well-known ones. Any verse shown brings its own copyright line too.
      if (!copyright && publisherSite) try {
        const full = await this.get<{ data: { copyright?: string; info?: string; name?: string } }>(`/bibles/${encodeURIComponent(bible.id)}`);
        copyright = htmlToText(full.data.copyright ?? '');
        info = htmlToText(full.data.info ?? '');
      } catch (e) {
        this.d.log?.(`API.Bible details for ${code}: ${String(e)}`);
      }
      next.push({
        code,
        lang,
        bibleId: bible.id,
        name: bible.name ?? code,
        copyright,
        info,
        publisherSite,
      });
    }
    const keep = new Set(next.map((t) => t.bibleId));
    for (const t of this.translations) if (!keep.has(t.bibleId)) this.clearCache(t.bibleId);
    this.translations = next;
    this.d.saveTranslations(next);
    return { found: next.map((t) => t.code), missing: WANTED.map((w) => w.code).filter((c) => !next.some((t) => t.code === c)) };
  }

  /**
   * The key's Korean Bibles. A key without any must not cost it the English ones, so a refusal counts
   * as none. Any other failure (no internet, usage limit) is passed on, which keeps the last known list.
   */
  private async koreanBibles(): Promise<BibleSummary[]> {
    try {
      return (await this.get<{ data: BibleSummary[] }>('/bibles?language=kor&include-full-details=true')).data ?? [];
    } catch (e) {
      if (e instanceof ApiError && [400, 403, 404].includes(e.status)) return [];
      throw e;
    }
  }

  /** Fetches a passage (at most 25 verses), caches it encrypted, and returns it. */
  fetchPassage(code: string, ref: VerseRef): Promise<RemoteText> {
    const t = this.find(code);
    if (!t) return Promise.reject(new ApiError(`${code} is not available`, 403));
    if (ref.verseEnd - ref.verseStart + 1 > MAX_REMOTE_VERSES) {
      return Promise.reject(new Error(`At most ${MAX_REMOTE_VERSES} verses at a time`));
    }
    const pid = passageId(ref);
    const k = `${t.bibleId}|${pid}`;
    const running = this.inflight.get(k);
    if (running) return running;
    const p = (async () => {
      const q = new URLSearchParams({
        'content-type': 'json',
        'include-notes': 'true',
        'include-titles': 'false',
        'include-chapter-numbers': 'false',
        'include-verse-numbers': 'true',
        'include-verse-spans': 'false',
      });
      try {
        const res = await this.get<{ data: { content: unknown; copyright?: string }; meta?: { fumsToken?: string } }>(
          `/bibles/${encodeURIComponent(t.bibleId)}/passages/${pid}?${q.toString()}`,
        );
        const parsed = parsePassageJson(res.data.content, ref);
        const entry: CacheEntry = {
          ...parsed,
          copyright: withSite(htmlToText(res.data.copyright ?? '') || t.copyright, t.publisherSite),
          fumsToken: res.meta?.fumsToken ?? '',
          fetchedAt: this.d.now(),
        };
        this.openCache();
        this.cache.set(k, entry);
        this.saveCache();
        return entry;
      } catch (e) {
        // A refused licence ends the right to keep its text.
        if (e instanceof ApiError && e.status === 403) this.clearCache(t.bibleId);
        throw e;
      } finally {
        this.inflight.delete(k);
      }
    })();
    this.inflight.set(k, p);
    return p;
  }

  /** Reports one display of API.Bible text to FUMS. Failures are logged, never shown on screen. */
  async reportDisplay(tokens: string[]): Promise<void> {
    const ts = tokens.filter(Boolean);
    if (!ts.length) return;
    const q = new URLSearchParams();
    for (const t of ts) q.append('t', t);
    q.set('dId', this.d.deviceId);
    q.set('sId', this.sessionId);
    try {
      await this.d.fetch(`${FUMS_URL}?${q.toString()}`);
    } catch (e) {
      this.d.log?.(`FUMS report failed: ${String(e)}`);
    }
  }
}

/** The on-screen notice names the publisher's site (e.g. Biblica.com) if the API's notice does not. */
export function withSite(copyright: string, site: string): string {
  if (!copyright) return site;
  return copyright.toLowerCase().includes(site.toLowerCase()) ? copyright : `${copyright} ${site}`;
}
