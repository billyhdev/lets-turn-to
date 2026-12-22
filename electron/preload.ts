// Narrow bridge between the windows and the main process. Saved keys cross it only when Settings asks (keys:get).

import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, UiCommand } from './state';
import type { Settings } from './settings';
import type { UsageSnapshot } from './usage';

const api = {
  onState(cb: (s: AppState) => void): () => void {
    const h = (_e: unknown, s: AppState) => cb(s);
    ipcRenderer.on('state', h);
    ipcRenderer.send('ready');
    return () => ipcRenderer.removeListener('state', h);
  },
  send(cmd: UiCommand): void {
    ipcRenderer.send('cmd', cmd);
  },
  audio(frame: ArrayBuffer, rms: number): void {
    ipcRenderer.send('audio', frame, rms);
  },
  onAudioControl(cb: (c: { action: 'start' | 'stop'; deviceId: string | null }) => void): void {
    ipcRenderer.on('audio-control', (_e, c) => cb(c));
  },
  getSettings: (): Promise<Settings & { hasKey: boolean; hasApiBibleKey: boolean }> => ipcRenderer.invoke('settings:get'),
  setSettings: (p: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:set', p),
  /** Opens the file dialog and copies the chosen picture into the app. Both null when cancelled. */
  chooseBackground: (): Promise<{ name: string | null; error: string | null }> => ipcRenderer.invoke('background:choose'),
  /** Saves the Deepgram key, then returns a message saying whether Deepgram accepts it. */
  setApiKey: (key: string): Promise<string> => ipcRenderer.invoke('settings:key', key),
  checkApiKey: (): Promise<string> => ipcRenderer.invoke('settings:checkKey'),
  getKeys: (): Promise<{ deepgram: string | null; apiBible: string | null }> => ipcRenderer.invoke('keys:get'),
  /** Resolves once any password prompt for the saved keys is over. At once when no keys are saved. */
  keysOpened: (): Promise<void> => ipcRenderer.invoke('keys:opened'),
  listDisplays: (): Promise<{ id: number; label: string; bounds: { x: number; y: number; width: number; height: number }; primary: boolean }[]> =>
    ipcRenderer.invoke('displays:list'),
  listTranslations: (): Promise<{ code: string; name: string; lang: 'en' | 'ko'; remote: boolean }[]> => ipcRenderer.invoke('translations:list'),
  /** Saves (or with null removes) the API.Bible key, then checks which translations it gives. */
  setApiBibleKey: (key: string | null): Promise<ApiBibleCheck> => ipcRenderer.invoke('apibible:setKey', key),
  checkApiBible: (): Promise<ApiBibleCheck> => ipcRenderer.invoke('apibible:check'),
  apiBibleCredits: (): Promise<{ code: string; name: string; copyright: string; info: string; publisherSite: string }[]> =>
    ipcRenderer.invoke('apibible:credits'),
  getUsage: (): Promise<UsageSnapshot> => ipcRenderer.invoke('usage:get'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('openExternal', url),
  onSettings(cb: (s: Settings) => void): void {
    ipcRenderer.on('settings', (_e, s) => cb(s));
  },
};

export type StvApi = typeof api;
export type ApiBibleCheck = { ok: boolean; found: string[]; missing: string[]; error?: string };

contextBridge.exposeInMainWorld('stv', api);
