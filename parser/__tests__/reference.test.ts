import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { matches, run } from './harness';

const rows = readFileSync(join(__dirname, 'fixtures.tsv'), 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => {
    const [context = '', spoken = '', expected = '', note = ''] = l.split('\t');
    return { context, spoken, expected, note };
  });

describe('fixtures.tsv', () => {
  it('has rows', () => expect(rows.length).toBeGreaterThan(0));
  it.each(rows)('[$context] "$spoken" -> $expected', ({ context, spoken, expected }) => {
    const { text } = run(context, spoken);
    expect(matches(text, expected), `got "${text}"`).toBe(true);
  });
});
