import { describe, expect, it } from 'vitest';
import { DEFAULT_HIDE_TIMING, ReadAlong, hideAfterMs } from './readalong';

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

describe('ReadAlong in Korean', () => {
  const v = [{ verse: 16, text: '하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니 이는 저를 믿는 자마다 멸망치 않고 영생을 얻게 하려 하심이니라' }];

  it('follows the reading despite different spacing and misheard particles', () => {
    const ra = new ReadAlong(v);
    expect(ra.length).toBe(16);
    expect(ra.hear('하나님 이 세상 을 이처럼 사랑 하사')).toBe(true);
    expect(ra.finished()).toBe(false);
    ra.hear('독생자 를 주셨으니 이는 저를 믿는 자마다');
    ra.hear('멸망치 않고 영생을 얻게 하려 하심이니다'); // last particle misheard
    expect(ra.finished()).toBe(true);
  });

  it('does not jump ahead on single common syllables', () => {
    const ra = new ReadAlong(v);
    ra.hear('이 의 가 니');
    expect(ra.position).toBe(0);
  });

  it('is not finished by the opening words alone', () => {
    const ra = new ReadAlong(v);
    ra.hear('하나님이 세상을 이처럼 사랑하사');
    expect(ra.finished()).toBe(false);
  });
});
