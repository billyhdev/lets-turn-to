import { describe, expect, it } from 'vitest';
import { DEFAULT_HIDE_TIMING, hideAfterMs } from './readalong';

describe('hideAfterMs', () => {
  it('keeps the original defaults: 5 s + 0.5 s per word, 12–90 s', () => {
    expect(hideAfterMs(3)).toBe(12_000);
    expect(hideAfterMs(25)).toBe(17_500);
    expect(hideAfterMs(500)).toBe(90_000);
  });
  it('follows custom timings', () => {
    const t = { ...DEFAULT_HIDE_TIMING, baseMs: 2_000, perWordMs: 1_000, minMs: 5_000, maxMs: 20_000 };
    expect(hideAfterMs(1, t)).toBe(5_000);
    expect(hideAfterMs(10, t)).toBe(12_000);
    expect(hideAfterMs(100, t)).toBe(20_000);
  });
  it('uses the minimum when the maximum is set below it', () => {
    expect(hideAfterMs(100, { ...DEFAULT_HIDE_TIMING, minMs: 30_000, maxMs: 10_000 })).toBe(30_000);
  });
});
