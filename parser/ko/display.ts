// How a Korean transcript is shown to the operator. The speech engine often writes a spoken "이 장 삼 절" with
// native numbers ("두 장 세 절"), which nobody says for verses, so they are shown as digits: "2장 3절".
// The parser still gets the engine's own words.

import { NAMES } from './names';
import { NOT_A_CHAPTER, NOT_A_VERSE, nativeKorean } from './reference';

/** Every place a number could start. */
const SYLLABLE = /[가-힣]/g;
/**
 * A number starts a word, so "그리고 세 절" matches and "만세 절" does not. The engine may also run it together
 * with the book or the chapter before it: "갈라디아서두장세절".
 */
const startsNumber = (before: string, afterNumber: boolean): boolean =>
  before === '' || /\s$/.test(before) || afterNumber || NAMES.some((n) => !n.abbrev && before.endsWith(n.text));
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
  for (const { index } of text.matchAll(SYLLABLE)) {
    if (index < done) continue;
    const before = text.slice(0, index);
    if (!startsNumber(before, done > 0 && index === done) || NUMBER_BEFORE.test(before)) continue;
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
    if (otherWord || (unit === '편' && !/시편\s*$/.test(before))) continue;
    out += `${text.slice(done, index)}${(hundred ? 100 : 0) + n.value}${unit}`;
    done = n.end + all.length - next.length;
  }
  return out + text.slice(done);
}
