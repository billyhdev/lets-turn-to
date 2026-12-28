// Persistent settings in userData/settings.json. The Deepgram key is encrypted with safeStorage.

import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RemoteTranslation } from './apibible/remote';
import type { HideWith } from './hideKeys';
import type { HideTiming } from './readalong';
import { type VoiceCommands, normaliseCommands } from '../parser/shared/commands';

export type ServiceLanguage = 'en' | 'ko' | 'ko+en';

export type ScheduleSlot = { day: number; start: string; end: string }; // day 0 = Sunday, times "HH:MM"

export type Settings = {
  inputDeviceId: string | null;
  outputDisplay: { id: number; bounds: { x: number; y: number; width: number; height: number } } | null;
  translation: string;
  secondary: string | null;
  /** Translations on screen, top to bottom. Null until first changed: then [translation, secondary]. */
  displayTranslations: string[] | null;
  mode: 'auto' | 'ask';
  fontSize: number; // px at 1080p, starting size for auto-fit
  minFontSize: number;
  background: string; // CSS colour for the scrim
  scrimOpacity: number;
  /** The operator's own picture behind the verse: a file name in userData/backgrounds, or null for the colour. */
  backgroundImage: string | null;
  backgroundDim: number; // how much the picture is darkened, 0..1
  /** Old "hide" phrases; voiceCommands.hide replaces them once Voice commands are saved. */
  dismissPhrases: string[];
  /** Spoken commands, editable in Settings > Voice commands. Null until first changed: the defaults. */
  voiceCommands: VoiceCommands | null;
  /** Off by default: the verse stays until the clicker, the operator, the shortcut or a hide phrase removes it. */
  autoHide: boolean;
  // When the verse hides (seconds). See hideTimingFrom and the Settings panel for what each means.
  hideAfterReadingSeconds: number;
  hideTimerBaseSeconds: number;
  hideTimerPerWordSeconds: number;
  hideTimerMinSeconds: number;
  hideTimerMaxSeconds: number;
  fadeMs: number; // length of the fade in and out on the projector
  /** What hides the verse on the projector besides the emergency shortcut. See hideKeys.ts. */
  hideWith: HideWith;
  emergencyShortcut: string;
  silenceThreshold: number; // RMS 0..1; quieter audio is not sent to the speech service
  silenceStopMinutes: number;
  /** Stop listening after this many hours in one go, whatever the audio is. 0 = no limit. */
  maxSessionHours: number;
  /** For the usage display: dollars of Deepgram credit to start with, and the price of an audio hour. */
  deepgramCreditUsd: number;
  deepgramRatePerHour: number;
  /** When the API.Bible key's translations were last checked (ms since 1970). */
  apiBibleCheckedAt: number;
  schedule: ScheduleSlot[];
  scheduleEnabled: boolean; // off: the schedule never starts or stops listening
  openAtLogin: boolean;
  /** Ask GitHub once a day whether a newer version is out. */
  checkForUpdates: boolean;
  /** Windows: download a newer version, and install it when the app quits. */
  installUpdates: boolean;
  overlayWindowType: 'default' | 'panel'; // spike variant for full-screen layering
  numerals: boolean;
  /** Let Deepgram use the audio to improve its models. Off by default: every connection sends mip_opt_out=true. */
  shareAudioForTraining: boolean;
  endpointingMs: number;
  /**
   * What the speech service listens for: English, Korean, or a Korean sermon with a live English
   * interpreter on the same audio (two recognisers at once, so about twice the Deepgram cost).
   */
  serviceLanguage: ServiceLanguage;
  /** English and Korean versions found on the API.Bible key at the last check. The key itself is stored encrypted. */
  apiBibleTranslations: RemoteTranslation[];
  /** Which rules picked that list. An older number makes the app ask API.Bible again at startup. */
  apiBibleListVersion: number;
  /** Anonymous id for API.Bible usage reporting (FUMS). Random, not tied to any person. */
  fumsDeviceId: string | null;
  /** The tutorial opens by itself until it is finished or skipped, on a new install and on an update from before it existed. */
  tutorialSeen: boolean;
  /** The app version that last opened the saved keys. A different one may make macOS ask for the login password. */
  keysOpenedIn: string | null;
};

export const defaultSettings = (): Settings => ({
  inputDeviceId: null,
  outputDisplay: null,
  translation: 'WEB',
  secondary: 'KRV',
  displayTranslations: null,
  mode: 'auto',
  fontSize: 56,
  minFontSize: 32,
  background: '#000000',
  scrimOpacity: 0.8,
  backgroundImage: null,
  backgroundDim: 0.5,
  dismissPhrases: [],
  voiceCommands: null,
  autoHide: false,
  hideAfterReadingSeconds: 4,
  hideTimerBaseSeconds: 5,
  hideTimerPerWordSeconds: 0.5,
  hideTimerMinSeconds: 12,
  hideTimerMaxSeconds: 90,
  fadeMs: 250,
  hideWith: 'clicker',
  emergencyShortcut: 'CommandOrControl+Shift+H',
  silenceThreshold: 0.01,
  silenceStopMinutes: 15,
  maxSessionHours: 4,
  deepgramCreditUsd: 200,
  deepgramRatePerHour: 0.35,
  apiBibleCheckedAt: 0,
  schedule: [{ day: 0, start: '09:30', end: '12:30' }],
  scheduleEnabled: false,
  openAtLogin: true,
  checkForUpdates: true,
  installUpdates: false,
  overlayWindowType: 'default',
  numerals: false,
  shareAudioForTraining: false,
  endpointingMs: 300,
  serviceLanguage: 'en',
  apiBibleTranslations: [],
  apiBibleListVersion: 1,
  fumsDeviceId: null,
  tutorialSeen: false,
  keysOpenedIn: null,
});

type Stored = Settings & { deepgramKeyEnc?: string; apiBibleKeyEnc?: string };

const file = () => join(app.getPath('userData'), 'settings.json');
export const backgroundsDir = () => join(app.getPath('userData'), 'backgrounds');

function readStored(): Stored {
  try {
    if (existsSync(file())) return { ...defaultSettings(), ...(JSON.parse(readFileSync(file(), 'utf8')) as Partial<Stored>) };
  } catch {
    // fall through to defaults
  }
  return defaultSettings();
}

export function loadSettings(): Settings {
  const { deepgramKeyEnc: _omit, apiBibleKeyEnc: _omit2, ...s } = readStored();
  return s;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...readStored(), ...patch };
  writeFileSync(file(), JSON.stringify(next, null, 2));
  const { deepgramKeyEnc: _omit, apiBibleKeyEnc: _omit2, ...s } = next;
  return s;
}

export function hasApiKey(): boolean {
  return !!readStored().deepgramKeyEnc;
}

export function setApiKey(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this machine.');
  const enc = safeStorage.encryptString(key.trim()).toString('base64');
  writeFileSync(file(), JSON.stringify({ ...readStored(), deepgramKeyEnc: enc, keysOpenedIn: app.getVersion() }, null, 2));
}

export function getApiKey(): string | null {
  const enc = readStored().deepgramKeyEnc;
  if (!enc) return null;
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'));
  } catch {
    return null;
  }
}

export const HIDE_TIMING_KEYS = [
  'hideAfterReadingSeconds',
  'hideTimerBaseSeconds',
  'hideTimerPerWordSeconds',
  'hideTimerMinSeconds',
  'hideTimerMaxSeconds',
] as const satisfies readonly (keyof Settings)[];

/** Converts the Settings values (seconds) to controller timings (ms), ignoring blank or negative entries. */
export function hideTimingFrom(s: Settings): HideTiming {
  const d = defaultSettings();
  const sec = (k: (typeof HIDE_TIMING_KEYS)[number]) => {
    const v = s[k];
    return Math.round((Number.isFinite(v) && v >= 0 ? v : d[k]) * 1000);
  };
  const minMs = sec('hideTimerMinSeconds');
  return {
    readDoneHoldMs: sec('hideAfterReadingSeconds'),
    baseMs: sec('hideTimerBaseSeconds'),
    perWordMs: sec('hideTimerPerWordSeconds'),
    minMs,
    maxMs: Math.max(minMs, sec('hideTimerMaxSeconds')),
    autoHide: s.autoHide === true,
  };
}

// ---------------------------------------------------------------- API.Bible key (encrypted like the Deepgram key)

export function hasApiBibleKey(): boolean {
  return !!readStored().apiBibleKeyEnc;
}

/** Saves the key, or removes it when key is null or blank. */
export function setApiBibleKey(key: string | null): void {
  const stored = readStored();
  if (!key || !key.trim()) {
    delete stored.apiBibleKeyEnc;
  } else {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this machine.');
    stored.apiBibleKeyEnc = safeStorage.encryptString(key.trim()).toString('base64');
    stored.keysOpenedIn = app.getVersion();
  }
  writeFileSync(file(), JSON.stringify(stored, null, 2));
}

export function getApiBibleKey(): string | null {
  const enc = readStored().apiBibleKeyEnc;
  if (!enc) return null;
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'));
  } catch {
    return null;
  }
}

/** The on-screen translation order, from the newer list or the original English + Korean pair. */
export function displayTranslationsFrom(s: Settings): string[] {
  if (s.displayTranslations?.length) return s.displayTranslations;
  return [s.translation, s.secondary].filter((c): c is string => !!c);
}

/** The schedule slots in force: none when the schedule is switched off. */
export function activeSchedule(s: Settings): ScheduleSlot[] {
  return s.scheduleEnabled ? s.schedule : [];
}

/** The spoken commands in use: saved ones, else the defaults plus any old hide phrases. */
export function voiceCommandsFrom(s: Settings): VoiceCommands {
  if (s.voiceCommands) return normaliseCommands(s.voiceCommands);
  const d = normaliseCommands(null);
  return { ...d, hide: [...d.hide, ...s.dismissPhrases] };
}
