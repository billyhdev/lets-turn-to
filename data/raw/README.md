Put source text files here, then run `npm run db:build`. Files here are not committed.

| File | Translation | Where to get it |
|---|---|---|
| `engwebp_vpl.txt` | World English Bible (default English) | eBible.org, ID engwebp, "verse-per-line" package (https://ebible.org/find/details.php?id=engwebp). Unzip and rename if needed. |
| `eng-kjv2006_vpl.txt` | King James Version | eBible.org, ID eng-kjv2006, verse-per-line package. |
| `KJV.csv` | King James Version (fallback if the eBible file is absent) | https://github.com/scrollmapper/bible_databases `formats/csv/KJV.csv` |
| `KorRV.csv` | 개역한글 (Korean Revised Version, 1961) | https://github.com/scrollmapper/bible_databases `formats/csv/KorRV.csv` |

The import fails loudly if any book has a different chapter count from `parser/shared/books.ts`.
A fluent Korean reader should check a sample of imported verses and the Korean book names before first use.
