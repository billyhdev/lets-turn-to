// How a Korean transcript is shown to the operator. The speech engine often writes a spoken "이 장 삼 절" with
// native numbers ("두 장 세 절"), which nobody says for verses, so they are shown as digits: "2장 3절".
// The parser still gets the engine's own words.

import { NOT_A_CHAPTER, NOT_A_VERSE, nativeKorean } from './reference';

/** A word that starts a sentence or follows a space, so "그리고 세 절" matches and "만세 절" does not. */
const WORD = /(?<![^\s])[가-힣]/g;
const UNIT = /\s*([장편절])([가-힣]?)/y;
/** "백 다섯 절": a hundred before the native number belongs to it. */
const HUNDRED = /백\s*/y;
/** Part of a number said another way ("이십 세 절"), or 이 as "these": left as it was written. */
const NUMBER_BEFORE = /[\d일이삼사오육륙칠팔구십백]\s+$/;

/** A native number at i, also when its tens and units are written apart ("스물 여덟"). */
function readNative(text: string, i: number): { value: number; end: number } | null {
  const n = nativeKorean(text, i);
  if (!n || n.value % 10 !== 0 || text[n.end] !== ' ') return n;
  const unit = nativeKorean(text, n.end + 1);
  return unit && unit.value < 10 ? { value: n.value + unit.value, end: unit.end } : n;
}

export function showVerseNumbers(text: string): string {
  let out = '';
  let done = 0;
  for (const { index } of text.matchAll(WORD)) {
    if (index < done || NUMBER_BEFORE.test(text.slice(0, index))) continue;
    HUNDRED.lastIndex = index;
    const hundred = HUNDRED.test(text);
    const n = readNative(text, hundred ? HUNDRED.lastIndex : index);
    if (!n) continue;
    UNIT.lastIndex = n.end;
    const m = UNIT.exec(text);
    if (!m) continue;
    const [all, unit, next] = m as unknown as [string, string, string];
    const otherWord = next !== '' && ((unit === '장' && NOT_A_CHAPTER.includes(next)) || (unit === '절' && NOT_A_VERSE.includes(next)));
    // "한편" is "meanwhile": 편 is a chapter only in Psalms.
    if (otherWord || (unit === '편' && !/시편\s*$/.test(text.slice(0, index)))) continue;
    out += `${text.slice(done, index)}${(hundred ? 100 : 0) + n.value}${unit}`;
    done = n.end + all.length - next.length;
  }
  return out + text.slice(done);
}
