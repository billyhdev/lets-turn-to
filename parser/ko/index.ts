// Korean language pack.
import type { LanguagePack } from '../shared/types';
import { formatRef } from '../shared/books';
import { parse } from './reference';

export const ko: LanguagePack = {
  code: 'ko',
  // Deepgram keyterm prompting is not used for Korean: the full book names are common words to the model.
  keyterms: [],
  parse,
  formatReference: (ref) => formatRef(ref, 'ko'),
};

export { parse, sinoKorean, tokensFromText } from './reference';
