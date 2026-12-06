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
