// Main process: windows, menu-bar presence, display handling, and wiring.
// All logic lives here or in modules it owns; the windows only capture audio and draw state.

import { BrowserWindow, Menu, Tray, app, globalShortcut, nativeImage, screen } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BibleStore } from './bible/store';
import { Controller } from './controller';
import { en } from '../parser/en';
import { loadSettings, type Settings } from './settings';
import { wireIpc, type Session } from './ipc';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const ROOT = app.getAppPath();

let operator: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
let tray: Tray | null = null;
let controllerRef: Controller | null = null;

function pageUrl(win: BrowserWindow, page: 'operator' | 'output'): void {
  if (DEV_URL) void win.loadURL(`${DEV_URL}/${page}/index.html`);
  else void win.loadFile(join(ROOT, 'dist', page, 'index.html'));
}

const preload = () => join(ROOT, 'dist-electron', 'preload.cjs');

function createOperator(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 820,
    minHeight: 560,
    title: 'Speech to Verse',
    webPreferences: { preload: preload(), contextIsolation: true, sandbox: false },
  });
  pageUrl(win, 'operator');
  win.on('closed', () => (operator = null));
  return win;
}

/**
 * The transparent, click-through window above the slideshow.
 * These settings are what the overlay spike must prove on the church Mac.
 */
function createOverlay(bounds: Electron.Rectangle, s: Settings): BrowserWindow {
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    hasShadow: false,
    focusable: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    backgroundColor: '#00000000',
    ...(s.overlayWindowType === 'panel' && process.platform === 'darwin' ? { type: 'panel' } : {}),
    webPreferences: { preload: preload(), contextIsolation: true, sandbox: false, backgroundThrottling: false },
  });
  win.setIgnoreMouseEvents(true); // clicks and the clicker reach the slideshow underneath
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setBounds(bounds); // cover the menu-bar area too
  pageUrl(win, 'output');
  win.showInactive(); // never take focus from PowerPoint or the browser
  win.on('closed', () => (overlay = null));
  return win;
}

/** The stored display if it is still connected; the only display when there is one; otherwise null. */
function pickDisplay(s: Settings): Electron.Display | null {
  const all = screen.getAllDisplays();
  if (s.outputDisplay) return all.find((d) => d.id === s.outputDisplay!.id) ?? null;
  if (all.length === 1) return all[0]!; // development on a laptop
  return all.find((d) => d.id !== screen.getPrimaryDisplay().id) ?? null;
}

function main(): void {
  if (process.platform === 'darwin') app.dock?.hide(); // menu-bar accessory: required to sit above another app's full-screen Space

  const dbPath = [join(ROOT, 'data', 'bible.sqlite'), join(process.resourcesPath ?? '', 'bible.sqlite')].find((p) => existsSync(p));
  if (!dbPath) throw new Error('bible.sqlite not found. Run "npm run db:build" first.');
  const bible = new BibleStore(dbPath);
  const settings = loadSettings();
  app.setLoginItemSettings({ openAtLogin: settings.openAtLogin });

  const broadcast = () => {
    for (const w of [operator, overlay]) if (w && !w.isDestroyed()) w.webContents.send('state', controller.state);
    updateTray();
  };
  const controller = new Controller({
    bible,
    pack: en,
    onState: broadcast,
    dismissPhrases: settings.dismissPhrases,
    initial: { mode: settings.mode, translation: settings.translation, secondary: settings.secondary },
  });
  controllerRef = controller;
  // Fall back to the first English translation present if WEB has not been imported.
  const codes = bible.translations();
  if (!codes.some((t) => t.code === controller.state.translation)) {
    const firstEn = codes.find((t) => t.lang === 'en');
    if (firstEn) controller.state.translation = firstEn.code;
  }
  if (controller.state.secondary && !codes.some((t) => t.code === controller.state.secondary)) controller.state.secondary = null;

  const session: Session = {
    controller,
    bible,
    operator: () => operator,
    overlay: () => overlay,
    rebuildOverlay,
  };

  function rebuildOverlay(): void {
    const s = loadSettings();
    const d = pickDisplay(s);
    if (overlay && !overlay.isDestroyed()) overlay.destroy();
    overlay = null;
    if (!d) {
      // Do not guess: tell the operator and wait.
      controller.notice('The projector display is not connected. Choose it in Settings once it is plugged in.');
      controller.patch({ outputDisplayMissing: true });
      return;
    }
    overlay = createOverlay(d.bounds, s);
    controller.patch({ outputDisplayMissing: false });
  }

  operator = createOperator();
  rebuildOverlay();
  screen.on('display-added', rebuildOverlay);
  screen.on('display-removed', rebuildOverlay);
  screen.on('display-metrics-changed', rebuildOverlay);

  // The one manual control during a service: hide the overlay instantly.
  const shortcut = settings.emergencyShortcut;
  if (shortcut && !globalShortcut.register(shortcut, () => controller.clear())) {
    controller.notice(`Could not register the emergency shortcut ${shortcut}.`);
  }

  tray = new Tray(nativeImage.createEmpty());
  updateTray();
  wireIpc(session);
}

function updateTray(): void {
  if (!tray) return;
  const statusWords: Record<string, string> = { off: 'Off', connecting: 'Connecting', live: 'Listening', reconnecting: 'Reconnecting', error: 'Error' };
  const status = currentStatus();
  tray.setTitle(`✝ ${status === 'live' ? '●' : status === 'off' ? '○' : '!'}`);
  tray.setToolTip(`Speech to Verse: ${statusWords[status] ?? status}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Status: ${statusWords[status] ?? status}`, enabled: false },
      { label: 'Show control window', click: () => (operator ? operator.show() : (operator = createOperator())) },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

function currentStatus(): string {
  return controllerRef?.state.engineStatus ?? 'off';
}

app.whenReady().then(main);
app.on('window-all-closed', () => {
  // Stay in the menu bar; the overlay window keeps the app alive.
});
app.on('will-quit', () => globalShortcut.unregisterAll());
