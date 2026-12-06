// Narrow bridge between the windows and the main process. The API key never crosses it.

import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, UiCommand } from './state';
import type { Settings } from './settings';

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
  getSettings: (): Promise<Settings & { hasKey: boolean }> => ipcRenderer.invoke('settings:get'),
  setSettings: (p: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:set', p),
  setApiKey: (key: string): Promise<void> => ipcRenderer.invoke('settings:key', key),
  listDisplays: (): Promise<{ id: number; label: string; bounds: { x: number; y: number; width: number; height: number }; primary: boolean }[]> =>
    ipcRenderer.invoke('displays:list'),
  listTranslations: (): Promise<{ code: string; name: string; lang: 'en' | 'ko' }[]> => ipcRenderer.invoke('translations:list'),
  onSettings(cb: (s: Settings) => void): void {
    ipcRenderer.on('settings', (_e, s) => cb(s));
  },
};

export type StvApi = typeof api;

contextBridge.exposeInMainWorld('stv', api);
