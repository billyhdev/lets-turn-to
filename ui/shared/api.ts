// Types for the bridge exposed by electron/preload.ts.
import type { StvApi } from '../../electron/preload';
export type { AppState, Card, UiCommand } from '../../electron/state';
export type { Settings } from '../../electron/settings';

declare global {
  interface Window {
    stv: StvApi;
  }
}

export const stv = (): StvApi => window.stv;
