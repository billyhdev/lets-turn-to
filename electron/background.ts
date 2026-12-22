// The operator's own background picture. The chosen file is copied into the app's data folder,
// so it keeps working after the original is moved, renamed or on an unplugged drive.

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Windows load the picture from `stv-background://image/<name>`; served by main.ts. */
export const BACKGROUND_SCHEME = 'stv-background';
export const BACKGROUND_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
export const MAX_BACKGROUND_BYTES = 40 * 1024 * 1024;

type ImageType = 'jpg' | 'png' | 'webp' | 'gif';
const MIME: Record<ImageType, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const NAME = /^[0-9a-f-]{36}\.(jpg|png|webp|gif)$/;

/** Only names this module made are accepted, so a setting can never point outside the folder. */
export function isBackgroundName(name: unknown): name is string {
  return typeof name === 'string' && NAME.test(name);
}

/** The real type from the first bytes; a file's extension can be wrong. */
export function imageType(b: Buffer): ImageType | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'gif';
  return null;
}

/** Copies a picture into `dir` under a new name and returns that name. Throws a message meant for the operator. */
export function importBackground(source: string, dir: string): string {
  if (statSync(source).size > MAX_BACKGROUND_BYTES) throw new Error('That picture is larger than 40 MB. Choose a smaller one.');
  const bytes = readFileSync(source);
  const type = imageType(bytes);
  if (!type) throw new Error('That file is not a picture the app can show. Choose a JPG, PNG, WebP or GIF.');
  mkdirSync(dir, { recursive: true });
  const name = `${randomUUID()}.${type}`;
  writeFileSync(join(dir, name), bytes);
  return name;
}

export function readBackground(dir: string, name: string): { bytes: Buffer; mime: string } | null {
  if (!isBackgroundName(name)) return null;
  try {
    return { bytes: readFileSync(join(dir, name)), mime: MIME[name.split('.')[1] as ImageType] };
  } catch {
    return null;
  }
}

/** Deletes earlier pictures; only files this module made are touched. */
export function pruneBackgrounds(dir: string, keep: string | null): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return; // no picture was ever chosen
  }
  for (const n of names) if (n !== keep && isBackgroundName(n)) rmSync(join(dir, n), { force: true });
}
