// Pure helpers for the verse picker: book search and typed verse numbers.

import { normaliseKhmer } from '../../parser/km';
import { BOOKS, type BookInfo } from '../../parser/shared/books';

const squash = (s: string) =>
  normaliseKhmer(s)
    .toLowerCase()
    .replace(/^(first|1st|i)\s+/, '1')
    .replace(/^(second|2nd|ii)\s+/, '2')
    .replace(/^(third|3rd|iii)\s+/, '3')
    .replace(/[^a-z0-9가-힣\u1780-\u17d3]/g, '');

/** Books whose English name, short name, Korean name or Khmer name starts with what was typed, then any that contain it. */
export function filterBooks(query: string): BookInfo[] {
  const q = squash(query);
  if (!q) return [...BOOKS];
  const keys = (b: BookInfo) => [squash(b.name), squash(b.short), squash(b.ko), squash(b.km)];
  const starts = BOOKS.filter((b) => keys(b).some((k) => k.startsWith(q)));
  const contains = BOOKS.filter((b) => !starts.includes(b) && keys(b).some((k) => k.includes(q)));
  return [...starts, ...contains];
}

/** "16" or "16-18" (also "16 18", "16–18") within 1..max. */
export function parseVerses(text: string, max: number): { start: number; end: number } | null {
  const m = text.trim().match(/^(\d+)(?:\s*[-–~:\s]\s*(\d+))?$/);
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : start;
  if (start < 1 || end < start || end > max) return null;
  return { start, end };
}
