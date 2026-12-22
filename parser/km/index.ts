// Khmer language pack.
import type { LanguagePack } from '../shared/types';
import { formatRef } from '../shared/books';
import { parse } from './reference';

export const km: LanguagePack = {
  code: 'km',
  // Filled in once a speech service for Khmer is chosen: each has its own limits.
  keyterms: [],
  parse,
  formatReference: (ref) => formatRef(ref, 'km'),
};

export { parse, tokensFromText } from './reference';
export { isKhmer, normaliseKhmer, spokenNumber } from './text';
