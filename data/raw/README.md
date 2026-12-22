The Bible source texts are committed here, so `npm run db:build` works straight after cloning.

| File | Translation | Source |
|---|---|---|
| `engwebp_vpl.txt` | World English Bible (default English, public domain) | `eng-web.usfx.xml` from https://github.com/seven1m/open-bibles (eBible.org's WEB), converted to verse-per-line. Footnotes and headings removed; the Romans doxology moved from 14:24–26 to the usual 16:25–27. |
| `KJV.csv` | King James Version (public domain) | https://github.com/scrollmapper/bible_databases `formats/csv/KJV.csv` |

To use eBible.org's own KJV instead, add `eng-kjv2006_vpl.txt` here; the build prefers it over `KJV.csv`.

The WEB uses "Yahweh" where most English Bibles say "the LORD".
WEB leaves out Luke 17:36, Acts 8:37, 15:34 and 24:7 as later additions, so those references show nothing in WEB.

The import fails loudly if any book has a different chapter count from `parser/shared/books.ts`.
There is no Korean text here on purpose: 개역한글 was removed after 0.2.0 because its copyright status was not confirmed. Korean verses come from API.Bible with the user's own key. Don't add a Korean text without written permission.
A fluent Korean reader should check the Korean book names in `parser/shared/books.ts`.
