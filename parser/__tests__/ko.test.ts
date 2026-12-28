import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOOKS, canonicalCounts, formatRef } from '../shared/books';
import { ko, parse, sinoKorean, tokensFromText } from '../ko';
import { NAMES } from '../ko/names';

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

const romans8 = { book: 45, chapter: 8, lastVerse: 28 };
/** Everything heard, as "John 3:16" with "?" when it waits for the operator, and "John 3" for a chapter alone. */
const heard = (text: string, c: Parameters<typeof parse>[1] = ctx) =>
  parse(tokensFromText(text), c, canonicalCounts).map((i) => {
    if (i.kind === 'reference') return formatRef(i.ref) + (i.confidence === 'low' ? '?' : '');
    if (i.kind === 'verseInContext') return formatRef(i) + (i.confidence === 'low' ? '?' : '');
    if (i.kind === 'context') return i.book === null ? 'unknown book' : `${BOOKS[i.book - 1]!.name}${i.chapter === null ? '' : ` ${i.chapter}`}${i.confidence === 'low' ? '?' : ''}`;
    return i.kind === 'navigate' ? i.action : i.kind;
  });

describe('how pastors say a Korean reference', () => {
  it.each([
    // 서 after a prophet's name
    ['이사야서 40장 31절', ['Isaiah 40:31']],
    ['다니엘서 육 장 십 절', ['Daniel 6:10']],
    // words between the book, the chapter and the verse
    ['요한복음 말씀 3장 16절', ['John 3:16']],
    ['오늘 본문은 로마서 말씀입니다 8장 28절', ['Romans 8:28']],
    ['시편 제 23편 1절', ['Psalms 23:1']],
    ['로마서 8장 말씀 28절', ['Romans 8:28']],
    ['로마서 8장에 보시면 28절에', ['Romans 8:28']],
    // numbers written in pieces, or half as words
    ['시편 20 3편 1절', ['Psalms 23:1']],
    ['시편 백 이십 1편 1절', ['Psalms 121:1']],
    // same-sounding vowels
    ['대살로니가전서 5장 16절', ['1 Thessalonians 5:16']],
    ['애배소서 2장 8절', ['Ephesians 2:8']],
    // verses one after another
    ['로마서 8장 3 4절', ['Romans 8:3-4']],
    ['로마서 8장 3, 4절', ['Romans 8:3-4']],
    ['로마서 8장 삼사 절', ['Romans 8:3-4']],
    ['로마서 8장 16절과 17절 18절', ['Romans 8:16-18']],
    ['로마서 8장 28절 말씀부터 30절 말씀까지', ['Romans 8:28-30']],
  ])('%s', (text, want) => {
    expect(heard(text)).toEqual(want);
  });

  it.each([
    ['십육절', ['Romans 8:16']],
    ['삼장 십육절', ['Romans 3:16']],
    ['그래서 3장 23절을 보면', ['Romans 3:23']],
    ['계속해서 16절과 17절', ['Romans 8:16-17']],
  ])('%s, while in Romans 8', (text, want) => {
    expect(heard(text, romans8)).toEqual(want);
  });

  it('keeps up with the chapter within one breath', () => {
    expect(heard('로마서 8장을 다 같이 펴 보시고 거기 28절', { book: 43, chapter: 3, lastVerse: 16 })).toEqual(['Romans 8', 'Romans 8:28']);
  });

  it('hears a command said in a short sentence', () => {
    expect(refs('다음 절 읽겠습니다')).toContain('next');
    expect(refs('이전 절을 같이 보겠습니다')).toContain('previous');
    expect(refs('다음 절에서 바울은 다르게 말합니다')).toEqual([]);
  });
});

describe('Korean speech that must not show the wrong verse', () => {
  it.each([
    // an everyday word that ends like a book name
    ['다시 돌아가서 3장 5절을 보면', ['Romans 3:5']],
    ['그 의미가 3장 2절에 나옵니다', ['Romans 3:2']],
    // a misheard book must not turn into the book spoken before
    ['하바꾹 3장 2절', ['Habakkuk 3:2?']],
    ['고린도 저서 13장 4절', ['1 Corinthians 13:4?']],
    ['사무엘 3장 10절', ['unknown book']],
    ['베드로 1장 3절', ['unknown book']],
    ['요한 3장 16절', ['John 3:16?']],
    ['에스겔서를 펴신 분은 거기 3장 5절', ['Ezekiel', 'Ezekiel 3:5']],
    ['에스겔서에 나오는 것처럼 3장 5절', ['Ezekiel 3:5?']],
    ['23편 1절', ['Psalms 23:1?']],
    // hymns
    ['찬송가 8장 1절', []],
    ['찬송 8장을 부르겠습니다 1절', []],
    // not a verse number
    ['이 절에서 바울은', []],
    ['이 구절은 중요합니다', []],
    ['유대인의 3대 절기 가운데 7절기', []],
    ['제사장은 성전에서', []],
    ['사장님이 오셨습니다', []],
    ['이편과 저편에', []],
    ['사진 3장을 보시면', []],
    ['18절까지', []],
    // a new chapter: the next verse is not in the old one
    ['9장을 보면 거기 3절', ['Romans 9?', 'Romans 9:3?']],
  ])('%s, while in Romans 8', (text, want) => {
    expect(heard(text, romans8)).toEqual(want);
  });

  it('does not read a number after a range word, or another chapter, as the last verse', () => {
    expect(heard('로마서 8장 1절에서 3가지를 배웁니다')).toEqual(['Romans 8:1']);
    expect(heard('요한복음 3장 1절부터 4장 2절까지')).toEqual(['John 3:1']);
  });

  it('finds no reference in the Bible text itself', () => {
    const csv = readFileSync(join(import.meta.dirname, '..', '..', 'data', 'raw', 'KorRV.csv'), 'utf8');
    const fired = csv.split('\n').filter((line) => heard(line.replace(/^[^가-힣]*/, ''), romans8).length > 0);
    expect(fired).toEqual([]);
  });
});

describe('turning to another Korean book', () => {
  it.each([
    ['이제 로마서로 가겠습니다', ['Romans']],
    ['로마서를 펴 주시기 바랍니다', ['Romans']],
    ['로마서를 다 같이 찾아 보겠습니다', ['Romans']],
    ['이번에는 로마서', ['Romans']],
    ['오늘 본문은 로마서 말씀입니다', ['Romans']],
    ['이사야 말씀을 보겠습니다', ['Isaiah']],
    ['다니엘로 넘어가겠습니다', ['Daniel']],
    ['유다서를 보겠습니다 5절', ['Jude 1', 'Jude 1:5']],
    ['로마서를 펴 주시고 거기 8장을 보면 28절', ['Romans', 'Romans 8', 'Romans 8:28']],
    // the verse is no longer in John 3, and the new chapter isn't known yet
    ['로마서를 보겠습니다 17절', ['Romans']],
    // only mentioned
    ['로마서에서 바울이 말한 것처럼 17절', ['John 3:17']],
    ['로마서를 보내신 바울', []],
    ['로마서를 읽은 루터', []],
    ['요나를 보면 순종하지 않았습니다', []],
    ['다니엘은 기도했습니다', []],
  ])('%s, while in John 3', (text, want) => {
    expect(heard(text, { book: 43, chapter: 3, lastVerse: 16 })).toEqual(want);
  });
});

describe('a full reference in another Korean book', () => {
  const genesis = { book: 1, chapter: 1, lastVerse: 1 };

  it.each([
    '갈라디아서 2장 3절',
    '갈라디아서 이장 삼절',
    // without the last syllable, or misheard by a sound or two
    '갈라디아 2장 3절',
    '갈라디아 이 장 삼 절',
    '갈라디아스 2장 3절',
    '갈라티아서 2장 3절',
    '칼라디아서 2장 3절',
    '가라디아서 2장 3절',
    // the English name
    'Galatians 2장 3절',
    // words between the book and the chapter
    '갈라디아서 음 2장 3절',
    '갈라디아서 그 2장 3절',
    '갈라디아서 책 2장 3절',
    '갈라디아서 말씀 중에서 2장 3절',
    '갈라디아서 사도 바울이 쓴 편지 2장 3절',
    // the 절 swallowed before a pause
    '갈라디아서 2장 3',
  ])('%s', (text) => {
    expect(heard(text, genesis).at(-1)).toBe('Galatians 2:3');
  });

  it.each([
    ['마태 5장 3절', ['Matthew 5:3']],
    ['로마 8장 28절', ['Romans 8:28']],
    ['1 Corinthians 13장 4절', ['1 Corinthians 13:4']],
    // too short, or too near another book, to be sure
    ['로마소 8장 28절', ['Romans 8:28?']],
    ['고린도 저서 13장 4절', ['1 Corinthians 13:4?']],
    ['고린도서 13장 4절', ['unknown book']],
    // also a person, so the operator decides unless only filler words come between
    ['이사야 그리고 2장 3절', ['Isaiah 2:3']],
    ['다니엘도 2장 3절', ['Daniel 2:3?']],
    ['로마서에서 바울이 말한 것처럼 2장 3절', ['Romans 2:3?']],
    // a book, but not one we can tell
    ['걸레이션스 2장 3절', ['unknown book']],
    ['욕기 2장 3절', ['unknown book']],
    // the chapter was misheard: verse 3 is not in Genesis 1
    ['갈라디아서 2정 3절', ['Galatians']],
  ])('%s, while in Genesis 1', (text, want) => {
    expect(heard(text, genesis)).toEqual(want);
  });

  it.each(['그래서', '제가', '아까', '여기', '예수님은', '계속해서', '하나님 안에서', '다시 돌아가서', '말씀을 따라가서', '사도 바울은'])(
    'still reads "%s 2장 3절" in the same book',
    (words) => {
      expect(heard(`${words} 2장 3절`, genesis)).toEqual(['Genesis 2:3']);
    },
  );
});

describe('native Korean numbers, which the engine sometimes writes for 이 장 삼 절', () => {
  const genesis = { book: 1, chapter: 1, lastVerse: 1 };

  it.each([
    ['갈라디아서 두 장 세 절', ['Galatians 2:3']],
    ['갈라디아서 두장 세절', ['Galatians 2:3']],
    ['갈라디아서 두 장 3절', ['Galatians 2:3']],
    ['갈라디아서 2장 세 절', ['Galatians 2:3']],
    ['갈라디아서 둘 장 셋 절', ['Galatians 2:3']],
    ['로마서 여덟 장 스물여덟 절', ['Romans 8:28']],
    ['로마서 열두 장 한 절부터 두 절까지', ['Romans 12:1-2']],
    ['시편 스물세 편 한 절', ['Psalms 23:1']],
    ['시편 백 열아홉 편 백 다섯 절', ['Psalms 119:105']],
    ['요한복음 세 장 열여섯 절에서 열여덟 절까지', ['John 3:16-18']],
    // in the book and chapter being read
    ['두 장 세 절', ['Genesis 2:3']],
    ['세 절', ['Genesis 1:3']],
    ['스물여덟 절을 보면', ['Genesis 1:28']],
    // maybe a number of verses, so the operator decides
    ['로마서 8장에서 세 절을 읽겠습니다', ['Romans 8:3?']],
    ['로마서 8장 한 절', ['Romans 8:1?']],
    ['세 절을 읽겠습니다', ['Genesis 1:3?']],
    // three verses from 28, not "to verse 3"
    ['로마서 8장 28절부터 세 절', ['Romans 8:28']],
    // a chapter that can't be read: not verse 3 of the last book
    ['갈라디아서 둔 장 3절', ['Galatians']],
  ])('%s, while in Genesis 1', (text, want) => {
    expect(heard(text, genesis)).toEqual(want);
  });

  it.each([
    '오늘은 두 장을 읽고', '한 절 더 읽겠습니다', '두 절만 읽겠습니다', '한 절 한 절 살펴보겠습니다', '두 절을 읽겠습니다', '종이 두 장을 나눠 주세요',
    '두 장로님이 오셨습니다', '한 장면을 떠올려 보십시오', '한편 바울은', '네 절기를 지켰습니다', '세 절반으로 나누어', '한 장 한 장 넘기면서',
  ])('counts, or is another word: %s', (text) => {
    expect(heard(text, genesis)).toEqual([]);
  });
});

describe('Korean stutters and repeats', () => {
  const genesis = { book: 1, chapter: 1, lastVerse: 1 };

  it.each([
    '갈라 갈라디아서 2장 3절', '갈라디아서 갈라디아서 2장 3절', '갈라디아서 2장 2장 3절', '갈라디아서 이 장 이 장 삼 절', '갈라디아서 2 2장 3 3절',
    '갈라디아서 이 이장 삼 삼절', '갈라디아서 삼 삼장 삼절 아니 2장 3절', '갈라디아서 두 두 장 세 세 절', '갈라디아서 2 어 2장 음 3절', '갈라디아서 2 2 2장 3절',
  ])('%s', (text) => {
    expect(heard(text, genesis).at(-1)).toBe('Galatians 2:3');
  });

  it.each([
    ['로마서 8장 28 28절', ['Romans 8:28']],
    ['로마서 8장 20 28절', ['Romans 8:28']],
    ['로마서 팔 팔장 이십 이십팔 절', ['Romans 8:28']],
    ['요한복음 세 장 열 열여섯 절', ['John 3:16']],
    ['로마서 8장 28절부터 28절부터 30절까지', ['Romans 8:28-30']],
    ['로마서 8장 28절부터 부터 30절까지', ['Romans 8:28-30']],
    ['3 3절', ['Genesis 1:3']],
    // two verses, not a stutter
    ['로마서 8장 3 4절', ['Romans 8:3-4']],
    ['로마서 8장 20 21절', ['Romans 8:20-21']],
    // one number written in two pieces
    ['로마서 8장 20 8절', ['Romans 8:28']],
  ])('%s, while in Genesis 1', (text, want) => {
    expect(heard(text, genesis)).toEqual(want);
  });
});

describe('Korean book names', () => {
  const DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const spell = (n: number): string => {
    const [h, t, o] = [Math.floor(n / 100), Math.floor((n % 100) / 10), n % 10];
    return (h ? (h > 1 ? DIGITS[h] : '') + '백' : '') + (t ? (t > 1 ? DIGITS[t] : '') + '십' : '') + DIGITS[o];
  };

  it('reads the last verse of every chapter, in digits and in words, whatever was read before', () => {
    for (const b of BOOKS) {
      for (let c = 1; c <= b.chapters; c++) {
        const v = canonicalCounts.verses(b.id, c);
        const unit = b.id === 19 ? '편' : '장';
        const want = [`${b.name} ${c}:${v}`];
        expect(heard(`${b.ko} ${c}${unit} ${v}절`, romans8)).toEqual(want);
        expect(heard(`${b.ko} ${spell(c)} ${unit} ${spell(v)} 절`, romans8)).toEqual(want);
        expect(heard(`${b.ko} ${spell(c)}${unit} ${spell(v)}절`, romans8)).toEqual(want);
      }
    }
  });

  it('never gives two books the same sound', () => {
    const books = new Map<string, number>();
    for (const n of NAMES) {
      if (n.folded === null) continue;
      expect(books.get(n.folded) ?? n.book).toBe(n.book);
      books.set(n.folded, n.book);
    }
  });

  it('boosts names in the speech engine without favouring one of a pair', () => {
    expect(ko.keyterms.length).toBeLessThanOrEqual(50);
    expect(ko.keyterms.filter((k) => /(전서|후서|[상하])$/.test(k))).toEqual([]);
    for (const k of ko.keyterms) expect(BOOKS.some((b) => b.ko.startsWith(k))).toBe(true);
  });
});
