// Operator (control) window. A volunteer should manage with three controls: Start, Show and Blank.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, Card } from '../shared/api';
import { useAppState } from '../shared/useAppState';
import { book, formatRef } from '../../parser/shared/books';
import { SettingsPanel } from './Settings';
import { INSTALL_GUIDE } from './links';
import { VersePicker, type PickerFill } from './Picker';
import { Tutorial } from './Tutorial';
import { TUTORIAL } from './tutorialSteps';
import { isTyping } from './typing';

const send = (cmd: Parameters<typeof window.stv.send>[0]) => window.stv.send(cmd);

const STATUS: Record<AppState['engineStatus'], { word: string; cls: string }> = {
  off: { word: 'Not listening', cls: 'off' },
  connecting: { word: 'Connecting…', cls: 'warn' },
  live: { word: 'Listening', cls: 'ok' },
  reconnecting: { word: 'Reconnecting…', cls: 'warn' },
  error: { word: 'Error', cls: 'bad' },
};

const KEY_PROBLEM: Record<NonNullable<AppState['keyProblem']>, string> = {
  missing:
    'Can’t start listening: no Deepgram key is saved. Deepgram is the service that turns speech into text. Add your key, then press Start listening. You can still show verses yourself without one.',
  locked:
    'Can’t start listening: your saved Deepgram key could not be opened. Quit the app and open it again. If your computer asks for your password, allow it. If that doesn’t help, paste the key again.',
};

export function App() {
  const state = useAppState();
  const [lookup, setLookup] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Settings was opened to add the Deepgram key, so it starts at that box. */
  const [addingKey, setAddingKey] = useState(false);
  /** The tutorial step showing, or null when it is not running. */
  const [tutorialStep, setTutorialStep] = useState<number | null>(null);
  const pickBookRef = useRef<HTMLInputElement>(null);
  /** Values put into the picker from outside, and whether picking replaces the card waiting. */
  const [pickFill, setPickFill] = useState<PickerFill | null>(null);
  const [replacesPending, setReplacesPending] = useState(false);
  const lookupRef = useRef<HTMLInputElement>(null);

  // The first launch with a tutorial starts with it. After that, with no speech key yet, open Settings at Setup.
  useEffect(() => {
    void (async () => {
      const x = await window.stv.getSettings();
      await window.stv.keysOpened().catch(() => {}); // not underneath the password prompt
      if (!x.tutorialSeen) setTutorialStep(0);
      else if (!x.hasKey) setSettingsOpen(true);
    })();
  }, []);

  /** Esc only closes it (seen = false): a stray key press must not hide it for good. Skip and Finish do. */
  const closeTutorial = useCallback((seen: boolean) => {
    setTutorialStep(null);
    if (seen) void window.stv.setSettings({ tutorialSeen: true });
    void window.stv.getSettings().then((x) => {
      if (!x.hasKey) setSettingsOpen(true);
    });
  }, []);

  useEffect(() => {
    if (tutorialStep !== null) return; // the tutorial has its own keys
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return; // already handled, e.g. Enter that picked a verse
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        lookupRef.current?.focus();
        lookupRef.current?.select();
        return;
      }
      if (isTyping() || settingsOpen) return; // single-key shortcuts do nothing while typing
      if (e.key.toLowerCase() === 'p' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        pickBookRef.current?.focus();
        return;
      }
      if (e.key === 'Enter') send({ type: 'show' });
      else if (e.key === 'Escape') send({ type: 'dismiss' });
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') send({ type: 'next' });
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') send({ type: 'previous' });
      else if (e.key.toLowerCase() === 'b') send({ type: 'blank' });
      else if (e.key.toLowerCase() === 'c') send({ type: 'clear' });
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, tutorialStep]);

  if (!state) return <div className="loading">Starting…</div>;
  const status = STATUS[state.engineStatus];
  const tutorialTab = tutorialStep === null ? undefined : TUTORIAL[tutorialStep]?.tab;

  return (
    <div className="app" inert={tutorialStep !== null && !tutorialTab}>
      <header className="topbar">
        <button
          data-tutorial="listen"
          className={`primary ${state.listening ? 'stop' : 'start'}`}
          onClick={() => send({ type: state.listening ? 'stop' : 'start' })}
        >
          {state.listening ? 'Stop listening' : 'Start listening'}
        </button>
        <span data-tutorial="listen" className={`status ${status.cls}`} role="status">
          <span className="dot" /> {status.word}
        </span>
        <div data-tutorial="listen" className="meter" title="Input level">
          <div className="meter-fill" style={{ width: `${Math.round(state.inputLevel * 100)}%` }} />
        </div>
        {state.listening && state.inputLevel < 0.01 && <span className="nosignal">No signal</span>}
        <div className="spacer" />
        <div data-tutorial="mode" className="segmented" role="group" aria-label="Mode">
          <button className={state.mode === 'auto' ? 'on' : ''} onClick={() => send({ type: 'setMode', mode: 'auto' })}>
            Auto
          </button>
          <button className={state.mode === 'ask' ? 'on' : ''} onClick={() => send({ type: 'setMode', mode: 'ask' })}>
            Ask
          </button>
        </div>
      </header>

      {state.outputDisplayMissing && <div className="banner bad">Projector display not found. Plug it in or choose it in Settings.</div>}

      {state.listenProblem && (
        <div className="banner bad" role="alert">
          {state.listenProblem}
        </div>
      )}
      {state.keyProblem && (
        <div className="banner bad action" role="alert">
          <span>{KEY_PROBLEM[state.keyProblem]}</span>
          <button
            onClick={() => {
              setAddingKey(true);
              setSettingsOpen(true);
            }}
          >
            {state.keyProblem === 'missing' ? 'Add key' : 'Paste key again'}
          </button>
          {state.keyProblem === 'missing' && (
            <button onClick={() => void window.stv.openExternal(INSTALL_GUIDE)}>How to get a key</button>
          )}
        </div>
      )}
      {state.updateVersion && !state.listening && (
        <div className="banner info">
          {state.updateReady ? `Version ${state.updateVersion} is ready. It installs when you quit the app, or now:` : `Version ${state.updateVersion} is available.`}
          {state.updateReady && <button onClick={() => send({ type: 'installUpdate' })}>Restart and update</button>}
          <button onClick={() => void window.stv.openExternal('https://letsturnto.com/releases')}>See what’s new</button>
          <button onClick={() => send({ type: 'dismissUpdate' })}>Later</button>
        </div>
      )}

      <form
        className="lookup"
        data-tutorial="find"
        onSubmit={(e) => {
          e.preventDefault();
          if (lookup.trim()) send({ type: 'lookup', text: lookup });
          setLookup('');
          lookupRef.current?.blur();
        }}
      >
        <input
          ref={lookupRef}
          value={lookup}
          onChange={(e) => setLookup(e.target.value)}
          placeholder="Type a reference, e.g. john 3:16 — Ctrl+K, Enter shows it"
          aria-label="Manual lookup"
        />
      </form>
      <VersePicker
        bookInputRef={pickBookRef}
        fill={pickFill}
        onPick={(ref) => {
          if (replacesPending && state.pending) send({ type: 'dismiss' });
          setReplacesPending(false);
          send({ type: 'showRef', ref });
        }}
      />

      <main className="grid">
        <section className="panel pending" data-tutorial="pending">
          <h2>Waiting for you</h2>
          {state.pending ? (
            <>
              <CardView card={state.pending} />
              <p className="heard">Heard as “{state.pending.heardAs}”{state.pending.confidence === 'low' && ' · not sure'}</p>
              <div className="row">
                <button className="primary" onClick={() => send({ type: 'show' })}>
                  Show <kbd>Enter</kbd>
                </button>
                <button onClick={() => send({ type: 'dismiss' })}>
                  Dismiss <kbd>Esc</kbd>
                </button>
                <button
                  onClick={() => {
                    setReplacesPending(true);
                    setPickFill({ ref: state.pending!.ref, nonce: Date.now() });
                  }}
                >
                  Wrong verse? Pick it…
                </button>
              </div>
            </>
          ) : (
            <p className="empty">
              Nothing waiting. Speech missed a verse?{' '}
              <button className="link" onClick={() => pickBookRef.current?.focus()}>
                Pick it by book, chapter and verse <kbd>P</kbd>
              </button>
            </p>
          )}
        </section>

        <section className="panel live" data-tutorial="live">
          <h2>On the projector {state.blanked && <span className="tag">BLANK</span>}</h2>
          {state.live ? (
            <>
              <CardView card={state.live} />
              {state.live.pages > 1 && (
                <p className="heard">
                  Page {state.live.page} of {state.live.pages}
                </p>
              )}
              <div className="row">
                <button onClick={() => send({ type: 'previous' })}>← Previous</button>
                <button onClick={() => send({ type: 'next' })}>Next →</button>
              </div>
            </>
          ) : (
            <p className="empty">Slides only.</p>
          )}
        </section>

        <section className="panel transcript" data-tutorial="record">
          <h2>Transcript</h2>
          <p className="tail">{state.transcriptTail || <span className="empty">…</span>}</p>
          {state.context && (
            <p className="heard">
              Context: {book(state.context.book).name} {state.context.chapter}
            </p>
          )}
          {state.notices.length > 0 && (
            <ul className="notices">
              {state.notices.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel history" data-tutorial="record">
          <h2>History</h2>
          {state.history.length === 0 && <p className="empty">None yet.</p>}
          <ol>
            {state.history.map((r, i) => (
              <li key={i}>
                <button className="link" onClick={() => send({ type: 'showHistory', index: i })}>
                  {formatRef(r)}
                </button>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="footer">
        <button data-tutorial="hide" onClick={() => send({ type: 'blank' })}>
          Blank <kbd>B</kbd>
        </button>
        <button data-tutorial="hide" onClick={() => send({ type: 'clear' })}>
          Clear verse <kbd>C</kbd>
        </button>
        <div className="spacer" />
        <button data-tutorial="help" onClick={() => setTutorialStep(0)}>
          Tutorial
        </button>
        <button onClick={() => setSettingsOpen(true)}>Settings</button>
      </footer>

      {(settingsOpen || tutorialTab) && (
        <SettingsPanel
          state={state}
          onClose={() => {
            setSettingsOpen(false);
            setAddingKey(false);
          }}
          tutorialTab={tutorialTab}
          focusKey={addingKey && !tutorialTab}
        />
      )}
      {tutorialStep !== null && <Tutorial index={tutorialStep} onMove={setTutorialStep} onClose={closeTutorial} />}
    </div>
  );
}

function CardView({ card }: { card: Card }) {
  return (
    <div className="card">
      <div className="ref">
        {card.label.en}
        {card.texts.some((t) => t.lang === 'ko') && <span className="ko"> · {card.label.ko}</span>}
      </div>
      {card.texts.map((t) =>
        t.loading ? (
          <p key={t.translation} className="verse fetching">
            Getting {t.translationName} from API.Bible…
          </p>
        ) : (
          <div key={t.translation}>
            <p className={`verse ${t.lang}`}>
              {t.verses.map((v) => (
                <span key={v.verse}>
                  <sup>{v.label ?? v.verse}</sup>
                  {v.text}{' '}
                </span>
              ))}
              <span className="tr">{t.translationName}</span>
            </p>
            {t.footnotes && t.footnotes.length > 0 && (
              <details>
                <summary className="hint">
                  {t.translationName} footnotes ({t.footnotes.length})
                </summary>
                <ol className="footnotes">
                  {t.footnotes.map((f, i) => (
                    <li key={i}>
                      <strong>v{f.verse}</strong> {f.text}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        ),
      )}
    </div>
  );
}
