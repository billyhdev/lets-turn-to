// Builds data/bible.sqlite from text files placed by hand in data/raw/.
// Run with: npm run db:build   (see data/raw/README.md for where to get each file)

import Database from 'better-sqlite3';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { type Source, correctCsv, createSchema, importTranslation, readCsv, readVpl } from './bible-db';

const RAW = join(import.meta.dirname, 'raw');
const OUT = join(import.meta.dirname, 'bible.sqlite');

/** Every translation the app knows how to import, in import order. The first sets the chapter table. */
const SOURCES: Source[] = [
  {
    code: 'WEB',
    name: 'World English Bible',
    lang: 'en',
    licence: 'Public domain. "World English Bible" is a trademark of eBible.org; the name is shown unaltered and the text is not edited.',
    source: 'https://ebible.org/find/details.php?id=engwebp (verse-per-line package)',
    file: 'engwebp_vpl.txt',
    format: 'vpl',
  },
  {
    code: 'KJV',
    name: 'King James Version',
    lang: 'en',
    licence: 'Public domain in most countries. In the United Kingdom, rights are vested in the Crown.',
    source: 'https://ebible.org/find/details.php?id=eng-kjv2006 (verse-per-line package)',
    file: 'eng-kjv2006_vpl.txt',
    format: 'vpl',
    stripBrackets: true,
  },
  {
    // Fallback KJV source when the eBible file is not present.
    code: 'KJV',
    name: 'King James Version',
    lang: 'en',
    licence: 'Public domain in most countries. In the United Kingdom, rights are vested in the Crown.',
    source: 'https://github.com/scrollmapper/bible_databases formats/csv/KJV.csv',
    file: 'KJV.csv',
    format: 'csv',
    stripBrackets: true,
  },
  {
    code: 'KRV',
    name: '개역한글',
    lang: 'ko',
    licence:
      'Korean Revised Version, 1961. The Korean Bible Society lists its economic rights in Korea as ended on 31 December 2011, and asks that the text is credited and not altered. It may still be under copyright in other countries, including the United States.',
    // The Korean Bible Society's own credit line, word for word. It goes under every verse.
    notice: '성경전서 개역한글판 © 대한성서공회 1961',
    source: 'https://github.com/scrollmapper/bible_databases formats/csv/KorRV.csv',
    file: 'KorRV.csv',
    format: 'csv',
    corrections: 'KorRV-corrections.tsv',
  },
];

function main(): void {
  if (existsSync(OUT)) rmSync(OUT);
  const db = new Database(OUT);
  db.pragma('journal_mode = DELETE');
  createSchema(db);
  const done = new Set<string>();
  for (const src of SOURCES) {
    if (done.has(src.code)) continue;
    const path = join(RAW, src.file);
    if (!existsSync(path)) {
      console.warn(`skip ${src.code}: ${src.file} not found in data/raw/`);
      continue;
    }
    const raw = readFileSync(path, 'utf8');
    const text = src.corrections ? correctCsv(raw, readFileSync(join(RAW, src.corrections), 'utf8')) : raw;
    const rows = src.format === 'vpl' ? readVpl(text) : readCsv(text);
    const report = importTranslation(db, src, rows);
    done.add(src.code);
    console.log(`${src.code}: ${report.verses} verses from ${src.file}`);
    for (const d of report.countDisagreements) console.log(`  verse count differs: ${d}`);
  }
  if (![...done].some((c) => SOURCES.find((s) => s.code === c)?.lang === 'en')) {
    db.close();
    rmSync(OUT);
    throw new Error('No English translation imported. See data/raw/README.md.');
  }
  const chapters = (db.prepare('SELECT COUNT(*) n FROM chapter').get() as { n: number }).n;
  if (chapters !== 1189) throw new Error(`Expected 1,189 chapters, found ${chapters}`);
  db.exec('VACUUM');
  db.close();
  console.log(`wrote ${OUT} (66 books, ${chapters} chapters)`);
}

main();
