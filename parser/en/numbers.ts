// English number words to numbers, one value per spoken group.
// "twenty three" -> 23, "one hundred and nineteen" -> 119, "one oh five" -> 105.
// Separate groups are never merged here: "three sixteen" stays 3 then 16.
// Deciding how groups combine into chapter and verse is the parser's job.

const UNITS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};
const ZEROS = new Set(['oh', 'o', 'zero']);
const TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export function isNumberWord(w: string): boolean {
  return w in UNITS || w in TEENS || w in TENS || w === 'hundred' || /^\d+$/.test(w);
}

/** Value of a 1..99 phrase starting at i: "twenty three", "sixteen", "four". */
function belowHundred(words: string[], i: number): { value: number; len: number } | null {
  const w = words[i];
  if (w === undefined) return null;
  if (w in TENS) {
    const next = words[i + 1];
    if (next !== undefined && next in UNITS) return { value: TENS[w]! + UNITS[next]!, len: 2 };
    return { value: TENS[w]!, len: 1 };
  }
  if (w in TEENS) return { value: TEENS[w]!, len: 1 };
  if (w in UNITS) return { value: UNITS[w]!, len: 1 };
  return null;
}

/**
 * Reads one spoken number group starting at words[i].
 * Returns its value and how many words it used, or null if words[i] does not start a number.
 * A run of digits (from a speech engine with numerals on) is one group and reports its digits.
 */
export function readNumberGroup(words: string[], i: number): { value: number; len: number; digits?: string } | null {
  const w = words[i];
  if (w === undefined) return null;
  if (/^\d+$/.test(w)) return { value: Number(w), len: 1, digits: w };

  const next = words[i + 1];
  // "one hundred [and] nineteen", "a hundred"
  if ((w in UNITS || w === 'a') && next === 'hundred') {
    const base = (w === 'a' ? 1 : UNITS[w]!) * 100;
    let j = i + 2;
    if (words[j] === 'and' && belowHundred(words, j + 1)) j += 1;
    const rest = belowHundred(words, j);
    if (rest) return { value: base + rest.value, len: j - i + rest.len };
    return { value: base, len: 2 };
  }
  // "one oh five" -> 105
  if (w in UNITS && next !== undefined && ZEROS.has(next)) {
    const third = words[i + 2];
    if (third !== undefined && third in UNITS) return { value: UNITS[w]! * 100 + UNITS[third]!, len: 3 };
  }
  return belowHundred(words, i);
}
