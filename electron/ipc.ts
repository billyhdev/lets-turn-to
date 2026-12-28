// IPC between the windows and the main process, plus the listening session:
// speech engine lifecycle, silence gate, silence auto-stop and the schedule.

import { BrowserWindow, dialog, ipcMain, screen, shell } from 'electron';
import { type RemoteBibles, describeError } from './apibible/remote';
import { BACKGROUND_EXTENSIONS, importBackground, isBackgroundName, pruneBackgrounds } from './background';
import { AudioWatch } from './audioWatch';
import type { CompositeBible } from './bible/composite';
import type { Controller } from './controller';
import { DeepgramEngine, checkKey, describeProblem } from './speech/deepgram';
import type { EngineProblem, EngineStatus, SpeechEngine } from './speech/engine';
import { en } from '../parser/en';
import { ko } from '../parser/ko';
import type { LanguagePack } from '../parser/shared/types';
import {
  HIDE_TIMING_KEYS,
  activeSchedule,
  backgroundsDir,
  displayTranslationsFrom,
  getApiBibleKey,
  getApiKey,
  hasApiBibleKey,
  hasApiKey,
  hideTimingFrom,
  loadSettings,
  saveSettings,
  setApiBibleKey,
  setApiKey,
  type ServiceLanguage,
  type Settings,
  voiceCommandsFrom,
} from './settings';
import type { HideKeys } from './hideKeys';
import type { UiCommand } from './state';
import type { AutoUpdate } from './autoUpdate';
import { RELEASES_PAGE } from './updates';
import { type UsageMeter } from './usage';

export type Session = {
  /** Settles once the saved keys have been opened, so the tutorial doesn't start under a password prompt. */
  keysOpened: Promise<void>;
  controller: Controller;
  bible: CompositeBible;
  remote: RemoteBibles;
  usage: UsageMeter;
  operator: () => BrowserWindow | null;
  overlay: () => BrowserWindow | null;
  rebuildOverlay: () => void;
  hideKeys: HideKeys;
  updates: Pick<AutoUpdate, 'checkNow' | 'install' | 'cancel' | 'restart'>;
};

const SCHEDULE_CHECK_MS = 30_000;
const AUDIO_CHECK_MS = 1_000;
const AUDIO_RETRY_MS = 10_000;
const INSTALL_GUIDE = 'https://letsturnto.com/install';
const AUDIO_LOST = 'The app has stopped hearing the microphone. Check that it is plugged in. The app keeps trying.';

/** One recogniser per language heard: the pastor's, and the interpreter's when there is one. */
export function streamsFor(lang: ServiceLanguage): { id: 'en' | 'ko'; pack: LanguagePack; deepgram: string }[] {
  const english = { id: 'en' as const, pack: en, deepgram: 'en-US' };
  const korean = { id: 'ko' as const, pack: ko, deepgram: 'ko' };
  if (lang === 'ko') return [korean];
  if (lang === 'ko+en') return [korean, english];
  return [english];
}

export function wireIpc(s: Session): { stopListening: () => void } {
  const { controller } = s;
  let engines: SpeechEngine[] = [];
  let lastLoudAt = Date.now();
  let startedBySchedule = false;
  let listeningSince = 0;
  const usageTimer = setInterval(() => s.usage.save(), 30_000);
  usageTimer.unref?.();
  const audioWatch = new AudioWatch(() => Date.now());
  let audioRetryAt = 0;
  /** A manual Stop inside a schedule slot holds until that slot ends. */
  let stoppedInSlot = false;

  const audioControl = (action: 'start' | 'stop') => {
    s.operator()?.webContents.send('audio-control', { action, deviceId: loadSettings().inputDeviceId });
  };

  /** Stops, and keeps the schedule from starting again in the same slot. */
  const stopForNow = (): Promise<void> => {
    if (inSchedule(activeSchedule(loadSettings()), new Date())) stoppedInSlot = true;
    return stopListening();
  };

  const onEngineProblem = (engine: SpeechEngine, p: EngineProblem): void => {
    if (!engines.includes(engine)) return; // from a session that has already ended
    const listenProblem = describeProblem(p.reason);
    if (p.fatal) void stopForNow().then(() => controller.patch({ listenProblem }));
    else controller.patch({ listenProblem });
  };

  async function startListening(bySchedule = false): Promise<void> {
    if (engines.length) return;
    const key = getApiKey();
    if (!key) {
      controller.patch({ keyProblem: hasApiKey() ? 'locked' : 'missing', listenProblem: null });
      return;
    }
    const st = loadSettings();
    const streams = streamsFor(st.serviceLanguage);
    controller.setStreams(streams.map(({ id, pack }) => ({ id, pack })));
    const statuses = new Map<string, EngineStatus>();
    const list = streams.map(({ id, pack, deepgram }) => {
      const e = new DeepgramEngine({ apiKey: key, numerals: st.numerals, endpointingMs: st.endpointingMs, language: deepgram, shareAudioForTraining: st.shareAudioForTraining });
      // With two recognisers, show the worse of the two states.
      e.on('status', (status) => {
        statuses.set(id, status);
        const engineStatus = worstStatus([...statuses.values()]);
        const allLive = statuses.size === streams.length && engineStatus === 'live';
        controller.patch(allLive && !audioWatch.isMissing ? { engineStatus, listenProblem: null } : { engineStatus });
      });
      e.on('problem', (p) => onEngineProblem(e, p));
      e.on('transcript', (ev) => controller.onTranscript(ev, id));
      return { e, keyterms: pack.keyterms };
    });
    engines = list.map((x) => x.e);
    startedBySchedule = bySchedule;
    lastLoudAt = Date.now();
    listeningSince = Date.now();
    audioWatch.reset();
    controller.patch({ listening: true, listenProblem: null, keyProblem: null });
    await Promise.all(list.map(({ e, keyterms }) => e.start({ sampleRate: 16000, keyterms })));
    audioControl('start');
  }

  async function stopListening(): Promise<void> {
    audioControl('stop');
    const list = engines;
    engines = [];
    startedBySchedule = false;
    audioWatch.reset();
    await Promise.all(list.map((e) => e.stop())); // billing is per audio minute sent
    s.usage.save();
    controller.resetTranscript();
    controller.patch({ listening: false, engineStatus: 'off', inputLevel: 0, listenProblem: null });
  }

  ipcMain.on('ready', (ev) => ev.sender.send('state', controller.state));

  ipcMain.on('cmd', (_ev, cmd: UiCommand) => {
    switch (cmd.type) {
      case 'start':
        void startListening();
        break;
      case 'stop':
        void stopForNow();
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
      case 'micFailed': {
        const listenProblem = `The microphone could not be opened (${cmd.message}). Check that it is plugged in and allowed, then press Start listening.`;
        // Audio that was working may come back, so keep trying. Otherwise listening never really began.
        if (audioWatch.isMissing) break;
        void stopForNow().then(() => controller.patch({ listenProblem }));
        break;
      }
      case 'dismissUpdate':
        controller.patch({ updateDismissed: true });
        break;
      case 'checkForUpdate':
        void s.updates.checkNow();
        break;
      case 'installUpdate':
        void s.updates.install();
        break;
      case 'cancelUpdate':
        s.updates.cancel();
        break;
      case 'restartToUpdate':
        s.updates.restart();
        break;
    }
  });

  // Audio frames: 100 ms of 16 kHz mono PCM. Quiet frames are not sent, to keep cost to actual speech.
  let levelTick = 0;
  ipcMain.on('audio', (_ev, frame: ArrayBuffer, rms: number) => {
    if (++levelTick % 2 === 0) controller.patch({ inputLevel: Math.min(1, rms * 4) });
    if (!engines.length) return;
    if (audioWatch.frame() === 'back') controller.patch({ listenProblem: null });
    const st = loadSettingsCached();
    // A session that runs too long is almost always one that was forgotten (music, a room left on).
    if (st.maxSessionHours > 0 && Date.now() - listeningSince > st.maxSessionHours * 3_600_000) {
      controller.notice(`Stopped listening after ${st.maxSessionHours} hours. Press Start to carry on.`);
      if (inSchedule(activeSchedule(loadSettings()), new Date())) stoppedInSlot = true;
      void stopListening();
      return;
    }
    const push = () => {
      const pcm = new Int16Array(frame);
      for (const e of engines) e.pushAudio(pcm); // the same audio to each language
      s.usage.addAudio((pcm.length / 16_000) * engines.length); // billed per recogniser
    };
    if (rms >= st.silenceThreshold) {
      lastLoudAt = Date.now();
      push();
    } else if (Date.now() - lastLoudAt < 1500) {
      push(); // keep short pauses so endpointing still works
    } else if (Date.now() - lastLoudAt > st.silenceStopMinutes * 60_000) {
      controller.notice(`Stopped listening after ${st.silenceStopMinutes} minutes of silence.`);
      if (inSchedule(activeSchedule(loadSettings()), new Date())) stoppedInSlot = true;
      void stopListening();
    }
  });

  ipcMain.handle('settings:get', () => ({ ...loadSettings(), voiceCommands: voiceCommandsFrom(loadSettings()), hasKey: hasApiKey(), hasApiBibleKey: hasApiBibleKey() }));
  ipcMain.handle('settings:set', (_ev, patch: Partial<Settings>) => {
    if (patch.backgroundImage && !isBackgroundName(patch.backgroundImage)) patch.backgroundImage = null;
    const next = saveSettings(patch);
    cached = null;
    if ('backgroundImage' in patch) pruneBackgrounds(backgroundsDir(), next.backgroundImage);
    if ('outputDisplay' in patch || 'overlayWindowType' in patch) s.rebuildOverlay();
    if ('autoHide' in patch || HIDE_TIMING_KEYS.some((k) => k in patch)) s.controller.setHideTiming(hideTimingFrom(next));
    if ('voiceCommands' in patch) s.controller.setCommands(voiceCommandsFrom(next));
    // A new service language applies at once: restart listening with the right recognisers.
    if ('serviceLanguage' in patch && engines.length) {
      const bySchedule = startedBySchedule;
      void stopListening().then(() => startListening(bySchedule));
    }
    if ('hideWith' in patch || 'emergencyShortcut' in patch) s.hideKeys.configure(next.hideWith, next.emergencyShortcut);
    s.overlay()?.webContents.send('settings', next);
    return { ...next, voiceCommands: voiceCommandsFrom(next) };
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
  // Saves the key, then says whether Deepgram accepts it.
  ipcMain.handle('settings:key', async (_ev, key: string): Promise<string> => {
    setApiKey(key);
    controller.patch({ keyProblem: null });
    return checkDeepgramKey();
  });
  ipcMain.handle('settings:checkKey', () => checkDeepgramKey());
  const checkDeepgramKey = async (): Promise<string> => {
    const result = await checkKey(getApiKey() ?? '', (input, init) => fetch(input, init));
    if (result === 'refused') return describeProblem('badKey');
    if (result === 'unknown') return 'Saved, but Deepgram could not be reached to check it.';
    if (!engines.length) controller.patch({ listenProblem: null });
    return 'Deepgram accepts this key.';
  };
  // Only the Settings window asks, to show saved keys masked with a Show button.
  ipcMain.handle('keys:get', () => ({ deepgram: getApiKey(), apiBible: getApiBibleKey() }));
  ipcMain.handle('displays:list', () =>
    screen.getAllDisplays().map((d) => ({
      id: d.id,
      label: d.label || `${d.bounds.width}×${d.bounds.height}`,
      bounds: d.bounds,
      primary: d.id === screen.getPrimaryDisplay().id,
    })),
  );
  ipcMain.handle('usage:get', () => s.usage.snapshot());
  ipcMain.handle('keys:opened', () => s.keysOpened);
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
  // Only these sites open in the browser (Powered by API.Bible, publisher links, our releases page and install guide).
  const EXTERNAL = ['https://api.bible', 'https://www.biblica.com', 'https://www.tyndale.com', 'https://www.navpress.com', RELEASES_PAGE, INSTALL_GUIDE];
  ipcMain.handle('openExternal', (_ev, url: string) => {
    if (EXTERNAL.some((x) => url === x || url.startsWith(`${x}/`))) void shell.openExternal(url);
  });

  // The control window captures the microphone. If its audio stops arriving, say so and try to restart it.
  setInterval(() => {
    if (!engines.length) return;
    if (audioWatch.check() === 'lost') {
      controller.patch({ listenProblem: AUDIO_LOST, inputLevel: 0 });
      audioRetryAt = 0;
    }
    if (audioWatch.isMissing && Date.now() >= audioRetryAt) {
      audioRetryAt = Date.now() + AUDIO_RETRY_MS;
      audioControl('start');
    }
  }, AUDIO_CHECK_MS);

  // Schedule: start inside a slot, stop when it ends (only if the schedule started it).
  setInterval(() => {
    const inSlot = inSchedule(activeSchedule(loadSettings()), new Date());
    if (!inSlot) stoppedInSlot = false;
    if (inSlot && !engines.length && !stoppedInSlot && hasApiKey()) void startListening(true);
    if (!inSlot && engines.length && startedBySchedule) void stopListening();
  }, SCHEDULE_CHECK_MS);

  return { stopListening: () => void stopForNow() };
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

const STATUS_RANK: EngineStatus[] = ['live', 'connecting', 'reconnecting', 'error'];
function worstStatus(list: EngineStatus[]): EngineStatus {
  return list.reduce((a, b) => (STATUS_RANK.indexOf(b) > STATUS_RANK.indexOf(a) ? b : a), 'live' as EngineStatus);
}
