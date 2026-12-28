import { describe, expect, it, vi } from 'vitest';
import { LATEST_RELEASE_URL, findUpdate, isNewer } from './updates';

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('updates', () => {
  it('compares versions by number, not as text', () => {
    expect(isNewer('v0.3.0', '0.2.0')).toBe(true);
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('0.2.0', '0.2.0')).toBe(false);
    expect(isNewer('0.1.9', '0.2.0')).toBe(false);
  });

  it('ignores pre-releases and tags it cannot read', () => {
    for (const tag of ['0.3.0-beta', 'latest', '', 'v3']) expect(isNewer(tag, '0.2.0')).toBe(false);
  });

  it('returns the newer version and sends nothing about the user', async () => {
    const f = reply({ tag_name: 'v0.3.0' });
    expect(await findUpdate('0.2.0', f)).toEqual({ version: '0.3.0' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(LATEST_RELEASE_URL);
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ accept: 'application/vnd.github+json', 'user-agent': 'letsturnto' });
  });

  it('tells being up to date from a check that failed', async () => {
    expect(await findUpdate('0.3.0', reply({ tag_name: 'v0.3.0' }))).toBe('upToDate');
    expect(await findUpdate('0.2.0', reply({ message: 'rate limited' }, 403))).toBe('failed');
    expect(await findUpdate('0.2.0', reply({ tag_name: 7 }))).toBe('failed');
    expect(await findUpdate('0.2.0', vi.fn(async () => Promise.reject(new Error('offline'))))).toBe('failed');
  });
});
