// Khmer text helpers: one spelling for the characters that look alike, and spoken numbers.

const KHMER = /[\u1780-\u17ff]/;
export const isKhmer = (s: string): boolean => KHMER.test(s);

/** Zero-width spaces and joiners, which mark word breaks in some texts and are missing in others. */
const INVISIBLE = /[\u200b-\u200d\u2060\ufeff]/g;

/** Khmer digits become 0-9, invisible characters go, and ្ដ becomes ្ត (they look the same, and both are typed). */
export const normaliseKhmer = (s: string): string =>
  s
    .replace(INVISIBLE, '')
    .replace(/[\u17e0-\u17e9]/g, (d) => String(d.charCodeAt(0) - 0x17e0))
    .replace(/\u17d2\u178a/g, '\u17d2\u178f');

type Word = [string, number];
const words = (list: Word[]): Word[] =>
  list.map(([w, n]): Word => [normaliseKhmer(w), n]).sort((a, b) => b[0].length - a[0].length); // longest first: ប្រាំមួយ (6) before ប្រាំ (5)

const ONES = words([
  ['មួយ', 1], ['ពីរ', 2], ['បី', 3], ['បួន', 4], ['ប្រាំ', 5], ['ប្រាំមួយ', 6], ['ប្រាំពីរ', 7], ['ប្រាំពិល', 7], ['ប្រាំបី', 8], ['ប្រាំបួន', 9],
]);
const TENS = words([
  ['ដប់', 10], ['ម្ភៃ', 20], ['សាមសិប', 30], ['សែសិប', 40], ['ហាសិប', 50], ['ហុកសិប', 60], ['ចិតសិប', 70], ['ប៉ែតសិប', 80], ['កៅសិប', 90],
]);
const HUNDRED = 'រយ';
/** Everyday 11-19 put the one first: ប្រាំដណ្ដប់ is 15. */
const TEEN = normaliseKhmer('ដណ្ដប់');

const wordAt = (s: string, i: number, list: Word[]) => list.find(([w]) => s.startsWith(w, i));

/** Reads a spelled-out number (1-999) at i in normalised text. Null when there is none. */
export function spokenNumber(s: string, i: number): { value: number; end: number } | null {
  let value = 0;
  let end = i;
  let one = wordAt(s, end, ONES);
  if (one && s.startsWith(HUNDRED, end + one[0].length)) {
    value = one[1] * 100;
    end += one[0].length + HUNDRED.length;
    one = wordAt(s, end, ONES);
  }
  if (one && s.startsWith(TEEN, end + one[0].length)) {
    return { value: value + 10 + one[1], end: end + one[0].length + TEEN.length };
  }
  const ten = wordAt(s, end, TENS);
  if (ten) {
    value += ten[1];
    end += ten[0].length;
    one = wordAt(s, end, ONES);
  }
  if (one) {
    value += one[1];
    end += one[0].length;
  }
  return end > i ? { value, end } : null;
}
