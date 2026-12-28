// Asks GitHub whether a newer release is out. autoUpdate.ts decides what to do about it.
// Electron-free: the network is passed in.

export const LATEST_RELEASE_URL = 'https://api.github.com/repos/billyhdev/lets-turn-to/releases/latest';
export const RELEASES_PAGE = 'https://letsturnto.com/releases';
export const UPDATE_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

/** "v0.3.0" -> [0, 3, 0]; null for anything else, including pre-releases such as "0.3.0-beta". */
function parse(version: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parse(candidate);
  const b = parse(current);
  if (!a || !b) return false;
  for (const i of [0, 1, 2] as const) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** What a check found. failed: offline, blocked, or an answer we can't read. */
export type UpdateCheck = { version: string } | 'upToDate' | 'failed';

export async function findUpdate(current: string, fetchFn: typeof fetch): Promise<UpdateCheck> {
  try {
    const res = await fetchFn(LATEST_RELEASE_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'letsturnto' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return 'failed';
    const { tag_name: tag } = (await res.json()) as { tag_name?: unknown };
    if (typeof tag !== 'string' || !parse(tag)) return 'failed';
    return isNewer(tag, current) ? { version: tag.trim().replace(/^v/, '') } : 'upToDate';
  } catch {
    return 'failed';
  }
}
