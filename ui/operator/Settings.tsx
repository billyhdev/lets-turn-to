// Settings: input device, output display, translations, mode, look, Deepgram key, test button.
// First run: key -> input (watch the meter) -> output display -> test -> Start.

import { useEffect, useRef, useState } from 'react';
import type { AppState, Settings } from '../shared/api';
import { acceleratorFromKey, showAccelerator } from './accelerator';
import { listInputs } from './audio';
import { BackgroundPicture } from './BackgroundPicture';

type Display = Awaited<ReturnType<typeof window.stv.listDisplays>>[number];
type Translation = Awaited<ReturnType<typeof window.stv.listTranslations>>[number];

export function SettingsPanel({ state, onClose }: { state: AppState; onClose: () => void }) {
  const [s, setS] = useState<(Settings & { hasKey: boolean; hasApiBibleKey: boolean }) | null>(null);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [displays, setDisplays] = useState<Display[]>([]);
  const [translations, setTranslations] = useState<Translation[]>([]);
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState('');
  const level = usePreviewLevel(s?.inputDeviceId ?? null, !state.listening);

  useEffect(() => {
    void window.stv.getSettings().then(setS);
    void listInputs().then(setInputs);
    void window.stv.listDisplays().then(setDisplays);
    void window.stv.listTranslations().then(setTranslations);
  }, []);

  if (!s) return null;
  const save = async (p: Partial<Settings>) => {
    const next = await window.stv.setSettings(p);
    setS({ ...next, hasKey: s.hasKey, hasApiBibleKey: s.hasApiBibleKey });
  };

  return (
    <div className="modal" role="dialog" aria-label="Settings">
      <div className="sheet">
        <header>
          <h2>Settings</h2>
          <button onClick={onClose}>Done</button>
        </header>

        <fieldset>
          <legend>1. Deepgram key</legend>
          <p className="hint">{s.hasKey ? 'A key is saved. Enter a new one to replace it.' : 'Needed for listening. Manual lookup works without it.'}</p>
          <div className="row">
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste key" autoComplete="off" />
            <button
              disabled={!key.trim()}
              onClick={async () => {
                try {
                  await window.stv.setApiKey(key);
                  setKey('');
                  setS({ ...s, hasKey: true });
                  setMsg('Key saved.');
                } catch (e) {
                  setMsg(String(e));
                }
              }}
            >
              Save key
            </button>
          </div>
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
        </fieldset>

        <fieldset>
          <legend>2. Input</legend>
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
          <p className="hint">Speak into the microphone: the bar should move. Prefer a direct feed from the sound desk.</p>
        </fieldset>

        <fieldset>
          <legend>3. Projector display</legend>
          <select
            value={s.outputDisplay?.id ?? ''}
            onChange={(e) => {
              const d = displays.find((x) => String(x.id) === e.target.value);
              void save({ outputDisplay: d ? { id: d.id, bounds: d.bounds } : null });
            }}
          >
            <option value="">Automatic (the non-primary display)</option>
            {displays.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label} {d.primary ? '(main)' : ''}
              </option>
            ))}
          </select>
          <div className="row">
            <button onClick={() => window.stv.send({ type: 'testOutput' })}>4. Test: show John 3:16</button>
            <button onClick={() => window.stv.send({ type: 'clear' })}>Clear</button>
          </div>
        </fieldset>

        <ApiBibleSettings hasKey={s.hasApiBibleKey} onChanged={(hasKey) => {
          setS({ ...s, hasApiBibleKey: hasKey });
          void window.stv.listTranslations().then(setTranslations);
        }} />

        <OnScreenSettings state={state} translations={translations} />

        <fieldset>
          <legend>Look and behaviour</legend>
          <label>
            Default mode
            <select value={s.mode} onChange={(e) => void save({ mode: e.target.value as 'auto' | 'ask' })}>
              <option value="auto">Auto</option>
              <option value="ask">Ask</option>
            </select>
          </label>
          <label>
            Font size
            <input type="number" min={24} max={120} value={s.fontSize} onChange={(e) => void save({ fontSize: Number(e.target.value) })} />
          </label>
          <label>
            Background colour
            <input type="color" value={s.background} onChange={(e) => void save({ background: e.target.value })} />
          </label>
          <BackgroundPicture s={s} save={save} />
          <label>
            Spoken phrases that hide the verse (one per line)
            <textarea
              rows={2}
              defaultValue={s.dismissPhrases.join('\n')}
              onBlur={(e) => void save({ dismissPhrases: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) })}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={s.openAtLogin} onChange={(e) => void save({ openAtLogin: e.target.checked })} />
            Start at login
          </label>
          <label>
            Overlay window type (spike)
            <select value={s.overlayWindowType} onChange={(e) => void save({ overlayWindowType: e.target.value as 'default' | 'panel' })}>
              <option value="default">Default</option>
              <option value="panel">macOS panel</option>
            </select>
          </label>
          <p className="hint">
            Listening schedule:{' '}
            {s.schedule.map((x) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.day]} ${x.start}–${x.end}`).join(', ') || 'none'}. Changes
            to spoken phrases apply after restart.
          </p>
        </fieldset>
        <HideKeySettings s={s} save={save} />
        <HideTimingSettings s={s} save={save} />
        {msg && <p className="hint">{msg}</p>}
      </div>
    </div>
  );
}

const HIDE_WITH_LABELS: Record<Settings['hideWith'], string> = {
  clicker: 'Clicker: Page Down or Page Up (most clickers)',
  clickerArrows: 'Clicker that sends arrow keys: Page Down, Page Up or any arrow key',
  shortcut: 'Only the keyboard shortcut below',
};

function HideKeySettings({ s, save }: { s: Settings; save: (p: Partial<Settings>) => Promise<void> }) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState('');
  return (
    <fieldset>
      <legend>Hide the verse with a clicker or key</legend>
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
    </fieldset>
  );
}

/** A local preview meter, so the operator can check the input before pressing Start. */
function usePreviewLevel(deviceId: string | null, enabled: boolean): number {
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

type TimingKey =
  | 'hideAfterReadingSeconds'
  | 'hideTimerBaseSeconds'
  | 'hideTimerPerWordSeconds'
  | 'hideTimerMinSeconds'
  | 'hideTimerMaxSeconds'
  | 'fadeMs';

const TIMING_DEFAULTS: Record<TimingKey, number> = {
  hideAfterReadingSeconds: 4,
  hideTimerBaseSeconds: 5,
  hideTimerPerWordSeconds: 0.5,
  hideTimerMinSeconds: 12,
  hideTimerMaxSeconds: 90,
  fadeMs: 250,
};

/** The fallback timer for a passage of n words, in seconds, using the current settings. */
function fallbackSeconds(s: Settings, words: number): number {
  const max = Math.max(s.hideTimerMinSeconds, s.hideTimerMaxSeconds);
  return Math.min(max, Math.max(s.hideTimerMinSeconds, s.hideTimerBaseSeconds + s.hideTimerPerWordSeconds * words));
}

function HideTimingSettings({ s, save }: { s: Settings; save: (p: Partial<Settings>) => Promise<void> }) {
  const field = (key: TimingKey, label: string, unit: string, step: number, help: string) => (
    <label key={key}>
      <span>
        {label}{' '}
        <input
          type="number"
          min={0}
          step={step}
          style={{ width: 80 }}
          value={Number.isFinite(s[key]) ? s[key] : TIMING_DEFAULTS[key]}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (e.target.value !== '' && Number.isFinite(v) && v >= 0) void save({ [key]: v });
          }}
        />{' '}
        {unit} <span className="hint">(default {TIMING_DEFAULTS[key]})</span>
      </span>
      <span className="hint">{help}</span>
    </label>
  );
  const short = fallbackSeconds(s, 10);
  const john = fallbackSeconds(s, 25);
  const long = fallbackSeconds(s, 120);
  const fmt = (x: number) => `${Math.round(x * 10) / 10} s`;
  const maxBelowMin = s.hideTimerMaxSeconds < s.hideTimerMinSeconds;

  return (
    <fieldset>
      <legend>When the verse disappears</legend>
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
          {field(
            'hideAfterReadingSeconds',
            'Stay on after the reading ends',
            'seconds',
            0.5,
            'The app listens to the pastor read the verse. When it hears the last few words, it waits this long, then hides the verse. Raise it to give the congregation more time to finish reading.',
          )}

          <p className="hint">
            <strong>Backup timer.</strong> If the app never hears the verse being read (the pastor paraphrases, or reads from a different
            translation), the verse hides on its own after a time based on its length: <em>starting time + time per word × number of words</em>,
            kept between the shortest and longest times below. Each time the pastor reads further, or the operator turns a page, the timer
            starts over.
          </p>
          {field('hideTimerBaseSeconds', 'Starting time', 'seconds', 1, 'Time every verse gets, whatever its length.')}
          {field(
            'hideTimerPerWordSeconds',
            'Time per word',
            'seconds',
            0.1,
            'Extra time for each word on the card, so longer passages stay up longer. Only the English text is counted.',
          )}
          {field('hideTimerMinSeconds', 'Shortest time', 'seconds', 1, 'Even a very short verse stays up at least this long.')}
          {field('hideTimerMaxSeconds', 'Longest time', 'seconds', 5, 'Even a very long passage hides after this long if no reading is heard.')}
          {maxBelowMin && <p className="hint">Longest time is below shortest time, so the shortest time is used for every verse.</p>}
          <p className="hint">
            With these settings the backup timer gives a 10-word verse {fmt(short)}, John 3:16 (about 25 words) {fmt(john)}, and a 120-word
            passage {fmt(long)}.
          </p>
        </>
      )}

      {field(
        'fadeMs',
        'Fade length',
        'milliseconds',
        50,
        'How long the verse takes to fade in and fade out on the projector. 1000 milliseconds is one second; 0 makes it appear and disappear instantly.',
      )}

      <div className="row">
        <button onClick={() => void save({ ...TIMING_DEFAULTS })}>Reset these to defaults</button>
      </div>
    </fieldset>
  );
}

type Credit = Awaited<ReturnType<typeof window.stv.apiBibleCredits>>[number];

/** API.Bible key, which translations it gives, the required credit link and the full notices. */
function ApiBibleSettings({ hasKey, onChanged }: { hasKey: boolean; onChanged: (hasKey: boolean) => void }) {
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [credits, setCredits] = useState<Credit[]>([]);
  const [showCredits, setShowCredits] = useState(false);

  const loadCredits = () => void window.stv.apiBibleCredits().then(setCredits);
  useEffect(loadCredits, []);

  const report = (r: Awaited<ReturnType<typeof window.stv.checkApiBible>>) => {
    if (!r.ok) setStatus(`Problem: ${r.error}.`);
    else if (!r.found.length) setStatus('The key works, but it does not include NIV, NLT or MSG.');
    else setStatus(`Available: ${r.found.join(', ')}.${r.missing.length ? ` Not on this key: ${r.missing.join(', ')}.` : ''}`);
    loadCredits();
  };
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset>
      <legend>API.Bible (NIV, NLT, The Message)</legend>
      <p className="hint">
        These translations are copyrighted, so they are not stored in the app. Each verse is fetched from API.Bible when it is shown, which
        needs the internet. Fetched verses are kept encrypted on this Mac for at most 30 days, and are deleted if the key is removed or
        stops including that translation. Each time one of these verses is shown, an anonymous usage count is sent to API.Bible, as its
        terms require. At most 25 verses can be shown at a time.
      </p>
      <p className="hint">{hasKey ? 'A key is saved. Enter a new one to replace it.' : 'Paste your API.Bible key to turn these on.'}</p>
      <div className="row">
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste API.Bible key" autoComplete="off" />
        <button
          disabled={!key.trim() || busy}
          onClick={() =>
            void run(async () => {
              const r = await window.stv.setApiBibleKey(key);
              setKey('');
              onChanged(true);
              report(r);
            })
          }
        >
          Save key
        </button>
        {hasKey && (
          <>
            <button disabled={busy} onClick={() => void run(async () => report(await window.stv.checkApiBible()))}>
              Check again
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await window.stv.setApiBibleKey(null);
                  onChanged(false);
                  setStatus('Key removed and saved verses deleted.');
                  loadCredits();
                })
              }
            >
              Remove key
            </button>
          </>
        )}
      </div>
      {busy && <p className="hint">Checking with API.Bible…</p>}
      {status && <p className="hint">{status}</p>}
      <p>
        <a
          href="https://api.bible"
          onClick={(e) => {
            e.preventDefault();
            void window.stv.openExternal('https://api.bible');
          }}
        >
          Powered by API.Bible
        </a>
      </p>
      {credits.length > 0 && (
        <div>
          <button onClick={() => setShowCredits(!showCredits)}>{showCredits ? 'Hide' : 'Show'} copyright notices</button>
          {showCredits && (
            <div className="credits">
              {credits.map((c) => (
                <div key={c.code}>
                  <h3>
                    {c.code}: {c.name}
                  </h3>
                  {c.copyright && <p className="hint">{c.copyright}</p>}
                  {c.info && <p className="hint">{c.info}</p>}
                  <p className="hint">{c.publisherSite}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** Which translations appear on the projector, and in what order (top to bottom). */
function OnScreenSettings({ state, translations }: { state: AppState; translations: Translation[] }) {
  const shown = state.translations.filter((c) => translations.some((t) => t.code === c));
  const hidden = translations.filter((t) => !shown.includes(t.code));
  const byCode = new Map(translations.map((t) => [t.code, t]));
  const set = (codes: string[]) => window.stv.send({ type: 'setTranslations', codes });
  const move = (i: number, d: -1 | 1) => {
    const next = [...shown];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    set(next);
  };
  const lang = (t?: Translation) => (t ? `${t.lang === 'ko' ? 'Korean' : 'English'}${t.remote ? ', API.Bible' : ''}` : '');

  return (
    <fieldset>
      <legend>On screen</legend>
      <p className="hint">
        Tick each translation to show on the projector. They appear top to bottom in this order; use the arrows to move one up or down.
        The first one decides whether a verse can be shown: if it has no text for that verse, nothing is shown. A translation lower down
        that lacks the verse is just left off. While the pastor reads, the app follows the first English translation in the list.
      </p>
      <ol className="order">
        {shown.map((code, i) => (
          <li key={code}>
            <label className="check">
              <input type="checkbox" checked disabled={shown.length === 1} onChange={() => set(shown.filter((c) => c !== code))} />
              {byCode.get(code)?.name ?? code} <span className="hint">({lang(byCode.get(code))})</span>
            </label>
            <button aria-label={`Move ${code} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button aria-label={`Move ${code} down`} disabled={i === shown.length - 1} onClick={() => move(i, 1)}>
              ↓
            </button>
          </li>
        ))}
      </ol>
      {hidden.length > 0 && (
        <>
          <p className="hint">Not shown:</p>
          <ul className="order">
            {hidden.map((t) => (
              <li key={t.code}>
                <label className="check">
                  <input type="checkbox" checked={false} onChange={() => set([...shown, t.code])} />
                  {t.name} <span className="hint">({lang(t)})</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
