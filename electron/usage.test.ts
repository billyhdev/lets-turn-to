import { describe, expect, it } from 'vitest';
import { UsageMeter, audioCost, monthKey } from './usage';

const jan = new Date(2026, 0, 15).getTime();
const feb = new Date(2026, 1, 3).getTime();

function meter(store: { v: string | null }, now: () => number) {
  return new UsageMeter({ read: () => store.v, write: (s) => (store.v = s), now });
}

describe('UsageMeter', () => {
  it('counts audio and API calls per month and in total', () => {
    const store = { v: null as string | null };
    let t = jan;
    const m = meter(store, () => t);
    m.addAudio(3600);
    m.addApiCall();
    m.addApiCall(2);
    t = feb;
    m.addAudio(1800);
    const s = m.snapshot();
    expect(s.month).toBe('2026-02');
    expect(s.audioSecMonth).toBe(1800);
    expect(s.audioSecTotal).toBe(5400);
    expect(s.apiCallsMonth).toBe(0);
    expect(s.apiCallsTotal).toBe(3);
  });

  it('saves only when something changed, and reloads', () => {
    const store = { v: null as string | null };
    const m = meter(store, () => jan);
    m.save();
    expect(store.v).toBeNull();
    m.addAudio(60);
    m.save();
    expect(meter(store, () => jan).snapshot().audioSecMonth).toBe(60);
  });

  it('starts again if the file is unreadable', () => {
    const m = meter({ v: '{not json' }, () => jan);
    expect(m.snapshot().audioSecTotal).toBe(0);
  });

  it('estimates cost', () => {
    expect(audioCost(7200, 0.35)).toBeCloseTo(0.7);
    expect(monthKey(jan)).toBe('2026-01');
  });
});
