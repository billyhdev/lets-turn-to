// IPC between the windows and the main process, plus the listening session:
// speech engine lifecycle, silence gate, silence auto-stop and the schedule.

import { BrowserWindow, dialog, ipcMain, screen, shell } from 'electron';
import { type RemoteBibles, describeError } from './apibible/remote';
import { BACKGROUND_EXTENSIONS, importBackground, isBackgroundName, pruneBackgrounds } from './background';
import type { CompositeBible } from './bible/composite';
import type { Controller } from './controller';
import { DeepgramEngine } from './speech/deepgram';
import type { SpeechEngine } from './speech/engine';
import { en } from '../parser/en';
import {
  HIDE_TIMING_KEYS,
  backgroundsDir,
  displayTranslationsFrom,
  getApiKey,
  hasApiBibleKey,
  hasApiKey,
  hideTimingFrom,
  loadSettings,
  saveSettings,
  setApiBibleKey,
  setApiKey,
  type Settings,
} from './settings';
import type { HideKeys } from './hideKeys';
import type { UiCommand } from './state';

export type Session = {
  controller: Controller;
  bible: CompositeBible;
  remote: RemoteBibles;
  operator: () => BrowserWindow | null;
  overlay: () => BrowserWindow | null;
  rebuildOverlay: () => void;
  hideKeys: HideKeys;
};

const SCHEDULE_CHECK_MS = 30_000;

export function wireIpc(s: Session): void {
  const { controller } = s;
  let engine: SpeechEngine | null = null;
  let lastLoudAt = Date.now();
  let startedBySchedule = false;
  /** A manual Stop inside a schedule slot holds until that slot ends. */
  let stoppedInSlot = false;

  const audioControl = (action: 'start' | 'stop') => {
    s.operator()?.webContents.send('audio-control', { action, deviceId: loadSettings().inputDeviceId });
  };

  async function startListening(bySchedule = false): Promise<void> {
    if (engine) return;
    const key = getApiKey();
    if (!key) {
      controller.notice('Enter the Deepgram key in Settings before starting.');
      controller.patch({ engineStatus: 'error' });
      return;
    }
    const st = loadSettings();
    const e = new DeepgramEngine({ apiKey: key, numerals: st.numerals, endpointingMs: st.endpointingMs, shareAudioForTraining: st.shareAudioForTraining });
    engine = e;
    startedBySchedule = bySchedule;
    lastLoudAt = Date.now();
    e.on('status', (status) => controller.patch({ engineStatus: status }));
    e.on('transcript', (ev) => controller.onTranscript(ev));
    controller.patch({ listening: true });
    await e.start({ sampleRate: 16000, keyterms: en.keyterms });
    audioControl('start');
  }

  async function stopListening(): Promise<void> {
    audioControl('stop');
    const e = engine;
    engine = null;
    startedBySchedule = false;
    if (e) await e.stop(); // billing is per audio minute sent
    controller.resetTranscript();
    controller.patch({ listening: false, engineStatus: 'off', inputLevel: 0 });
  }

  ipcMain.on('ready', (ev) => ev.sender.send('state', controller.state));

  ipcMain.on('cmd', (_ev, cmd: UiCommand) => {
    switch (cmd.type) {
      case 'start':
        void startListening();
        break;
      case 'stop':
        if (inSchedule(loadSettings().schedule, new Date())) stoppedInSlot = true;
        void stopListening();
        break;
      case 'setMode':
        controller.setMode(cmd.mode);
        saveSettings({ mode: cmd.mode });
        break;
      case 'lookup':
        controller.lookup(cmd.text);
        break;
      case 'showRef':
        controller.showRef(cmd.ref);
        break;
      case 'show':
        controller.show();
        break;
      case 'dismiss':
        controller.dismiss();
        break;
      case 'next':
        controller.next();
        break;
      case 'previous':
        controller.previous();
        break;
      case 'blank':
        controller.blank();
        break;
      case 'clear':
        controller.clear();
        break;
      case 'showHistory':
        controller.showHistory(cmd.index);
        break;
      case 'setTranslations':
        controller.setTranslations(cmd.codes);
        saveSettings({ displayTranslations: cmd.codes });
        break;
      case 'testOutput':
        controller.lookup('john 3:16');
        break;
      case 'pages':
        controller.setPages(cmd.pages, cmd.pageStarts);
        break;
      case 'level':
        controller.patch({ inputLevel: cmd.level });
        break;
    }
  });

  // Audio frames: 100 ms of 16 kHz mono PCM. Quiet frames are not sent, to keep cost to actual speech.
  let levelTick = 0;
  ipcMain.on('audio', (_ev, frame: ArrayBuffer, rms: number) => {
    if (++levelTick % 2 === 0) controller.patch({ inputLevel: Math.min(1, rms * 4) });
    if (!engine) return;
    const st = loadSettingsCached();
    if (rms >= st.silenceThreshold) {
      lastLoudAt = Date.now();
      engine.pushAudio(new Int16Array(frame));
    } else if (Date.now() - lastLoudAt < 1500) {
      engine.pushAudio(new Int16Array(frame)); // keep short pauses so endpointing still works
    } else if (Date.now() - lastLoudAt > st.silenceStopMinutes * 60_000) {
      controller.notice(`Stopped listening after ${st.silenceStopMinutes} minutes of silence.`);
      if (inSchedule(loadSettings().schedule, new Date())) stoppedInSlot = true;
      void stopListening();
    }
  });

  ipcMain.handle('settings:get', () => ({ ...loadSettings(), hasKey: hasApiKey(), hasApiBibleKey: hasApiBibleKey() }));
  ipcMain.handle('settings:set', (_ev, patch: Partial<Settings>) => {
    if (patch.backgroundImage && !isBackgroundName(patch.backgroundImage)) patch.backgroundImage = null;
    const next = saveSettings(patch);
    cached = null;
    if ('backgroundImage' in patch) pruneBackgrounds(backgroundsDir(), next.backgroundImage);
    if ('outputDisplay' in patch || 'overlayWindowType' in patch) s.rebuildOverlay();
    if ('autoHide' in patch || HIDE_TIMING_KEYS.some((k) => k in patch)) s.controller.setHideTiming(hideTimingFrom(next));
    if ('hideWith' in patch || 'emergencyShortcut' in patch) s.hideKeys.configure(next.hideWith, next.emergencyShortcut);
    s.overlay()?.webContents.send('settings', next);
    return next;
  });
  // Copies the chosen picture in; it is used once Settings saves its name as backgroundImage.
  ipcMain.handle('background:choose', async (): Promise<{ name: string | null; error: string | null }> => {
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a background picture',
      buttonLabel: 'Use picture',
      properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: BACKGROUND_EXTENSIONS }],
    };
    const win = s.operator();
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const path = r.filePaths[0];
    if (r.canceled || !path) return { name: null, error: null };
    try {
      return { name: importBackground(path, backgroundsDir()), error: null };
    } catch (e) {
      return { name: null, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('settings:key', (_ev, key: string) => setApiKey(key));
  ipcMain.handle('displays:list', () =>
    screen.getAllDisplays().map((d) => ({
      id: d.id,
      label: d.label || `${d.bounds.width}×${d.bounds.height}`,
      bounds: d.bounds,
      primary: d.id === screen.getPrimaryDisplay().id,
    })),
  );
  ipcMain.handle('translations:list', () => s.bible.translations());

  // API.Bible: the key goes in encrypted and never comes back out; saved verses are cleared on any change.
  const checkApiBible = async (): Promise<{ ok: boolean; found: string[]; missing: string[]; error?: string }> => {
    try {
      const r = await s.remote.refresh();
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, found: s.remote.list().map((t) => t.code), missing: [], error: describeError(e) };
    } finally {
      controller.setTranslations(displayTranslationsFrom(loadSettings()));
    }
  };
  ipcMain.handle('apibible:setKey', async (_ev, key: string | null) => {
    setApiBibleKey(key);
    s.remote.clearCache();
    return checkApiBible();
  });
  ipcMain.handle('apibible:check', () => checkApiBible());
  ipcMain.handle('apibible:credits', () =>
    s.remote.list().map(({ code, name, copyright, info, publisherSite }) => ({ code, name, copyright, info, publisherSite })),
  );
  // Only these sites open in the browser (Powered by API.Bible, publisher links).
  const EXTERNAL = ['https://api.bible', 'https://www.biblica.com', 'https://www.tyndale.com', 'https://www.navpress.com'];
  ipcMain.handle('openExternal', (_ev, url: string) => {
    if (EXTERNAL.some((x) => url === x || url.startsWith(`${x}/`))) void shell.openExternal(url);
  });

  // Schedule: start inside a slot, stop when it ends (only if the schedule started it).
  setInterval(() => {
    const inSlot = inSchedule(loadSettings().schedule, new Date());
    if (!inSlot) stoppedInSlot = false;
    if (inSlot && !engine && !stoppedInSlot && hasApiKey()) void startListening(true);
    if (!inSlot && engine && startedBySchedule) void stopListening();
  }, SCHEDULE_CHECK_MS);
}

let cached: { at: number; s: Settings } | null = null;
function loadSettingsCached(): Settings {
  if (!cached || Date.now() - cached.at > 5000) cached = { at: Date.now(), s: loadSettings() };
  return cached.s;
}

export function inSchedule(slots: Settings['schedule'], now: Date): boolean {
  const mins = now.getHours() * 60 + now.getMinutes();
  const toMin = (t: string) => {
    const [h = 0, m = 0] = t.split(':').map(Number);
    return h * 60 + m;
  };
  return slots.some((x) => x.day === now.getDay() && mins >= toMin(x.start) && mins < toMin(x.end));
}
