import { describe, expect, it } from 'vitest';
import { BOOKS, canonicalCounts, formatRef } from '../shared/books';
import { parse, spokenNumber, tokensFromText } from '../km';
import { normaliseKhmer } from '../km/text';

type Ctx = Parameters<typeof parse>[1];
const none: Ctx = { book: null, chapter: null, lastVerse: null };
const john3: Ctx = { book: 43, chapter: 3, lastVerse: 16 };

const show = (tokens: ReturnType<typeof tokensFromText>, c: Ctx) =>
  parse(tokens, c, canonicalCounts).map((i) => {
    const low = 'confidence' in i && i.confidence === 'low' ? ' low' : '';
    if (i.kind === 'reference') return `${i.ref.book}:${i.ref.chapter}:${i.ref.verseStart}-${i.ref.verseEnd}${low}`;
    if (i.kind === 'verseInContext') return `v${i.chapter}:${i.verseStart}-${i.verseEnd}${low}`;
    if (i.kind === 'context') return `c${i.book}:${i.chapter}${low}`;
    return i.kind;
  });
const refs = (text: string, c: Ctx = none) => show(tokensFromText(text), c);
const stillTalking = (text: string, c: Ctx = none) => show(tokensFromText(text).map((t) => ({ ...t, segmentClosed: false })), c);

describe('Khmer numbers', () => {
  it.each([
    ['មួយ', 1], ['ប្រាំ', 5], ['ប្រាំមួយ', 6], ['ប្រាំពីរ', 7], ['ប្រាំបួន', 9], ['ដប់', 10], ['ដប់ប្រាំមួយ', 16], ['ប្រាំដណ្ដប់', 15],
    ['ប្រាំដណ្តប់', 15], ['ម្ភៃ', 20], ['ម្ភៃប្រាំបី', 28], ['កៅសិបប្រាំបួន', 99], ['មួយរយ', 100], ['មួយរយដប់ប្រាំបួន', 119], ['មួយរយចិតសិបប្រាំមួយ', 176],
  ])('%s is %i', (text, want) => {
    const s = normaliseKhmer(text);
    expect(spokenNumber(s, 0)).toEqual({ value: want, end: s.length });
  });
});

describe('Khmer references', () => {
  it.each([
    ['យ៉ូហាន ជំពូក ៣ ខ ១៦', '43:3:16-16'],
    ['យ៉ូហាន ជំពូកទី៣ ខទី១៦', '43:3:16-16'],
    ['យ៉ូហាន ជំពូក 3 ខ 16', '43:3:16-16'],
    ['យ៉ូហាន ជំពូក បី ខ ដប់ប្រាំមួយ', '43:3:16-16'],
    ['យ៉ូហាន ជំពូក ទី បី ខ ទី ដប់ ប្រាំ មួយ', '43:3:16-16'],
    ['យ៉ូហានជំពូក៣ខ១៦', '43:3:16-16'],
    ['សូមបើកព្រះគម្ពីរ យ៉ូហាន ជំពូក ៣ ខ ១៦ ជាមួយខ្ញុំ', '43:3:16-16'],
    ['ព្រះគម្ពីរយ៉ូហានជំពូក៣ខ១៦', '43:3:16-16'], // គម្ពីរ (Bible) ends like ពីរ (two)
    ['យ៉ូហាន ៣:១៦', '43:3:16-16'],
    ['យ៉ូហាន ៣:១៦-១៨', '43:3:16-18'],
    ['យ៉ូហាន ៣ ខ ១៦', '43:3:16-16'],
    ['រ៉ូម ជំពូក ៨ ខ ២៨ ដល់ ៣០', '45:8:28-30'],
    ['រ៉ូម ជំពូក ៨ ខ ២៨ រហូតដល់ ខទី ៣០', '45:8:28-30'],
    ['ទំនុកតម្កើង ជំពូក ២៣ ខ ១', '19:23:1-1'],
    ['ទំនុកតម្កើង ទី ២៣ ខ ១', '19:23:1-1'],
    ['ទំនុកដំកើង ១១៩:១៧៦', '19:119:176-176'],
    ['១ កូរិនថូស ជំពូក ១៣ ខ ៤', '46:13:4-4'],
    ['កូរិនថូស ទី ១ ជំពូក ១៣ ខ ៤', '46:13:4-4'],
    ['កូរិនថូស ទីពីរ ជំពូក ៥ ខ ១៧', '47:5:17-17'],
    ['កូរិនថូស ទី១ ១៣:៤', '46:13:4-4'],
    ['យ៉ូហាន ទី១ ជំពូក ៤ ខ ៨', '62:4:8-8'],
    ['១ យ៉ូហាន ៤:៨', '62:4:8-8'],
    ['យ៉ូហាន ១:១', '43:1:1-1'],
    ['យូដាស ខ ៥', '65:1:5-5'],
    ['វិវរណៈ ៣:២០', '66:3:20-20'],
    ['សាស្តា ៣:១', '21:3:1-1'],
    ['សាស្ដា ៣:១', '21:3:1-1'],
  ])('%s', (text, want) => {
    expect(refs(text)).toEqual([want]);
  });

  it('reads back the reference it writes, for every book', () => {
    for (const b of BOOKS) {
      const ref = { book: b.id, chapter: 1, verseStart: 1, verseEnd: 2 };
      expect(refs(formatRef(ref, 'km')), b.name).toEqual([`${b.id}:1:1-2`]);
    }
  });

  it('writes references with Khmer digits', () => {
    expect(formatRef({ book: 46, chapter: 13, verseStart: 4, verseEnd: 7 }, 'km')).toBe('១ កូរិនថូស ១៣:៤-៧');
  });

  it('uses the chapter last spoken', () => {
    expect(refs('យ៉ូហាន ជំពូក ៣')).toEqual(['c43:3']);
    expect(refs('ខ ១៧', john3)).toEqual(['v3:17-17']);
    expect(refs('ខទី ១៧ ដល់ ១៨', john3)).toEqual(['v3:17-18']);
    expect(refs('ជំពូក ៤ ខ ២៤', john3)).toEqual(['v4:24-24']);
    expect(refs('ខ ១៧', { ...john3, low: true })).toEqual(['v3:17-17 low']);
  });
});

describe('when Khmer is not certain', () => {
  it('holds back a number that may still grow until the speaker pauses or goes on', () => {
    expect(stillTalking('យ៉ូហាន ជំពូក ៦ ខ ម្ភៃ')).toEqual([]);
    expect(refs('យ៉ូហាន ជំពូក ៦ ខ ម្ភៃ')).toEqual(['43:6:20-20']);
    expect(stillTalking('យ៉ូហាន ជំពូក ៦ ខ ម្ភៃ ប្រាំ នៅ')).toEqual(['43:6:25-25']);
    expect(stillTalking('ខ ១៦ ដល់', john3)).toEqual([]);
  });

  it('asks the operator when John 3 and the third letter of John sound the same', () => {
    expect(refs('យ៉ូហាន ទី៣ ខ ៤')).toEqual(['43:3:4-4 low']);
  });

  it('asks the operator when a spoken number runs into other letters', () => {
    expect(refs('យ៉ូហាន ជំពូក ៣ ខ បីនាក់')).toEqual(['43:3:3-3 low']);
  });

  it('shows nothing for a chapter, verse or range that does not exist', () => {
    for (const s of ['យ៉ូហាន ៣:៣៧', 'យ៉ូហាន ២២:១', 'យ៉ូហាន ៣:១៦-៤០', 'យ៉ូហាន ៣:១៨-១៦', 'កូរិនថូស ១៣:៤']) expect(refs(s), s).toEqual([]);
  });

  it('ignores ordinary sentences', () => {
    const sentences = [
      'យ៉ូហាន មានសិស្ស ពីរ នាក់', // John had two disciples
      'លេខ ១៧', // number 17
      'ខ្ញុំ មាន កូន បី នាក់', // I have three children
      'ខែ ១២ ឆ្នាំ ២០២៦', // December 2026
      'ពួកគេ រស់ នៅ រ៉ូម ពីរ ឆ្នាំ', // they lived in Rome for two years
      'ព្រះជាម្ចាស់ ស្រឡាញ់ មនុស្ស', // God loves people
    ];
    for (const s of sentences) {
      expect(refs(s), s).toEqual([]);
      expect(refs(s, john3), s).toEqual([]);
    }
  });
});
