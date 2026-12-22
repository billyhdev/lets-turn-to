# Guide for coding agents

Let's Turn To is a desktop app (Electron, TypeScript, React) that listens to a sermon and puts the Bible verse the pastor names on the projector, over the church's slides. It runs live, in front of a congregation, usually with nobody watching the control window.

**The rule behind the others: showing nothing is better than showing the wrong verse.** When a change trades accuracy for catching more references, choose accuracy.

`README.md` has the file layout, the tuning loop and the reasons behind past decisions. Read "Decisions made while building" and "Changes from the independent review" before changing the parser or controller. Where the README and the code disagree, trust the code.

## Set up and check

Needs Node 22 or later.

```sh
npm ci
npm run rebuild:node   # build better-sqlite3 for Node
npm run db:build       # makes data/bible.sqlite, which the app needs to run
```

Before opening a pull request, all of these must pass. GitHub runs them again on every pull request (`.github/workflows/checks.yml`):

```sh
npm run lint
npm test
npm run build          # type-checks, then builds the windows and the main process
```

- One test file: `npx vitest run electron/controller.test.ts`
- Run the app: `npm start`. It rebuilds `better-sqlite3` for Electron. Run `npm run rebuild:node` again before `npm test` or `npm run db:build`, or they can fail with a `NODE_MODULE_VERSION` error.
- The projector overlay, microphone and live speech can't be checked by the tests. If you changed them and could not run the app, say so in the pull request.

## Where code goes

| Folder | What belongs there |
|---|---|
| `parser/` | Words in, references out. Pure functions: no Electron, Node, DOM, network or clock. ESLint enforces most of this. |
| `electron/` | All app logic. `controller.ts` decides what reaches the screen. |
| `ui/` | Displays state and sends commands. No decisions about which verse to show. |
| `data/` | Bible source texts and the script that imports them. |
| `website/` | Static HTML, CSS and plain browser JavaScript. No build step, no dependencies. |

- `AppState` in `electron/state.ts` is the single source of truth. The main process owns it and broadcasts it. Windows send back a `UiCommand`; they never keep their own copy of the truth.
- **New command:** add it to `UiCommand` in `state.ts` and handle it in the switch in `ipc.ts`.
- **New setting:** add it to `Settings` and `defaultSettings()` in `electron/settings.ts`, add the control to `ui/operator/Settings.tsx` with a plain explanation, and apply it in the `settings:set` handler in `ipc.ts` if it must take effect at once. Existing users have no saved value, so the default must keep today's behaviour.
- **Anything else crossing between windows and main** goes through the typed bridge in `electron/preload.ts`.

## Parser and controller changes

1. Write the failing test first, using the words the speech engine would really produce.
   - English references: add a row to `parser/__tests__/fixtures.tsv`. Columns are separated by **tabs**, and the format is described at the top of the file.
   - Ordinary speech that must not trigger a verse: add it to `parser/__tests__/negative.test.ts`.
   - Korean: `parser/__tests__/ko.test.ts`.
   - Timing, modes, navigation and hiding: `electron/controller.test.ts`.
2. Then fix the code. For a misheard book name, an entry in `parser/en/mishearings.json` is usually enough. Leave it low confidence unless real transcripts show it is reliable.
3. If you loosen a match, add negative cases for everyday sentences that now come close to matching.

Keep these true:

- Every reference is validated against real chapter and verse counts before it can be shown.
- An uncertain match is `low` confidence and waits for the operator. Don't raise it to `high` to make a test pass.
- No card is shown if the first translation lacks any verse in the reference.
- Time goes through the injected `Clock` in the controller. Tests advance a fake clock and never sleep.
- Don't change or delete an existing fixture to get a passing run. If its expectation is wrong, explain why in the pull request.

## Code style

- TypeScript is strict, including `noUncheckedIndexedAccess`. Avoid `any`, `@ts-ignore` and disabling lint rules. Handle the `undefined` instead of silencing it.
- There is no formatter, so match the file you are in: two spaces, single quotes, semicolons, trailing commas. Don't reformat lines you aren't changing.
- Start each new source file with a short comment saying what it is for. Otherwise comment on why, not what.
- Put units in names (`SETTLE_MS`, `silenceStopMinutes`) and name constants instead of leaving bare numbers.
- Put logic in small functions that can be tested without Electron, as `ui/operator/pick.ts` and `electron/background.ts` do. Pass in the network, clock and storage, as `electron/apibible/remote.ts` does.
- Reuse what exists before adding a helper. Book names and verse counts live in `parser/shared/`.
- Avoid new dependencies. If one is truly needed, justify it in the pull request.
- Text people see should be plain English that a church volunteer understands. Error messages say what to do next.
- Handle both English and Korean wherever verses, labels or spoken phrases are involved.

## Privacy, keys and licensed text

- Never commit API keys, sermon audio or transcripts. `recordings/` is ignored for this reason.
- Saved keys stay encrypted with `safeStorage`. Never log them, and don't add new ways for them to reach a window.
- Keep `contextIsolation` on, and keep the list of allowed sites in the `openExternal` handler short.
- `shareAudioForTraining` stays off by default, and Deepgram connections send the opt-out unless the user turns it on.
- Don't add analytics, or send data anywhere new, without agreement in an issue first. Any change to what leaves the computer must also update `website/privacy.html`.
- NIV, NLT, The Message and the Korean Living Bible are licensed. They come only from API.Bible, with the user's own key. Never commit their text, including in tests. Keep the 25-verse limit, the copyright notice, the 30-day cache limit and the usage reporting.
- 개역한글 is the only Korean text built in. Keep its credit under every verse. Don't add another Korean text (개역개정 is under copyright).
- Never edit, paraphrase or generate Bible text. A copying mistake in `KorRV.csv` may be corrected only to what the Korean Bible Society prints, in `KorRV-corrections.tsv`.

## Pull requests

- Branch from `main` and open the pull request against `main` on `billyhdev/lets-turn-to`. Never push to `main`: merging there publishes the website immediately.
- Contributions are accepted under the MIT License (`LICENSE`). Don't add code, text, fonts or images you don't have the right to share that way.
- One change per pull request, as small as it can be. Leave unrelated cleanup out.
- For a large feature or a change in how verses are chosen, open an issue first.
- Say what changed and why, how you tested it, and what you could not test. Add a screenshot for visible changes.
- Report test results as they are. Never skip, weaken or delete a test to get a pass.
- Update the README when a command, the file layout or behaviour it describes changes.
- Leave the version in `package.json`, `website/releases.js` and the installers to the maintainer. If users will notice your change, include a one-line release note in the pull request description.
- Don't commit generated files: `dist/`, `dist-electron/`, `release/`, `data/bible.sqlite`.
