import { describe, expect, it } from 'vitest';
import { normalise, tokensFromText, editDistanceAtMostOne } from '../en/normalise';

const nums = (s: string) => normalise(tokensFromText(s)).map((t) => (t.num !== undefined ? t.num : t.text));

describe('number groups', () => {
  it.each([
    ['twenty three', [23]],
    ['one hundred and nineteen', [119]],
    ['one hundred nineteen', [119]],
    ['a hundred', [100]],
    ['one oh five', [105]],
    ['three sixteen', [3, 16]],
    ['one nineteen', [1, 19]],
    ['one twenty one', [1, 21]],
    ['sixteen and seventeen', [16, 'and', 17]],
    ['forty', [40]],
  ])('%s', (s, expected) => expect(nums(s)).toEqual(expected));
});

describe('normalisation', () => {
  it('splits digits with colon and dash', () => expect(nums('john 3:16-18')).toEqual(['john', 3, ':', 16, 'through', 18]));
  it('turns prefixes into digits only before numbered books', () => {
    expect(nums('first john four eight')).toEqual(['1', 'john', 4, 8]);
    expect(nums('first and second kings')).toEqual(['first', 'and', '2', 'kings']);
    expect(nums('genesis one one')).toEqual(['genesis', 1, 1]);
  });
  it('does not treat a third prefix as 3 except for john', () => expect(nums('third kings')).toEqual(['third', 'kings']));
  it('edit distance', () => {
    expect(editDistanceAtMostOne('genisis', 'genesis')).toBe(true);
    expect(editDistanceAtMostOne('habakuk', 'habakkuk')).toBe(true);
    expect(editDistanceAtMostOne('gensis', 'genesis')).toBe(true);
    expect(editDistanceAtMostOne('genosos', 'genesis')).toBe(false);
  });
});
