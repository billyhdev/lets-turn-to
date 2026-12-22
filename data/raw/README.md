The Bible source texts are committed here, so `npm run db:build` works straight after cloning.

| File | Translation | Source |
|---|---|---|
| `engwebp_vpl.txt` | World English Bible (default English, public domain) | `eng-web.usfx.xml` from https://github.com/seven1m/open-bibles (eBible.org's WEB), converted to verse-per-line. Footnotes and headings removed; the Romans doxology moved from 14:24–26 to the usual 16:25–27. |
| `KJV.csv` | King James Version (public domain) | https://github.com/scrollmapper/bible_databases `formats/csv/KJV.csv` |
| `KorRV.csv` | 개역한글 (Korean Revised Version, 1961), © 대한성서공회 (Korean Bible Society). Not public domain everywhere: see the main README. | https://github.com/scrollmapper/bible_databases `formats/csv/KorRV.csv`, unchanged |
| `KorRV-corrections.tsv` | Verses that `KorRV.csv` has wrong, applied when the database is built | See below |

To use eBible.org's own KJV instead, add `eng-kjv2006_vpl.txt` here; the build prefers it over `KJV.csv`.

The WEB uses "Yahweh" where most English Bibles say "the LORD".
WEB leaves out Luke 17:36, Acts 8:37, 15:34 and 24:7 as later additions, so those references show nothing in WEB.

The import fails loudly if any book has a different chapter count from `parser/shared/books.ts`.

## Corrections to 개역한글

`KorRV.csv` is not a clean copy of the 1961 edition. It says 침례 wherever the Society's edition says 세례 (88 verses changed for that alone), and it has misspelled words and dropped phrases. `KorRV-corrections.tsv` replaces those verses with what the Society prints. How they were found and checked, in December 2026:

- `KorRV.csv` was compared, letter by letter, with a second digital copy (the npm package `@scoynim/bible` 0.1.1).
- Where words differed or were missing, the verse was read on the [Society's own site](https://www.bskorea.or.kr/bible/korbibReadpage.php?version=HAN&book=gen&chap=1), which settled it. 세례 was checked there in Matthew 3, Mark 16, Acts 1 and 13, Romans 6 and Ephesians 4, not in all 88 verses.
- Plain misspellings (어호와 for 여호와) follow the second copy, and were not each looked up.
- Seven verses that both copies had wrong were found by looking for rare syllables, and checked on the Society's site. There may be more.

Spacing and some older spellings (할찌니라, printed here as 할지니라) differ from the Society's site and are left as they are.

Where the edition joins verses, `KorRV.csv` holds the text in one verse and leaves the other blank or with a note such as "(앞절과 동일)". Notes are never shown as Bible text; those verses count as missing in Korean.
A fluent Korean reader should check the Korean book names in `parser/shared/books.ts`.
