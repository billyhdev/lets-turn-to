// Translations that used to be built in and no longer are. Settings saved by an older version may
// still list them, so they are taken off the on-screen list once, and the operator is told why.

/** 개역한글 was built in up to version 0.2.0. */
const RETIRED = new Set(['KRV']);

export const RETIRED_NOTICE =
  'The built-in Korean Bible (개역한글) has been removed, so it is no longer on screen. To show Korean, open Settings > Bible versions and add an API.Bible key that includes the Korean Living Bible (KLB).';

/** The on-screen list without retired translations, or null if it had none. May be empty. */
export function withoutRetired(codes: string[]): string[] | null {
  const kept = codes.filter((c) => !RETIRED.has(c));
  return kept.length === codes.length ? null : kept;
}
