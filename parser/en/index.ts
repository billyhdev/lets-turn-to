// English language pack.
import type { LanguagePack } from '../shared/types';
import { formatRef } from '../shared/books';
import { parse } from './reference';

/** Hard book names boosted in the speech engine (Deepgram keyterm). */
export const EN_KEYTERMS = [
  'Habakkuk', 'Zephaniah', 'Haggai', 'Philemon', 'Colossians', 'Ecclesiastes', 'Thessalonians', 'Deuteronomy', 'Nahum', 'Obadiah',
];

export const en: LanguagePack = {
  code: 'en',
  keyterms: EN_KEYTERMS,
  parse,
  formatReference: (ref) => formatRef(ref, 'en'),
};

export { parse } from './reference';
export { normalise, tokensFromText } from './normalise';
