import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, CACHE_MAX_AGE_MS, RemoteBibles, type Deps, type RemoteTranslation, withSite } from './remote';

const ref = { book: 43, chapter: 3, verseStart: 16, verseEnd: 16 };
const content = [{ name: 'para', type: 'tag', items: [{ type: 'text', text: 'For God so loved the world', attrs: { verseId: 'JHN.3.16' } }] }];

let now = 1_000;
let disk: string | null = null;
let calls: string[] = [];
let saved: RemoteTranslation[] = [];
let respond: (url: string) => { status: number; body: unknown };
let key: string | null = 'k';

const deps = (): Deps => ({
  getKey: () => key,
  fetch: (async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push(url);
    if (url.startsWith('https://rest.api.bible')) expect(init?.headers?.['api-key']).toBe('k');
    const r = respond(url);
    return { ok: r.status < 400, status: r.status, json: async () => r.body } as Response;
  }) as unknown as typeof fetch,
  now: () => now,
  readCache: () => disk,
  writeCache: (d) => (disk = d),
  encrypt: (s) => `enc:${Buffer.from(s).toString('base64')}`,
  decrypt: (s) => Buffer.from(s.replace(/^enc:/, ''), 'base64').toString(),
  loadTranslations: () => saved,
  saveTranslations: (t) => (saved = t),
  deviceId: 'device-1',
});

const api = (url: string) => {
  if (url.includes('/bibles?')) return { status: 200, body: { data: [{ id: 'niv-id', abbreviation: 'NIV', name: 'New International Version', language: { id: 'eng' } }] } };
  if (url.endsWith('/bibles/niv-id')) return { status: 200, body: { data: { copyright: 'NIV® Copyright © 2011 by Biblica, Inc.®', info: '<p>Full notice</p>' } } };
  if (url.includes('/passages/')) return { status: 200, body: { data: { content, copyright: 'NIV® © Biblica, Inc.®' }, meta: { fumsToken: 'tok-1' } } };
  return { status: 404, body: {} };
};

beforeEach(() => {
  now = 1_000;
  disk = null;
  calls = [];
  saved = [];
  key = 'k';
  respond = api;
});

describe('RemoteBibles', () => {
  it('finds the key’s translations with their notices', async () => {
    const r = new RemoteBibles(deps());
    const res = await r.refresh();
    expect(res.found).toEqual(['NIV']);
    expect(res.missing).toEqual(['NLT', 'MSG', 'KLB']);
    expect(saved[0]).toMatchObject({ code: 'NIV', bibleId: 'niv-id', info: 'Full notice', publisherSite: 'Biblica.com' });
  });

  describe('Korean', () => {
    const klb = { id: 'klb-id', abbreviation: 'KLB', name: 'Korean Living Bible 1985', language: { id: 'kor' } };
    const korean = (answer: { status: number; body: unknown }) => (url: string) => (url.includes('language=kor') ? answer : api(url));

    it('finds the Korean Living Bible when the key has it', async () => {
      respond = korean({ status: 200, body: { data: [klb] } });
      const r = new RemoteBibles(deps());
      expect((await r.refresh()).found).toEqual(['NIV', 'KLB']);
      expect(saved.map((t) => [t.code, t.lang])).toEqual([
        ['NIV', 'en'],
        ['KLB', 'ko'],
      ]);
    });

    it.each([400, 403, 404])('keeps the English versions when Korean is refused with %i', async (status) => {
      respond = korean({ status, body: {} });
      const r = new RemoteBibles(deps());
      expect((await r.refresh()).found).toEqual(['NIV']);
    });

    it('keeps the last known list when the Korean check fails for another reason', async () => {
      respond = korean({ status: 200, body: { data: [klb] } });
      const r = new RemoteBibles(deps());
      await r.refresh();
      respond = korean({ status: 429, body: {} });
      await expect(r.refresh()).rejects.toBeInstanceOf(ApiError);
      expect(r.has('KLB')).toBe(true);
    });
  });

  it('fetches with notes as JSON, caches encrypted, and serves the cache', async () => {
    const r = new RemoteBibles(deps());
    await r.refresh();
    const t = await r.fetchPassage('NIV', ref);
    expect(t.verses).toEqual([{ verse: 16, text: 'For God so loved the world' }]);
    expect(t.copyright).toBe('NIV® © Biblica, Inc.® Biblica.com');
    expect(t.fumsToken).toBe('tok-1');
    expect(calls.at(-1)).toContain('/bibles/niv-id/passages/JHN.3.16?content-type=json&include-notes=true&include-titles=false');
    expect(disk).toMatch(/^enc:/);
    expect(disk).not.toContain('loved');
    // A new start reads the encrypted cache.
    const r2 = new RemoteBibles(deps());
    expect(r2.cached('NIV', ref)?.verses[0]?.text).toBe('For God so loved the world');
  });

  it('does not touch the key or the saved verses until asked, so no password prompt comes before the window', async () => {
    const first = new RemoteBibles(deps());
    await first.refresh();
    await first.fetchPassage('NIV', ref);
    let touched = 0;
    const d = deps();
    const r = new RemoteBibles({ ...d, getKey: () => (touched++, d.getKey()), decrypt: (s) => (touched++, d.decrypt(s)) });
    expect(r.has('NIV')).toBe(true);
    expect(touched).toBe(0);
    r.openCache();
    expect(touched).toBe(1);
  });

  it('refreshes after 30 days', async () => {
    const r = new RemoteBibles(deps());
    await r.refresh();
    await r.fetchPassage('NIV', ref);
    now += CACHE_MAX_AGE_MS - 1;
    expect(r.cached('NIV', ref)).not.toBeNull();
    now += 1;
    expect(r.cached('NIV', ref)).toBeNull();
    expect(new RemoteBibles(deps()).cached('NIV', ref)).toBeNull();
  });

  it('clears saved verses when the key loses the translation', async () => {
    const r = new RemoteBibles(deps());
    await r.refresh();
    await r.fetchPassage('NIV', ref);
    respond = (url) => (url.includes('/bibles?') ? { status: 200, body: { data: [] } } : api(url));
    await r.refresh();
    expect(r.has('NIV')).toBe(false);
    expect(disk).toBeNull();
  });

  it('clears everything when the key is removed or refused', async () => {
    const r = new RemoteBibles(deps());
    await r.refresh();
    await r.fetchPassage('NIV', ref);
    respond = () => ({ status: 401, body: {} });
    await expect(r.refresh()).rejects.toBeInstanceOf(ApiError);
    expect(r.list()).toEqual([]);
    expect(disk).toBeNull();
  });

  it('clears a translation’s verses when API.Bible refuses its licence', async () => {
    const r = new RemoteBibles(deps());
    await r.refresh();
    await r.fetchPassage('NIV', { ...ref, verseEnd: 16 });
    respond = (url) => (url.includes('/passages/') ? { status: 403, body: {} } : api(url));
    await expect(r.fetchPassage('NIV', { ...ref, verseStart: 17, verseEnd: 17 })).rejects.toBeInstanceOf(ApiError);
    expect(r.cached('NIV', ref)).toBeNull();
  });

  it('refuses more than 25 verses', async () => {
    const r = new RemoteBibles(deps());
    await r.refresh();
    await expect(r.fetchPassage('NIV', { ...ref, verseStart: 1, verseEnd: 26 })).rejects.toThrow(/25/);
  });

  it('reports displays to FUMS with device and session ids', async () => {
    const r = new RemoteBibles(deps());
    await r.reportDisplay(['tok-1', '', 'tok-2']);
    const u = new URL(calls.at(-1)!);
    expect(u.origin + u.pathname).toBe('https://fums.api.bible/f3');
    expect(u.searchParams.getAll('t')).toEqual(['tok-1', 'tok-2']);
    expect(u.searchParams.get('dId')).toBe('device-1');
    expect(u.searchParams.get('sId')).toBe(r.sessionId);
  });

  it('adds the publisher site to a notice that lacks it', () => {
    expect(withSite('© Biblica, Inc.', 'Biblica.com')).toBe('© Biblica, Inc. Biblica.com');
    expect(withSite('© Biblica, Inc. Biblica.com', 'Biblica.com')).toBe('© Biblica, Inc. Biblica.com');
  });
});
