// Settings, in five tabs: Setup (first run), Bible versions, Display, Voice commands, Advanced.
// First run: microphone (watch the meter) -> projector (test verse) -> speech key -> Start.

import { useEffect, useRef, useState } from 'react';
import type { AppState, Settings } from '../shared/api';
import { acceleratorFromKey, showAccelerator } from './accelerator';
import { listInputs } from './audio';
import { INSTALL_GUIDE } from './links';
import { BackgroundPicture } from './BackgroundPicture';
import { audioCost, type UsageSnapshot } from '../../electron/usage';
import { DEFAULT_COMMANDS, type VoiceCommands } from '../../parser/shared/commands';

type Display = Awaited<ReturnType<typeof window.stv.listDisplays>>[number];
type Translation = Awaited<ReturnType<typeof window.stv.listTranslations>>[number];
type Loaded = Settings & { hasKey: boolean; hasApiBibleKey: boolean };
type Save = (p: Partial<Settings>) => Promise<void>;
export type SettingsTab = 'setup' | 'versions' | 'display' | 'voice' | 'advanced';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'versions', label: 'Bible versions' },
  { id: 'display', label: 'Display' },
  { id: 'voice', label: 'Voice commands' },
  { id: 'advanced', label: 'Advanced' },
];

export function SettingsPanel({
  state,
  onClose,
  tutorialTab,
  focusKey = false,
}: {
  state: AppState;
  onClose: () => void;
  /** The tab the tutorial is explaining, while it runs. */
  tutorialTab?: SettingsTab;
  /** Opened to add the Deepgram key: scroll to its box and put the cursor there. */
  focusKey?: boolean;
}) {
  const [s, setS] = useState<Loaded | null>(null);
  const [keys, setKeys] = useState<{ deepgram: string | null; apiBible: string | null }>({ deepgram: null, apiBible: null });
  const [translations, setTranslations] = useState<Translation[]>([]);
  const [chosenTab, setTab] = useState<SettingsTab>('setup');
  const tab = tutorialTab ?? chosenTab;

  useEffect(() => {
    void window.stv.getSettings().then(setS);
    void window.stv.getKeys().then(setKeys);
    void window.stv.listTranslations().then(setTranslations);
  }, []);

  if (!s) return null;
  const save: Save = async (p) => {
    const next = await window.stv.setSettings(p);
    setS({ ...next, hasKey: s.hasKey, hasApiBibleKey: s.hasApiBibleKey });
  };

  return (
    <div className={tutorialTab ? 'modal touring' : 'modal'} role="dialog" aria-label="Settings">
      <div className="sheet">
        <header>
          <h2>Settings</h2>
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </header>
        <nav className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>

        {tab === 'setup' && (
          <SetupTab
            s={s}
            save={save}
            state={state}
            deepgramKey={keys.deepgram}
            focusKey={focusKey}
            onDeepgramSaved={(k) => {
              setKeys({ ...keys, deepgram: k });
              setS({ ...s, hasKey: true });
            }}
          />
        )}
        {tab === 'versions' && (
          <VersionsTab
            state={state}
            translations={translations}
            apiBibleKey={keys.apiBible}
            onKeyChanged={(k) => {
              setKeys({ ...keys, apiBible: k });
              setS({ ...s, hasApiBibleKey: !!k });
              void window.stv.listTranslations().then(setTranslations);
            }}
          />
        )}
        {tab === 'display' && <DisplayTab s={s} save={save} />}
        {tab === 'voice' && <VoiceTab s={s} save={save} />}
        {tab === 'advanced' && <AdvancedTab s={s} save={save} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Setup

const SERVICE_LANGUAGES: { value: Settings['serviceLanguage']; label: string; hint: string }[] = [
  { value: 'en', label: 'English', hint: 'The pastor speaks English.' },
  { value: 'ko', label: '한국어 Korean', hint: 'The pastor speaks Korean.' },
  {
    value: 'ko+en',
    label: 'Korean with English interpreter',
    hint: 'Listens for both on the same microphone. A verse said in both languages shows once. Costs about twice as much on Deepgram.',
  },
];

function SetupTab({
  s,
  save,
  state,
  deepgramKey,
  focusKey,
  onDeepgramSaved,
}: {
  s: Loaded;
  save: Save;
  state: AppState;
  deepgramKey: string | null;
  focusKey: boolean;
  onDeepgramSaved: (k: string) => void;
}) {
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [displays, setDisplays] = useState<Display[]>([]);
  const level = usePreviewLevel(s.inputDeviceId, !state.listening);
  useEffect(() => {
    void listInputs().then(setInputs);
    void window.stv.listDisplays().then(setDisplays);
  }, []);

  return (
    <div className="tabpanel">
      <section data-tutorial="microphone">
        <h3>Microphone</h3>
        <select value={s.inputDeviceId ?? ''} onChange={(e) => void save({ inputDeviceId: e.target.value || null })}>
          <option value="">System default</option>
          {inputs.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || d.deviceId}
            </option>
          ))}
        </select>
        <div className="meter big">
          <div className="meter-fill" style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
        <p className="hint">Talk into it: the bar should move. A feed from the sound desk works best.</p>
      </section>

      <section data-tutorial="language">
        <h3>Service language</h3>
        <div className="choices">
          {SERVICE_LANGUAGES.map((o) => (
            <label key={o.value} className={s.serviceLanguage === o.value ? 'choice on' : 'choice'}>
              <input
                type="radio"
                name="serviceLanguage"
                checked={s.serviceLanguage === o.value}
                onChange={() => void save({ serviceLanguage: o.value })}
              />
              <span>
                <strong>{o.label}</strong>
                <small>{o.hint}</small>
              </span>
            </label>
          ))}
        </div>
        {state.listening && <p className="hint">Changing this restarts listening.</p>}
      </section>

      <section data-tutorial="projector">
        <h3>Projector</h3>
        <select
          value={s.outputDisplay?.id ?? ''}
          onChange={(e) => {
            const d = displays.find((x) => String(x.id) === e.target.value);
            void save({ outputDisplay: d ? { id: d.id, bounds: d.bounds } : null });
          }}
        >
          <option value="">Automatic (the second screen)</option>
          {displays.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label} {d.primary ? '(this Mac)' : ''}
            </option>
          ))}
        </select>
        <div className="row">
          <button onClick={() => window.stv.send({ type: 'testOutput' })}>Show a test verse</button>
          <button onClick={() => window.stv.send({ type: 'clear' })}>Clear it</button>
        </div>
      </section>

      <section data-tutorial="speech-key">
        <h3>Speech recognition key</h3>
        <p className="hint">From Deepgram. Needed for listening; typing a verse works without it.</p>
        {!s.hasKey && (
          <p className="hint">
            No key yet?{' '}
            <a
              href={INSTALL_GUIDE}
              onClick={(e) => {
                e.preventDefault();
                void window.stv.openExternal(INSTALL_GUIDE);
              }}
            >
              See how to get one
            </a>
            , then paste it here and press Save.
          </p>
        )}
        <KeyField
          label="Deepgram key"
          autoFocus={focusKey}
          saved={deepgramKey}
          onSave={async (k) => {
            const message = await window.stv.setApiKey(k);
            onDeepgramSaved(k.trim());
            return message;
          }}
          onCheck={() => window.stv.checkApiKey()}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={s.shareAudioForTraining}
            onChange={(e) => void save({ shareAudioForTraining: e.target.checked })}
          />
          Let Deepgram use our audio to improve its speech models
        </label>
        <p className="hint">
          Off by default. When off, Deepgram keeps the audio only as long as it takes to turn it into text. When on, Deepgram
          may keep sermon audio, including prayers and announcements, to train its models. Applies from the next Start.
        </p>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ Bible versions

type Credit = Awaited<ReturnType<typeof window.stv.apiBibleCredits>>[number];

function VersionsTab({
  state,
  translations,
  apiBibleKey,
  onKeyChanged,
}: {
  state: AppState;
  translations: Translation[];
  apiBibleKey: string | null;
  onKeyChanged: (k: string | null) => void;
}) {
  const [credits, setCredits] = useState<Credit[]>([]);
  const [showCredits, setShowCredits] = useState(false);
  const loadCredits = () => void window.stv.apiBibleCredits().then(setCredits);
  useEffect(loadCredits, []);

  const describe = (r: Awaited<ReturnType<typeof window.stv.checkApiBible>>) => {
    loadCredits();
    if (!r.ok) return `Problem: ${r.error}.`;
    if (!r.found.length) return 'This key works, but it has no English or Korean versions yet. Add some in your API.Bible account, then press Check.';
    const count = r.found.length === 1 ? '1 version' : `${r.found.length} versions`;
    const missing = r.missing.length ? ` Not on this key: ${r.missing.join(', ')}. You can ask for more in your API.Bible account, then press Check.` : '';
    return `Added ${count} to the list above. Tick the ones to show.${missing}`;
  };

  return (
    <div className="tabpanel">
      <section data-tutorial="versions">
        <h3>On screen</h3>
        <p className="hint">Tick the versions to show. Drag to change the order, top to bottom.</p>
        <VersionList state={state} translations={translations} />
      </section>

      <section>
        <h3>Add other translations</h3>
        <p className="hint">
          The World English Bible, King James Version and 개역한글 (Korean) come with the app. Others, such as NIV, NLT and The Message,
          come from API.Bible with your own key, and need the internet.
        </p>
        <ol className="hint steps">
          <li>
            <a
              href="https://api.bible/sign-up"
              onClick={(e) => {
                e.preventDefault();
                void window.stv.openExternal('https://api.bible/sign-up');
              }}
            >
              Create an API.Bible account
            </a>
            . The free plan is for non-commercial use, and asks about your church and how you will use it.
          </li>
          <li>In your API.Bible account, pick the translations you want. The free plan allows up to 3 copyrighted ones.</li>
          <li>Copy your API key from the account and paste it here. Your English and Korean versions then appear in the list above.</li>
        </ol>
        <p className="hint">
          For another Korean version, look for the Korean Living Bible (KLB, 현대인의 성경). Its publisher has to approve your account first. Then press
          Check.
        </p>
        <KeyField
          label="API.Bible key"
          saveOnPaste
          saved={apiBibleKey}
          onSave={async (k) => {
            const r = await window.stv.setApiBibleKey(k);
            onKeyChanged(k.trim());
            return describe(r);
          }}
          onRemove={async () => {
            await window.stv.setApiBibleKey(null);
            onKeyChanged(null);
            loadCredits();
            return 'Key removed. Saved verses deleted.';
          }}
          onCheck={async () => {
            const r = await window.stv.checkApiBible();
            onKeyChanged(apiBibleKey); // the list may have changed
            return describe(r);
          }}
        />
        <div className="row small">
          <a
            href="https://api.bible"
            onClick={(e) => {
              e.preventDefault();
              void window.stv.openExternal('https://api.bible');
            }}
          >
            Powered by API.Bible
          </a>
          {credits.length > 0 && (
            <button className="link" onClick={() => setShowCredits(!showCredits)}>
              {showCredits ? 'Hide' : 'Copyright notices'}
            </button>
          )}
        </div>
        {showCredits && (
          <div className="credits">
            {credits.map((c) => (
              <div key={c.code}>
                <h4>
                  {c.code} · {c.name}
                </h4>
                {c.copyright && <p className="hint">{c.copyright}</p>}
                {c.info && <p className="hint">{c.info}</p>}
                <p className="hint">{c.publisherSite}</p>
              </div>
            ))}
          </div>
        )}
        <details className="small">
          <summary>How these versions are used</summary>
          <ul className="hint">
            <li>Each verse is downloaded when shown, at most 25 verses at a time.</li>
            <li>Downloaded verses are kept encrypted for up to 30 days, and deleted if the key is removed.</li>
            <li>Each verse shown sends an anonymous count to API.Bible, as its terms require.</li>
            <li>The version and a copyright line appear under every verse.</li>
          </ul>
        </details>
      </section>
    </div>
  );
}

const SEARCH_FROM = 12; // versions; a key can add dozens

/** Every version, ticked ones first in screen order. Drag a row to move it; ticking adds it at its place. */
function VersionList({ state, translations }: { state: AppState; translations: Translation[] }) {
  const known = new Set(translations.map((t) => t.code));
  const shown = state.translations.filter((c) => known.has(c));
  const initial = () => [...shown, ...translations.map((t) => t.code).filter((c) => !shown.includes(c))];
  const [order, setOrder] = useState<string[]>(initial);
  const [dragging, setDragging] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const byCode = new Map(translations.map((t) => [t.code, t]));

  // Follow changes made elsewhere (a version added by a new key, or the order changed in main).
  const sig = `${shown.join(',')}|${translations.map((t) => t.code).join(',')}`;
  const [prevSig, setPrevSig] = useState(sig);
  if (sig !== prevSig && !dragging) {
    setPrevSig(sig);
    setOrder(initial());
  }

  const commit = (nextOrder: string[], ticked: Set<string>) => {
    const codes = nextOrder.filter((c) => ticked.has(c));
    if (codes.length) window.stv.send({ type: 'setTranslations', codes });
  };
  const ticked = new Set(shown);
  const wanted = query.trim().toLowerCase();

  return (
    <>
      {translations.length > SEARCH_FROM && (
        <input type="search" aria-label="Find a version" placeholder="Find a version" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <ul className="versions" onDragOver={(e) => e.preventDefault()}>
        {order
          .filter((c) => known.has(c) && (!wanted || byCode.get(c)!.name.toLowerCase().includes(wanted)))
          .map((code) => {
            const t = byCode.get(code)!;
            const on = ticked.has(code);
            return (
              <li
                key={code}
                draggable
                className={`${on ? 'on' : ''} ${dragging === code ? 'dragging' : ''}`}
                onDragStart={(e) => {
                  setDragging(code);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnter={() => {
                  if (!dragging || dragging === code) return;
                  const next = order.filter((c) => c !== dragging);
                  next.splice(next.indexOf(code) + (order.indexOf(dragging) < order.indexOf(code) ? 1 : 0), 0, dragging);
                  setOrder(next);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  commit(order, ticked);
                }}
              >
                <span className="grip" aria-hidden>
                  ⠿
                </span>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={on && ticked.size === 1}
                    title={on && ticked.size === 1 ? 'At least one version must be shown' : undefined}
                    onChange={() => {
                      const next = new Set(ticked);
                      if (on) next.delete(code);
                      else next.add(code);
                      commit(order, next);
                    }}
                  />
                  <span className="name">{t.name}</span>
                </label>
                <span className="tag-soft">{t.lang === 'ko' ? 'Korean' : 'English'}</span>
                {t.remote && <span className="tag-soft">API.Bible</span>}
              </li>
            );
          })}
      </ul>
    </>
  );
}

// ------------------------------------------------------------------ Display

const TIMING_DEFAULTS = {
  hideAfterReadingSeconds: 4,
  hideTimerBaseSeconds: 5,
  hideTimerPerWordSeconds: 0.5,
  hideTimerMinSeconds: 12,
  hideTimerMaxSeconds: 90,
  fadeMs: 250,
} as const;
type TimingKey = keyof typeof TIMING_DEFAULTS;

function DisplayTab({ s, save }: { s: Loaded; save: Save }) {
  const num = (key: TimingKey, step: number) => (
    <input
      type="number"
      className="num"
      min={0}
      step={step}
      aria-label={key}
      value={Number.isFinite(s[key]) ? s[key] : TIMING_DEFAULTS[key]}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(v) && v >= 0) void save({ [key]: v });
      }}
    />
  );
  const max = Math.max(s.hideTimerMinSeconds, s.hideTimerMaxSeconds);
  const john = Math.min(max, Math.max(s.hideTimerMinSeconds, s.hideTimerBaseSeconds + s.hideTimerPerWordSeconds * 25));

  return (
    <div className="tabpanel">
      <section>
        <h3>When a verse is heard</h3>
        <div className="segmented">
          <button className={s.mode === 'auto' ? 'on' : ''} onClick={() => void save({ mode: 'auto' })}>
            Show it straight away
          </button>
          <button className={s.mode === 'ask' ? 'on' : ''} onClick={() => void save({ mode: 'ask' })}>
            Wait for me to press Show
          </button>
        </div>
        <p className="hint">Verses the app is unsure about always wait for you.</p>
      </section>

      <section data-tutorial="look">
        <h3>Look</h3>
        <div className="pair">
          <label>
            Text size
            <input
              type="number"
              className="num"
              min={24}
              max={120}
              value={s.fontSize}
              onChange={(e) => void save({ fontSize: Number(e.target.value) })}
            />
          </label>
          <label>
            Background
            <input type="color" value={s.background} onChange={(e) => void save({ background: e.target.value })} />
          </label>
        </div>
        <BackgroundPicture s={s} save={save} />
        <p className="hint">Long passages shrink to fit, then split into pages.</p>
      </section>

      <section data-tutorial="goes-away">
        <h3>When the verse goes away</h3>
        <p className="hint">
          By default a verse stays on the projector until someone removes it: the clicker, the operator (C or the hide shortcut), a spoken
          hide phrase, or a new verse replacing it.
        </p>
        <label className="check">
          <input type="checkbox" checked={s.autoHide} onChange={(e) => void save({ autoHide: e.target.checked })} />
          Also hide the verse on its own (when the pastor finishes reading it, or after a backup timer)
        </label>
        {s.autoHide && (
          <>
            <p className="sentence">After the pastor finishes reading it, wait {num('hideAfterReadingSeconds', 0.5)} seconds.</p>
            <p className="sentence">
              If the reading isn&apos;t heard, hide after {num('hideTimerBaseSeconds', 1)} s + {num('hideTimerPerWordSeconds', 0.1)} s per word,
              at least {num('hideTimerMinSeconds', 1)} s and at most {num('hideTimerMaxSeconds', 5)} s.
            </p>
            <p className="hint">Right now John 3:16 stays up about {Math.round(john * 10) / 10} seconds this way.</p>
          </>
        )}
        <p className="sentence">Fade in and out over {num('fadeMs', 50)} milliseconds (0 = instant).</p>
        <p className="hint">You can always press C, or {showAccelerator(s.emergencyShortcut)} from anywhere. Spoken words that hide it are under Voice commands.</p>
        <div className="row">
          <button className="link" onClick={() => void save({ ...TIMING_DEFAULTS })}>
            Reset timings
          </button>
        </div>
      </section>
      <HideKeySettings s={s} save={save} />
    </div>
  );
}

const HIDE_WITH_LABELS: Record<Settings['hideWith'], string> = {
  clicker: 'Clicker: Page Down or Page Up (most clickers)',
  clickerArrows: 'Clicker that sends arrow keys: Page Down, Page Up or any arrow key',
  shortcut: 'Only the keyboard shortcut below',
};

function HideKeySettings({ s, save }: { s: Loaded; save: Save }) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState('');
  return (
    <section data-tutorial="clicker">
      <h3>Hide the verse with a clicker or key</h3>
      <label>
        Hide with
        <select value={s.hideWith} onChange={(e) => void save({ hideWith: e.target.value as Settings['hideWith'] })}>
          {(Object.keys(HIDE_WITH_LABELS) as Settings['hideWith'][]).map((k) => (
            <option key={k} value={k}>
              {HIDE_WITH_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        {s.hideWith === 'shortcut'
          ? 'The clicker only moves the slides. Use the shortcut below to hide a verse.'
          : 'While a verse is on the projector, the clicker controls the verse instead of the slides. Forward turns to the next page of a long passage, and hides the verse after the last page. Back goes to the previous page. Once the verse is hidden, the clicker moves the slides as usual. You can also hide it with a spoken hide phrase.'}
        {s.hideWith === 'clickerArrows' && ' While a verse is showing, the arrow keys hide it in every app, including this window.'}
      </p>
      <label>
        <span>
          Keyboard shortcut (always works){' '}
          <button
            onClick={() => {
              setRecording(true);
              setHint('Press the new shortcut, or Esc to cancel.');
            }}
            onKeyDown={(e) => {
              if (!recording) return;
              e.preventDefault();
              if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
                setRecording(false);
                setHint('');
                return;
              }
              const acc = acceleratorFromKey(e.nativeEvent);
              if (!acc) return;
              if (!acc.includes('+') && !/^F\d{1,2}$/.test(acc)) {
                setHint('Use at least one of ⌘, ⌃, ⌥ or ⇧ with a letter, so normal typing is not taken over.');
                return;
              }
              setRecording(false);
              setHint('');
              void save({ emergencyShortcut: acc });
            }}
            onBlur={() => {
              setRecording(false);
              setHint('');
            }}
          >
            {recording ? 'Press keys…' : <kbd>{showAccelerator(s.emergencyShortcut)}</kbd>}
          </button>{' '}
          {s.emergencyShortcut !== 'CommandOrControl+Shift+H' && (
            <button onClick={() => void save({ emergencyShortcut: 'CommandOrControl+Shift+H' })}>Reset to ⌘⇧H</button>
          )}
        </span>
        <span className="hint">{hint || 'Click the shortcut to change it. Changes here apply right away.'}</span>
      </label>
    </section>
  );
}


// ------------------------------------------------------------------ Voice commands

const COMMANDS: { key: keyof VoiceCommands; title: string; help: string; placeholder: string }[] = [
  { key: 'nextVerse', title: 'Next verse', help: 'Shows the verse after the one on screen.', placeholder: 'next verse' },
  { key: 'previousVerse', title: 'Previous verse', help: 'Shows the verse before it.', placeholder: 'previous verse' },
  { key: 'nextPage', title: 'Next page', help: 'Turns to the next page of a long passage.', placeholder: 'next page' },
  { key: 'previousPage', title: 'Previous page', help: 'Turns back a page.', placeholder: 'previous page' },
  { key: 'hide', title: 'Hide the verse', help: 'Takes the verse off the screen.', placeholder: 'back to the slides' },
  {
    key: 'correction',
    title: 'Correction (English)',
    help: 'Said just before a fixed reference, like "sorry, John 3:17". Replaces the wrong verse.',
    placeholder: 'sorry',
  },
];

function VoiceTab({ s, save }: { s: Loaded; save: Save }) {
  const commands = s.voiceCommands ?? DEFAULT_COMMANDS;
  const set = (key: keyof VoiceCommands, list: string[]) => void save({ voiceCommands: { ...commands, [key]: list } });
  return (
    <div className="tabpanel">
      <p className="hint">
        The app already follows along as the pastor reads: it turns pages and hides the verse when the reading ends. These words
        are for when the pastor wants to steer. Add English or Korean. A one-word English command only counts when it is said on
        its own.
      </p>
      {COMMANDS.map((c) => (
        <section key={c.key} data-tutorial={c.key === 'nextVerse' ? 'voice' : undefined}>
          <h3>{c.title}</h3>
          <p className="hint">{c.help}</p>
          <PhraseList phrases={commands[c.key]} placeholder={c.placeholder} onChange={(list) => set(c.key, list)} />
        </section>
      ))}
      <div className="row">
        <button className="link" onClick={() => void save({ voiceCommands: { ...DEFAULT_COMMANDS } })}>
          Reset all to the defaults
        </button>
      </div>
    </div>
  );
}

function PhraseList({ phrases, placeholder, onChange }: { phrases: string[]; placeholder: string; onChange: (list: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const p = draft.trim();
    if (p && !phrases.some((x) => x.toLowerCase() === p.toLowerCase())) onChange([...phrases, p]);
    setDraft('');
  };
  return (
    <div className="phrases">
      {phrases.length === 0 && <span className="empty">None</span>}
      {phrases.map((p) => (
        <span key={p} className="phrase">
          {p}
          <button aria-label={`Remove ${p}`} onClick={() => onChange(phrases.filter((x) => x !== p))}>
            ×
          </button>
        </span>
      ))}
      <form
        className="phrase-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input value={draft} placeholder={`Add, e.g. ${placeholder}`} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" disabled={!draft.trim()}>
          Add
        </button>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ Advanced

const ON_WINDOWS = navigator.userAgent.includes('Windows');

function AdvancedTab({ s, save }: { s: Loaded; save: Save }) {
  return (
    <div className="tabpanel">
      <section>
        <label className="check">
          <input type="checkbox" checked={s.openAtLogin} onChange={(e) => void save({ openAtLogin: e.target.checked })} />
          Open when the Mac starts
        </label>
        <label className="check">
          <input type="checkbox" checked={s.checkForUpdates} onChange={(e) => void save({ checkForUpdates: e.target.checked })} />
          Tell me when a new version is available
        </label>
        {ON_WINDOWS && (
          <label className="check">
            <input
              type="checkbox"
              checked={s.checkForUpdates && s.installUpdates}
              disabled={!s.checkForUpdates}
              onChange={(e) => void save({ installUpdates: e.target.checked })}
            />
            Download new versions and install them when I quit the app
          </label>
        )}
        <p className="hint">
          Asks GitHub once a day.{' '}
          {ON_WINDOWS ? 'Nothing is downloaded or installed while the app is listening.' : 'It never downloads or installs anything by itself.'}
        </p>
      </section>
      <UsageSection s={s} save={save} />
      <ScheduleEditor s={s} save={save} />
      <section>
        <h3>Projector window type</h3>
        <select value={s.overlayWindowType} onChange={(e) => void save({ overlayWindowType: e.target.value as 'default' | 'panel' })}>
          <option value="default">Standard</option>
          <option value="panel">macOS panel</option>
        </select>
        <p className="hint">Only change this if verses don&apos;t appear over full-screen slides.</p>
      </section>
    </div>
  );
}

const API_BIBLE_MONTHLY = 5000;
const hours = (sec: number) => `${(sec / 3600).toFixed(sec < 36000 ? 1 : 0)} h`;

/** What the free tiers have covered so far, and a limit on how long one listening session can run. */
function UsageSection({ s, save }: { s: Loaded; save: Save }) {
  const [u, setU] = useState<UsageSnapshot | null>(null);
  useEffect(() => {
    const load = () => void window.stv.getUsage().then(setU);
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, []);
  const num = (key: 'deepgramCreditUsd' | 'deepgramRatePerHour' | 'maxSessionHours', step: number) => (
    <input
      type="number"
      className="num"
      min={0}
      step={step}
      aria-label={key}
      value={s[key]}
      onChange={(e) => e.target.value !== '' && void save({ [key]: Math.max(0, Number(e.target.value)) })}
    />
  );
  const spent = u ? audioCost(u.audioSecTotal, s.deepgramRatePerHour) : 0;
  const left = Math.max(0, s.deepgramCreditUsd - spent);
  const hoursLeft = s.deepgramRatePerHour > 0 ? left / s.deepgramRatePerHour : 0;
  const apiPct = u ? Math.min(100, (u.apiCallsMonth / API_BIBLE_MONTHLY) * 100) : 0;
  return (
    <section data-tutorial="automation">
      <h3>Free tier usage</h3>
      {u ? (
        <>
          <p className="sentence">
            <strong>Speech (Deepgram):</strong> {hours(u.audioSecMonth)} of audio this month, {hours(u.audioSecTotal)} in all (about $
            {spent.toFixed(2)} of your ${s.deepgramCreditUsd}). Roughly {Math.round(hoursLeft)} hours of credit left.
          </p>
          <p className="sentence">
            <strong>Bible text (API.Bible):</strong> {u.apiCallsMonth.toLocaleString()} of {API_BIBLE_MONTHLY.toLocaleString()} requests this
            month.
          </p>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${apiPct}%` }} />
          </div>
          <p className="hint">Counted by this app since {u.since}, so it can differ a little from your account pages. A two-language service counts twice.</p>
        </>
      ) : (
        <p className="hint">Loading…</p>
      )}
      <p className="sentence">
        Starting credit ${num('deepgramCreditUsd', 10)}, price per audio hour ${num('deepgramRatePerHour', 0.01)} (check deepgram.com/pricing).
      </p>
      <p className="sentence">Stop listening automatically after {num('maxSessionHours', 1)} hours in one go (0 = never).</p>
      <p className="hint">This protects the credit if the app is left running with music or a noisy room.</p>
    </section>
  );
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Switch the schedule on or off, and edit its times. Changes apply within half a minute. */
function ScheduleEditor({ s, save }: { s: Loaded; save: Save }) {
  const slots = s.schedule;
  const on = !!s.scheduleEnabled;
  const set = (i: number, patch: Partial<Settings['schedule'][number]>) =>
    void save({ schedule: slots.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <section>
      <h3>Listening schedule</h3>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => void save({ scheduleEnabled: e.target.checked })} />
        Start and stop listening automatically at these times
      </label>
      <div className={`schedule ${on ? '' : 'off'}`}>
        {slots.map((x, i) => (
          <div className="row" key={i}>
            <select aria-label="Day" value={x.day} disabled={!on} onChange={(e) => set(i, { day: Number(e.target.value) })}>
              {DAYS.map((d, n) => (
                <option key={d} value={n}>
                  {d}
                </option>
              ))}
            </select>
            <input type="time" aria-label="Start" value={x.start} disabled={!on} onChange={(e) => e.target.value && set(i, { start: e.target.value })} />
            <span>to</span>
            <input type="time" aria-label="End" value={x.end} disabled={!on} onChange={(e) => e.target.value && set(i, { end: e.target.value })} />
            <button className="link danger" disabled={!on} onClick={() => void save({ schedule: slots.filter((_, j) => j !== i) })}>
              Remove
            </button>
            {x.end <= x.start && <span className="warn-text">End must be after start</span>}
          </div>
        ))}
        <div className="row">
          <button
            className="link"
            disabled={!on}
            onClick={() => void save({ schedule: [...slots, slots.at(-1) ? { ...slots.at(-1)! } : { day: 0, start: '09:30', end: '12:30' }] })}
          >
            + Add a time
          </button>
        </div>
      </div>
      <p className="hint">You can still press Start or Stop yourself at any time. A Stop holds until that time slot ends.</p>
    </section>
  );
}

// ------------------------------------------------------------------ shared

/** A key field: a saved key shows masked, with Show, and can be replaced, checked or removed. */
/** One long word: keeps other copied text from being sent as a key. */
const LOOKS_LIKE_KEY = /^[\w-]{20,}$/;

function KeyField({
  label,
  saved,
  onSave,
  onRemove,
  onCheck,
  saveOnPaste = false,
  autoFocus = false,
}: {
  label: string;
  saved: string | null;
  onSave: (key: string) => Promise<string>;
  onRemove?: () => Promise<string>;
  onCheck?: () => Promise<string>;
  /** Pasting the first key saves it at once. Replacing a saved key still takes Save, so a stray paste can't lose it. */
  saveOnPaste?: boolean;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    inputRef.current?.focus();
    inputRef.current?.scrollIntoView({ block: 'center' }); // focus alone can leave it at the very edge
  }, [autoFocus]);
  const [draft, setDraft] = useState(saved ?? '');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [prevSaved, setPrevSaved] = useState(saved);
  if (saved !== prevSaved) {
    setPrevSaved(saved);
    setDraft(saved ?? '');
  }
  const changed = draft.trim() !== (saved ?? '') && draft.trim() !== '';

  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    setMsg('');
    try {
      setMsg(await f());
    } catch (e) {
      setMsg(String(e).replace(/^Error:\s*/, ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="keyfield">
      <div className="row">
        <input
          type={visible ? 'text' : 'password'}
          aria-label={label}
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text').trim();
            if (!saveOnPaste || saved || busy || !LOOKS_LIKE_KEY.test(text)) return;
            e.preventDefault();
            setDraft(text);
            void run(() => onSave(text));
          }}
          placeholder={`Paste your ${label}`}
          autoComplete="off"
          spellCheck={false}
        />
        <button onClick={() => setVisible(!visible)} disabled={!draft}>
          {visible ? 'Hide' : 'Show'}
        </button>
        {changed && (
          <button className="primary" disabled={busy} onClick={() => void run(() => onSave(draft))}>
            Save
          </button>
        )}
      </div>
      <div className="row small">
        {saved && !changed && <span className="ok-text">✓ Saved</span>}
        {saved && !changed && onCheck && (
          <button className="link" disabled={busy} onClick={() => void run(onCheck)}>
            Check
          </button>
        )}
        {saved && onRemove && (
          <button className="link danger" disabled={busy} onClick={() => void run(onRemove)}>
            Remove
          </button>
        )}
        {busy && <span className="hint">Checking…</span>}
        {msg && <span className="hint">{msg}</span>}
      </div>
    </div>
  );
}

/** A local preview meter, so the operator can check the input before pressing Start. */function usePreviewLevel(deviceId: string | null, enabled: boolean): number {
  const [level, setLevel] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let cancelled = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        if (cancelled) return;
        ctx = new AudioContext();
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Float32Array(an.fftSize);
        const tick = () => {
          an.getFloatTimeDomainData(buf);
          let sq = 0;
          for (const x of buf) sq += x * x;
          setLevel(Math.min(1, Math.sqrt(sq / buf.length) * 4));
          raf.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setLevel(0);
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf.current);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
    };
  }, [deviceId, enabled]);
  return level;
}

