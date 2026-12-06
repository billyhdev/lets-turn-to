// Negative suite: ordinary sentences containing book-like words and numbers.
// Expected output is nothing — or at most a context change, which never shows a verse.

import { describe, expect, it } from 'vitest';
import { canonicalCounts } from '../shared/books';
import { parse } from '../en/reference';
import { tokensFromText } from '../en/normalise';

const SENTENCES = [
  'mark my words three times',
  'the book of acts tells us about the early church',
  'john the baptist had two disciples',
  'james and john were the sons of zebedee',
  'luke was a doctor who travelled with paul',
  'ruth and naomi walked to bethlehem',
  'job lost ten children in one day',
  'the numbers in the census were large',
  'in the days when the judges ruled',
  'there were twelve kings in the north',
  'proverbs are short wise sayings',
  'the romans built roads across the empire',
  'hebrews were enslaved for four hundred years',
  'peter denied him three times before the rooster crowed',
  'jesus fed five thousand people with five loaves and two fish',
  'we have three songs and then the offering',
  'please turn to page forty two in your bulletins',
  'our service starts at ten thirty',
  'there are sixty six books in the bible',
  'first and second kings tell the story',
  'paul wrote thirteen letters',
  'seven days of creation',
  'one two three four five',
  'twelve disciples followed him for three years',
  'mark your calendars for the twenty first',
  'john and i will be at the door after service',
  'acts of kindness matter',
  'i mean it when i say we love you',
  'no one comes to the father',
  'sorry for the delay everyone',
  'next week we will continue',
  'the previous pastor served for twenty years',
  'genesis is the first book',
  'daniel in the lions den',
  'our youth group has fifteen members and two leaders',
  'luke warm water is not refreshing',
  'judges should be fair',
  'he was a roman citizen',
  'the number seven appears often',
  'chapter one of my life',
  'verse by verse teaching is important',
];

describe('negative sentences', () => {
  it.each(SENTENCES)('"%s" shows nothing', (s) => {
    const intents = parse(tokensFromText(s), { book: null, chapter: null, lastVerse: null }, canonicalCounts);
    const shown = intents.filter((i) => i.kind !== 'context');
    expect(shown).toEqual([]);
  });

  it('bare numbers with a live verse do nothing', () => {
    const intents = parse(tokensFromText('we sang it twenty three times'), { book: 43, chapter: 3, lastVerse: 16 }, canonicalCounts);
    expect(intents).toEqual([]);
  });
});
