// Korean language pack.
import type { LanguagePack } from '../shared/types';
import { formatRef } from '../shared/books';
import { showVerseNumbers } from './display';
import { parse } from './reference';

/**
 * Book names boosted in the speech engine (Deepgram keyterm), which advises 20 to 50 and allows 500 tokens.
 * Paired books are listed without 전서/후서 or 상/하: boosting one of a pair could turn the other into it.
 */
export const KO_KEYTERMS = [
  '창세기', '출애굽기', '레위기', '민수기', '신명기', '여호수아', '사사기', '룻기', '사무엘', '열왕기', '역대', '느헤미야', '욥기', '시편', '잠언',
  '전도서', '이사야', '에스겔', '호세아', '오바댜', '하박국', '스바냐', '학개', '스가랴', '말라기', '사도행전', '로마서', '고린도', '갈라디아서',
  '에베소서', '빌립보서', '골로새서', '데살로니가', '디모데', '디도서', '빌레몬서', '히브리서', '야고보서', '베드로', '요한계시록',
];

export const ko: LanguagePack = {
  code: 'ko',
  keyterms: KO_KEYTERMS,
  parse,
  formatReference: (ref) => formatRef(ref, 'ko'),
  showTranscript: showVerseNumbers,
};

export { parse, sinoKorean, tokensFromText } from './reference';
