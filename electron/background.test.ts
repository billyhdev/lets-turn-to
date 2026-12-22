import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_BACKGROUND_BYTES, importBackground, isBackgroundName, pruneBackgrounds, readBackground } from './background';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);

let root: string;
let dir: string;
const file = (name: string, bytes: Buffer) => {
  writeFileSync(join(root, name), bytes);
  return join(root, name);
};
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'stv-bg-'));
  dir = join(root, 'backgrounds');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('background picture', () => {
  it('keeps its own copy, so the original can be deleted', () => {
    const src = file('church.png', PNG);
    const name = importBackground(src, dir);
    rmSync(src);
    expect(isBackgroundName(name)).toBe(true);
    expect(readBackground(dir, name)).toEqual({ bytes: PNG, mime: 'image/png' });
  });

  it('goes by the contents, not the extension', () => {
    expect(importBackground(file('really-a-jpeg.png', JPG), dir)).toMatch(/\.jpg$/);
  });

  it('refuses files that are not pictures, and very large ones', () => {
    expect(() => importBackground(file('notes.jpg', Buffer.from('just some text here')), dir)).toThrow(/not a picture/);
    expect(() => importBackground(file('huge.png', Buffer.concat([PNG, Buffer.alloc(MAX_BACKGROUND_BYTES)])), dir)).toThrow(/larger than 40 MB/);
    expect(existsSync(dir)).toBe(false);
  });

  it('never reads outside its folder', () => {
    file('settings.json', Buffer.from('{}'));
    importBackground(file('a.png', PNG), dir);
    expect(readBackground(dir, '../settings.json')).toBeNull();
    expect(isBackgroundName('../../x.png')).toBe(false);
    expect(isBackgroundName(null)).toBe(false);
  });

  it('removes earlier pictures but nothing else', () => {
    importBackground(file('a.png', PNG), dir);
    const b = importBackground(file('b.png', PNG), dir);
    writeFileSync(join(dir, 'other.txt'), 'x');
    pruneBackgrounds(dir, b);
    expect(readdirSync(dir).sort()).toEqual([b, 'other.txt'].sort());
    pruneBackgrounds(dir, null);
    expect(readdirSync(dir)).toEqual(['other.txt']);
    expect(() => pruneBackgrounds(join(root, 'missing'), null)).not.toThrow();
  });
});
