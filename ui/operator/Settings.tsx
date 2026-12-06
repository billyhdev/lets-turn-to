// Settings: input device, output display, translations, mode, look, Deepgram key, test button.
// First run: key -> input (watch the meter) -> output display -> test -> Start.

import { useEffect, useRef, useState } from 'react';
import type { AppState, Settings } from '../shared/api';
import { listInputs } from './audio';

type Display = Awaited<ReturnType<typeof window.stv.listDisplays>>[number];
type Translation = Awaited<ReturnType<typeof window.stv.listTranslations>>[number];

export function SettingsPanel({ state, onClose }: { state: AppState; onClose: () => void }) {
  const [s, setS] = useState<(Settings & { hasKey: boolean }) | null>(null);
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
    setS({ ...next, hasKey: s.hasKey });
  };
  const english = translations.filter((t) => t.lang === 'en');
  const korean = translations.filter((t) => t.lang === 'ko');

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

        <fieldset>
          <legend>Translations</legend>
          <label>
            English
            <select
              value={state.translation}
              onChange={(e) => window.stv.send({ type: 'setTranslation', primary: e.target.value, secondary: state.secondary })}
            >
              {english.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Korean
            <select
              value={state.secondary ?? ''}
              onChange={(e) => window.stv.send({ type: 'setTranslation', primary: state.translation, secondary: e.target.value || null })}
            >
              <option value="">None</option>
              {korean.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </fieldset>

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
            Background
            <input type="color" value={s.background} onChange={(e) => void save({ background: e.target.value })} />
          </label>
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
            Emergency hide: <kbd>{s.emergencyShortcut.replace('CommandOrControl', '⌘')}</kbd>. Listening schedule:{' '}
            {s.schedule.map((x) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.day]} ${x.start}–${x.end}`).join(', ') || 'none'}. Changes
            to spoken phrases and the shortcut apply after restart.
          </p>
        </fieldset>
        <HideTimingSettings s={s} save={save} />
        {msg && <p className="hint">{msg}</p>}
      </div>
    </div>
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
        A verse stays on the projector until one of these happens: the pastor finishes reading it aloud, the backup timer runs out, someone
        says one of the hide phrases above, or the operator presses C or the emergency shortcut. A new verse also replaces the old one.
        Changes here apply to the next verse shown.
      </p>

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
