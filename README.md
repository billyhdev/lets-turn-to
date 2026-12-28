# Let's Turn To

The pastor says a Bible reference aloud and the verse appears on the projector, in English, Korean or both, drawn over the Canva or PowerPoint slides the team already presents. A Mac menu-bar app for one church. No accounts, no backend.

Website and downloads: https://letsturnto.com

Built from the original build plan (6 December 2026).

## Status

| Milestone | State | Notes |
|---|---|---|
| M0 Scaffold | **Built, spike not yet run** | Electron + TypeScript (strict) + React/Vite + Vitest + ESLint. Control window, transparent click-through overlay, state broadcast over IPC. The overlay spike must be run on the church Mac (checklist below). |
| M1 Bible and manual lookup | **Done** | Import script, `bible.sqlite`, store, bilingual card with auto-fit and paging, Blank and Clear. WEB, KJV and 개역한글 source texts are committed in `data/raw/`. |
| M2 Parser | **Done** | All accepted forms, navigation, corrections. 362 fixture rows (every book), generated round-trip suite (all 66 books, every form), negative suite. |
| M3 Live speech | **Built, untested against Deepgram** | Audio worklet, device picker, level meter, Deepgram client with keep-alive and reconnect, transcript panel, capture-to-JSON script. Needs a key and a microphone. |
| M4 Controller | **Built and unit-tested** | Settle, consume, repeat guard, range extension, Auto/Ask, pending card, history, read-along, hide timer, spoken dismissal, schedule, silence gate and auto-stop. |
| M5 Tuning and rehearsal | Not started | Needs labelled sermons. `npm run replay` is ready. |
| M2K Korean speech | **Built, not yet scored on real sermons** | `parser/ko`: names, misheard names, numbers, ranges, hymns. Book names are boosted in Deepgram. Needs labelled Korean sermons (`recordings/README.md`). |

Tests: `npm test` runs ~1,770 tests (parser fixtures, generated and negative suites, data import, store, controller with a fake clock, Deepgram message mapping).

## Install on another computer

Download the installer for that computer. You don't need Node, the source code, or any build steps, and the Bible database is included.

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 or later) | `letsturnto-<version>-mac-arm64.dmg` |
| Mac with Intel | `letsturnto-<version>-mac-x64.dmg` |
| Windows 10/11 | `letsturnto-<version>-win-x64.exe` |

**Mac**
1. Open the .dmg and drag **Let's Turn To** into **Applications**.
2. Open it from Applications. The app isn't from an identified developer yet, so macOS blocks the first launch. Go to **System Settings → Privacy & Security**, scroll down, click **Open Anyway** next to Let's Turn To, and confirm. You only do this once.
3. When asked, allow the microphone.
4. After an update, macOS may ask for your login password to open the keychain entry `speech-to-verse Safe Storage`, which unlocks the saved keys. Choose **Always Allow**. The entry belongs to the exact build that made it, and without an Apple Developer ID every build counts as a different app. A first install doesn't ask.

**Windows**: run the .exe. SmartScreen may warn that the publisher is unknown. Click **More info → Run anyway**.

**First run**: a short tutorial opens by itself, once, also after an update from a version without it. It explains the control window, then walks through the settings so you can set them up as you go. Skip it at any time, and run it again with the **Tutorial** button at the bottom of the window. Until a Deepgram key is saved, Settings also opens by itself. Paste the Deepgram key, pick the microphone and the projector, and press **Show a test verse**. If you use NIV, NLT, MSG or Korean (KLB), add the API.Bible key under **Bible versions**. Keys and settings stay on that computer only and are never part of the installer.

**Building the installers** (on a Mac, from this repo): `npm run dist:mac` makes both Mac .dmg files and `npm run dist:win` makes the Windows .exe. They go in `release/`. The app shows a new version in a small window at the bottom right, and under **Settings → Updates**. On Windows it downloads when the operator presses **Install update**, or by itself if they turn on automatic updates (off by default), and installs with **Quit and restart**. On a Mac the button opens the download page. **On the GitHub release, upload `latest.yml` and the `.exe.blockmap` file along with the `.exe`.** Installed Windows apps read `latest.yml` to update themselves; without it they only show that a new version is out. The Mac apps are ad-hoc signed but not notarized, because that needs a paid Apple Developer ID. The Windows installer is unsigned. Installing, updating by hand and self-updating were tested on GitHub's Windows machines, which never show the administrator prompt.

## On the church Mac (from source)

Requirements: macOS on Apple silicon, Node 22 or later.

```sh
npm install
# Build the Bible database from the texts in data/raw/
npm run rebuild:node && npm run db:build
npm test
npm start            # rebuilds better-sqlite3 for Electron, builds, launches
```

`better-sqlite3` is a native module built for one runtime at a time: `npm run rebuild:node` before `npm test` or `npm run db:build`, `npm run rebuild:electron` before launching (`npm start` does this for you).

First run: follow the tutorial, or skip it and open Settings from the control window → paste the Deepgram key → pick the input and watch the meter → pick the projector display → press **Test: show John 3:16** → close Settings → **Start listening**. macOS will ask for microphone permission once. No other permission is needed.

During a service: nothing to touch. To show a whole chapter, say "all of" (or "the whole of", "the entire chapter of") before it: "all of Psalm 98", "the whole of Romans 8", "all of Jude". It goes up at once and pages with the clicker like any long passage. NIV, NLT, MSG and KLB can show at most 25 verses at a time, so for a longer chapter they are left off the screen (or nothing is shown if one of them is the first translation). While a verse is on the projector, the presentation clicker controls it: forward (Page Down) turns to the next page of a long passage and hides the verse after the last page, back (Page Up) goes back a page. Once hidden, the clicker moves the slides as usual. A spoken hide phrase also hides it. Verses never hide on their own unless Settings → *When the verse disappears* → *Also hide the verse on its own* is turned on (then the read-along and backup timer hide it). Settings → *Background picture* puts a picture from your computer behind the verse (the app keeps its own copy; a slider darkens it so the text stays readable). The always-on hide shortcut is ⌘⇧H. Both can be changed in Settings → *Hide the verse with a clicker or key* (clicker keys, clicker arrow keys, or the shortcut only). In the control window, Enter shows the waiting verse, Esc dismisses it, B blanks, C clears, arrows step verses, ⌘K focuses manual lookup, P jumps to the Book box of the picker under the lookup (book dropdown that completes as you type, then Chapter, Verse and an optional "to" verse; "Wrong verse? Pick it…" on a waiting card fills it in).

Closing the control window hides it; the app keeps running in the menu bar (the tray on Windows). While listening, it first asks whether to keep listening. A red banner says when the app can't hear the sermon and what to do: Deepgram refused the key, the account is out of credit, Deepgram can't be reached, or the microphone stopped. Pressing Start listening without a Deepgram key also shows one, with a button that opens Settings at the key box. If a key is refused when listening starts, listening stops, because retrying can't help. Opening the app a second time shows the window that is already running.

### Overlay spike (do this first)

The overlay settings are in `electron/main.ts` (`createOverlay`): frameless, transparent, no shadow, not focusable, `setIgnoreMouseEvents(true)`, `setAlwaysOnTop(true, 'screen-saver')`, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, `app.dock.hide()`, `showInactive()`. Settings → *Overlay window type* switches to an NSPanel (`type: 'panel'`) as a second attempt.

Use **Test: show John 3:16** with each of these and tick them off:

- [ ] Visible over a PowerPoint slideshow on the external display, with and without Presenter View
- [ ] Visible over Canva presenting full-screen in Chrome, in Safari, and in the Canva desktop app
- [ ] Keynote (bonus)
- [ ] Clicker and keyboard still advance slides when no verse shows; while a verse shows, the clicker turns its pages and hides it after the last
- [ ] Covers the whole display including the menu-bar area
- [ ] Survives slide transitions, video in a slide, and switching between apps
- [ ] Works with the projector extended and mirrored
- [ ] Works with "Displays have separate Spaces" on and off

If any of the first four fail with both window types, stop: the fallback in the plan is a small native Swift helper that owns the overlay window.

## Layout

```
electron/            main process: all logic
  main.ts            windows, overlay, menu bar, displays, emergency shortcut
  ipc.ts             commands, audio frames, listening session, schedule, silence gate
  audioWatch.ts      notices when microphone audio stops arriving
  updates.ts         asks GitHub for a newer release, once a day or when the operator asks
  autoUpdate.ts      when a newer release is announced, downloaded and installed; never while listening
  windowsInstaller.ts  downloads the Windows installer and runs it, through electron-updater
  controller.ts      state machine: settle, consume, guards, modes, navigation, corrections, hiding
  readalong.ts       follows the pastor reading; decides when to page and hide
  state.ts           AppState (single source of truth) and UI commands
  settings.ts        settings.json; Deepgram key via safeStorage
  speech/            SpeechEngine interface, Deepgram client, replay engine
  bible/store.ts     read-only access to bible.sqlite
parser/              pure: no Electron, Node or DOM (enforced by ESLint)
  shared/            types, 66 books with Korean names, canonical verse counts
  en/                numbers, normalise, aliases + mishearings.json, reference parser
  __tests__/         fixtures.tsv and the table, generated and negative suites
ui/operator/         control window and audio worklet; the tutorial's words are in tutorialSteps.ts, the update window and Updates tab in Updates.tsx
ui/output/           projector overlay: scrim, bilingual card, auto-fit, paging
data/                import script and schema; bible.sqlite is generated, not committed
scripts/             capture-transcript.ts, replay-report.ts
```

## Tuning loop

1. Convert a past sermon: `ffmpeg -i sermon.mp3 -ac 1 -ar 16000 -sample_fmt s16 recordings/s1.wav`
2. `DEEPGRAM_API_KEY=... npm run capture -- recordings/s1.wav` saves `s1.events.json` (costs about $0.29 an hour).
3. Write `recordings/s1.labels.tsv`: `seconds<TAB>reference` for every verse the pastor announces.
4. `npm run replay -- --misses` replays for free and lists every miss, wrong result and false alarm.
5. Fix each one by adding a fixture row first, then an alias in `parser/en/mishearings.json` or a parser change.

## Decisions made while building

- **개역한글 is built in, with its credit.** It was built in up to 0.2.0, left out of 0.3.0 while its copyright was unclear, and then restored. The Korean Bible Society [lists its economic rights in Korea as ended](https://www.bskorea.or.kr/bbs/content.php?co_id=subpage2_3_4_1) on 31 December 2011, but the text must be credited and not altered, so the Society's credit line goes under every verse. US copyright probably still applies; the maintainer decided to include it knowing that. The first copy of the text had 185 verses that differ from the Society's edition, corrected in `data/raw/KorRV-corrections.tsv`. A second Korean version, the Korean Living Bible (KLB, 현대인의 성경), comes from API.Bible with a key that its publisher, Biblica, has approved. When KLB can't be fetched, 개역한글 takes its place; the app doesn't put a second English text there.
- **WEB comes from the open-bibles copy of eBible.org's text**, converted to verse-per-line (eBible.org itself was unreachable from the build environment). See `data/raw/README.md`.
- **Mishearings are low confidence.** Entries in `mishearings.json` go to the operator unless marked `"confidence": "high"`. This makes the plan's alias list ("habakuk") agree with its fixture ("habakuk two four" → low).
- **Ambiguous book words** (job, mark, john, …) accept "chapter", "verse" or a colon straight after them, as well as a number, so "john chapter three verse sixteen" works while "mark my words" does not.
- **A range that goes past the chapter** ("john three sixteen through forty") produces nothing rather than a truncated range. An "and" that does not join consecutive verses just ends the reference.
- **Corrections need a recently shown or pending verse;** otherwise the replacement is treated as a new reference.
- **Korean: an unknown book is never the last book.** A misheard name before "3장 16절" used to be ignored, so the verse was looked up in the book read before, and shown. Now a long name one or two sounds off and close to no other book ("갈라티아서") counts as heard, a shorter or less clear one goes to the operator, and one that fits two books ("고린도 13장"), or only looks like a book, shows nothing.
- **Korean: naming a book turns to it.** "로마서를 펴 주시기 바랍니다" switches the context to Romans with no chapter, so "17절" shows nothing until a chapter is named. A book only mentioned ("로마서에서 바울이 말한 것처럼") does not switch it. "Turn to Galatians" does the same in English.
- **Korean: native numbers are read too.** Verses are said with Sino-Korean numbers (이 장 삼 절), but the speech engine sometimes writes native ones (두 장 세 절). Where they could be a count ("8장에서 세 절", three verses), they wait for Show or are ignored. The transcript in the control window shows them as digits (2장 3절).
- **Stutters are read as one try.** A repeated number ("2 2장", "verse three three") counts once, a finished number replaces its unfinished start ("20 28절" is verse 28), and pause sounds are skipped. "3 4절" is still verses 3 and 4. English repeats without "chapter" and "verse" ("Romans eight eight twenty eight") wait for Show.
- **A book named just before a chapter owns that chapter.** "갈라디아서 사도 바울이 쓴 편지 2장 3절" and "Galatians, um, chapter two verse three" are Galatians, never the book before. If the name is also a person or an everyday word (Isaiah, Romans), it waits for Show.
- **Korean keyterms leave out 전서/후서 and 상/하**, because boosting one of a pair could turn the other into it.
- Read-along and the hide timer are a first version, to be tuned on recorded sermons.

### Changes from the independent review

An independent review (a separate model that had not written the code) found ways a wrong verse could reach the screen. All are fixed, and each has a regression test in `electron/controller.test.ts` or a fixture row:

- "Verse N" now resolves against the chapter most recently *spoken*, not whatever card is on screen. Previously, live John 3:16 + "turn to psalm twenty three… verse four" showed John 3:4.
- A verse said in the context of an unconfirmed (low-confidence) reference stays low and waits for Show.
- The 12-second window trims whole paused segments, so "first john" is never cut down to "john".
- Interim text fires only after 600 ms **and** a later event that still contains it. A final that ends on "twenty" or "hundred" with no pause waits for the rest of the number. An empty interim retracts the candidate.
- A lone "next" must be its own whole segment; "the verse before" only counts at the end of a segment; "colon" works as a spoken word; "through verse 18" is a range; "to" with an impossible end just ends the reference.
- An ambiguous book word with a bare number ("I told Mark three times") no longer sets context; "Mark chapter three" still does.
- A spoken range extension over 10 verses goes to pending and leaves the single verse up.
- Deepgram timestamps are offset per connection, so detection keeps working after a reconnect.
- A card is never built if the primary translation lacks any verse of the reference.
- A manual Stop, or a silence auto-stop, inside a schedule slot is not undone by the schedule; the schedule does not start without a key.
- Navigation updates the repeat guard.
- Every entry point falls back to a translation that exists in the database.

## Open items

- Run the overlay spike on the church Mac.
- Get a Deepgram key, then capture and label at least three sermons.
- Test KLB with an API.Bible key that is licensed for it.
- Answers to the plan's open questions for the church (translation preached from, sound-desk feed, internet, default mode).
- Installers are built (see Install on another computer) but not notarized or code-signed with a developer certificate.

## Contributing

Read `AGENTS.md` first, whether you write the code yourself or use a coding agent. Every pull request runs lint, the tests and the build.

## License

The code is under the [MIT License](LICENSE). It does not cover these, which keep their own terms:

- **Bible texts in `data/raw/`.** The World English Bible is public domain ("World English Bible" is a trademark of eBible.org). The King James Version is public domain in most countries, but the Crown holds rights in the United Kingdom. 개역한글 is © Korean Bible Society (대한성서공회) 1961: the Society lists its economic rights in Korea as ended on 31 December 2011, and requires credit and no alteration. It is probably still under copyright in the United States.
- **NIV, NLT, The Message, the Korean Living Bible and any other API.Bible version.** They are not in this repository. The app fetches them with the user's own API.Bible key, under that license.
- **Fonts.** Instrument Sans (`website/fonts/`) and the Noto fonts are under the SIL Open Font License.
