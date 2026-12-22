import { describe, expect, it } from 'vitest';
import { canonicalCounts } from '../shared/books';
import { parse, sinoKorean, tokensFromText } from '../ko';

const ctx = { book: null, chapter: null, lastVerse: null };
const refs = (text: string, c: Parameters<typeof parse>[1] = ctx) =>
  parse(tokensFromText(text), c, canonicalCounts).map((i) =>
    i.kind === 'reference'
      ? `${i.ref.book}:${i.ref.chapter}:${i.ref.verseStart}-${i.ref.verseEnd}`
      : i.kind === 'verseInContext'
        ? `v${i.verseStart}-${i.verseEnd}`
        : i.kind === 'navigate'
          ? i.action
          : i.kind,
  );

describe('Korean numbers', () => {
  it('reads Sino-Korean numerals', () => {
    expect(sinoKorean('삼')).toBe(3);
    expect(sinoKorean('십육')).toBe(16);
    expect(sinoKorean('백오십')).toBe(150);
    expect(sinoKorean('삼사')).toBeNull();
  });
});

describe('Korean references', () => {
  it.each([
    ['요한복음 3장 16절', '43:3:16-16'],
    ['요한 복음 삼 장 십육 절', '43:3:16-16'],
    ['시편 23편 1절', '19:23:1-1'],
    ['로마서 8장 28절부터 30절까지', '45:8:28-30'],
    ['요 3:16', '43:3:16-16'],
    ['고린도전서 13장 4절', '46:13:4-4'],
  ])('%s', (text, want) => {
    expect(refs(text)).toContain(want);
  });

  it('reads a verse in the chapter last spoken', () => {
    expect(refs('17절', { book: 43, chapter: 3, lastVerse: 16 })).toContain('v17-17');
  });

  it('hears next and previous verse', () => {
    expect(refs('다음 절')).toContain('next');
    expect(refs('이전 절')).toContain('previous');
  });

  it('ignores ordinary sentences', () => {
    for (const s of ['이 구절은 우리에게 사랑을 말합니다', '사장님이 오셨습니다', '하나님은 사랑이십니다']) {
      expect(refs(s).filter((r) => r !== 'context')).toEqual([]);
    }
  });
});

describe('Korean voice commands', () => {
  it('accepts a polite ending and custom words', () => {
    expect(refs('다음 절이요')).toContain('next');
    const commands = { nextVerse: ['넘어가요'], previousVerse: ['뒤로'], correction: [] };
    expect(refs('넘어 가요', { ...ctx, commands })).toContain('next');
    expect(refs('다음 절', { ...ctx, commands })).not.toContain('next');
  });
});
