// Persistent settings in userData/settings.json. The Deepgram key is encrypted with safeStorage.

import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type ScheduleSlot = { day: number; start: string; end: string }; // day 0 = Sunday, times "HH:MM"

export type Settings = {
  inputDeviceId: string | null;
  outputDisplay: { id: number; bounds: { x: number; y: number; width: number; height: number } } | null;
  translation: string;
  secondary: string | null;
  mode: 'auto' | 'ask';
  fontSize: number; // px at 1080p, starting size for auto-fit
  minFontSize: number;
  background: string; // CSS colour for the scrim
  scrimOpacity: number;
  dismissPhrases: string[];
  emergencyShortcut: string;
  silenceThreshold: number; // RMS 0..1; quieter audio is not sent to the speech service
  silenceStopMinutes: number;
  schedule: ScheduleSlot[];
  openAtLogin: boolean;
  overlayWindowType: 'default' | 'panel'; // spike variant for full-screen layering
  numerals: boolean;
  endpointingMs: number;
};

export const defaultSettings = (): Settings => ({
  inputDeviceId: null,
  outputDisplay: null,
  translation: 'WEB',
  secondary: 'KRV',
  mode: 'auto',
  fontSize: 56,
  minFontSize: 32,
  background: '#000000',
  scrimOpacity: 0.8,
  dismissPhrases: [],
  emergencyShortcut: 'CommandOrControl+Shift+H',
  silenceThreshold: 0.01,
  silenceStopMinutes: 15,
  schedule: [{ day: 0, start: '09:30', end: '12:30' }],
  openAtLogin: true,
  overlayWindowType: 'default',
  numerals: false,
  endpointingMs: 300,
});

type Stored = Settings & { deepgramKeyEnc?: string };

const file = () => join(app.getPath('userData'), 'settings.json');

function readStored(): Stored {
  try {
    if (existsSync(file())) return { ...defaultSettings(), ...(JSON.parse(readFileSync(file(), 'utf8')) as Partial<Stored>) };
  } catch {
    // fall through to defaults
  }
  return defaultSettings();
}

export function loadSettings(): Settings {
  const { deepgramKeyEnc: _omit, ...s } = readStored();
  return s;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...readStored(), ...patch };
  writeFileSync(file(), JSON.stringify(next, null, 2));
  const { deepgramKeyEnc: _omit, ...s } = next;
  return s;
}

export function hasApiKey(): boolean {
  return !!readStored().deepgramKeyEnc;
}

export function setApiKey(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this machine.');
  const enc = safeStorage.encryptString(key.trim()).toString('base64');
  writeFileSync(file(), JSON.stringify({ ...readStored(), deepgramKeyEnc: enc }, null, 2));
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
