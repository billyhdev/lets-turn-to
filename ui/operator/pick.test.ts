import { describe, expect, it } from 'vitest';
import { filterBooks, parseVerses } from './pick';

const names = (q: string) => filterBooks(q).map((b) => b.name);

describe('book search', () => {
  it('lists every book when empty', () => {
    expect(filterBooks('')).toHaveLength(66);
  });
  it('puts books that start with the text first', () => {
    expect(names('rom')[0]).toBe('Romans');
    expect(names('jo')[0]).toBe('Joshua');
    expect(names('jo')).toContain('John');
    expect(names('ph').slice(0, 2)).toEqual(['Philippians', 'Philemon']);
  });
  it('understands numbered books written several ways', () => {
    expect(names('1 cor')[0]).toBe('1 Corinthians');
    expect(names('1cor')[0]).toBe('1 Corinthians');
    expect(names('first cor')[0]).toBe('1 Corinthians');
    expect(names('2nd kings')[0]).toBe('2 Kings');
    expect(names('3 john')).toEqual(['3 John']);
  });
  it('matches Korean names', () => {
    expect(names('요한')[0]).toBe('John');
    expect(names('요한계시록')).toEqual(['Revelation']);
    expect(names('시편')).toEqual(['Psalms']);
  });
  it('matches Khmer names, with Khmer or ordinary digits', () => {
    expect(names('យ៉ូហាន')[0]).toBe('John');
    expect(names('១ កូរិនថូស')).toEqual(['1 Corinthians']);
    expect(names('1 កូរិនថូស')).toEqual(['1 Corinthians']);
    expect(names('ទំនុក')).toEqual(['Psalms']);
  });
  it('matches short names and text inside a name', () => {
    expect(names('ps')[0]).toBe('Psalms');
    expect(names('solomon')).toEqual(['Song of Solomon']);
  });
  it('finds nothing for nonsense', () => {
    expect(filterBooks('xyz')).toEqual([]);
  });
});

describe('typed verses', () => {
  it('reads one verse or a range', () => {
    expect(parseVerses('16', 36)).toEqual({ start: 16, end: 16 });
    expect(parseVerses('16-18', 36)).toEqual({ start: 16, end: 18 });
    expect(parseVerses(' 16 – 18 ', 36)).toEqual({ start: 16, end: 18 });
    expect(parseVerses('16 18', 36)).toEqual({ start: 16, end: 18 });
  });
  it('refuses verses outside the chapter or backwards ranges', () => {
    expect(parseVerses('0', 36)).toBeNull();
    expect(parseVerses('37', 36)).toBeNull();
    expect(parseVerses('18-16', 36)).toBeNull();
    expect(parseVerses('abc', 36)).toBeNull();
    expect(parseVerses('', 36)).toBeNull();
  });
});
