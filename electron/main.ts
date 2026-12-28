// Main process: windows, menu-bar presence, display handling, and wiring.
// All logic lives here or in modules it owns; the windows only capture audio and draw state.

import { BrowserWindow, Menu, Tray, app, dialog, globalShortcut, nativeImage, nativeTheme, protocol, safeStorage, screen } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RemoteBibles, describeError } from './apibible/remote';
import { AutoUpdate, reopensWindow } from './autoUpdate';
import { BACKGROUND_SCHEME, readBackground } from './background';
import { CompositeBible } from './bible/composite';
import { BibleStore } from './bible/store';
import { Controller } from './controller';
import { HideKeys } from './hideKeys';
import { en } from '../parser/en';
import { backgroundsDir, displayTranslationsFrom, getApiBibleKey, getApiKey, hasApiBibleKey, hasApiKey, hideTimingFrom, loadSettings, saveSettings, type Settings, voiceCommandsFrom } from './settings';
import { wireIpc, type Session } from './ipc';
import { UPDATE_CHECK_EVERY_MS, findUpdate } from './updates';
import { UsageMeter } from './usage';
import { windowsInstaller } from './windowsInstaller';

const APP_NAME = "Let's Turn To";
// The app was called Speech to Verse up to 0.2.0. Its settings folder, and the Mac keychain entry that
// unlocks the saved keys, are named after the app at startup. Changing this would lose both on update.
app.setName('speech-to-verse');

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const ROOT = app.getAppPath();

let operator: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
let tray: Tray | null = null;
let controllerRef: Controller | null = null;
let stopListening: () => void = () => {};
let quitting = false;
let beforeQuit: () => void = () => {};

const API_BIBLE_LIST_VERSION = 2; // 1: only NIV, NLT, MSG and KLB. 2: every English and Korean version on the key
const KEYS_AFTER_SHOW_MS = 1_000; // let the window draw first: the keychain prompt freezes it
const SHOW_ANYWAY_MS = 8_000; // a slow first launch still gets a window, in the app's own colour
const UPDATE_FIRST_CHECK_MS = 15_000; // let the app settle first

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
    title: APP_NAME,
    show: false, // shown once it has something to show, so nobody sees an empty white window
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#18181a' : '#f6f6f4', // --bg in ui/operator/styles.css
    // This window captures the microphone, so it must keep running at full speed while hidden.
    webPreferences: { preload: preload(), contextIsolation: true, sandbox: false, backgroundThrottling: false },
  });
  let shown = false;
  const showOnce = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
  };
  win.once('ready-to-show', showOnce);
  setTimeout(showOnce, SHOW_ANYWAY_MS);
  pageUrl(win, 'operator');
  win.on('close', (ev) => {
    if (quitting) return;
    ev.preventDefault(); // destroying the window would end listening without a word
    void closeOperator(win);
  });
  win.webContents.on('render-process-gone', () => {
    if (!quitting && !win.isDestroyed()) win.webContents.reload(); // ipc.ts then restarts the microphone
  });
  win.on('closed', () => (operator = null));
  return win;
}

/**
 * Opens the saved keys once the window is up, not when a service starts: macOS may ask for the login
 * password first, because it treats each unsigned version as a different app. Says so before it does.
 */
async function openSavedKeys(win: BrowserWindow): Promise<void> {
  if (!hasApiKey() && !hasApiBibleKey()) return;
  await new Promise((done) => setTimeout(done, KEYS_AFTER_SHOW_MS));
  if (process.platform === 'darwin' && app.isPackaged && loadSettings().keysOpenedIn !== app.getVersion()) {
    await dialog.showMessageBox(win, {
      type: 'info',
      message: 'Your Mac may ask for your password next',
      detail:
        'It protects the Deepgram and API.Bible keys you saved, and checks with you when the app is new or updated. Enter the password you use to log in to this Mac, then choose Always Allow. The app never sees your password.',
      buttons: ['Continue'],
    });
  }
  getApiKey();
  getApiBibleKey();
  saveSettings({ keysOpenedIn: app.getVersion() });
}

let askingToClose = false;

/** Hides the control window. While listening, asks first whether to stop. */
async function closeOperator(win: BrowserWindow): Promise<void> {
  if (!controllerRef?.state.listening) {
    win.hide();
    return;
  }
  if (askingToClose) return;
  askingToClose = true;
  const where = process.platform === 'darwin' ? 'menu bar' : 'taskbar tray';
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    message: 'Keep listening for verses?',
    detail: `The app can keep listening with this window closed. To open it again, use the ${APP_NAME} icon in the ${where}.`,
    buttons: ['Keep listening', 'Stop listening', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
  });
  askingToClose = false;
  if (response === 2 || win.isDestroyed()) return;
  if (response === 1) stopListening();
  win.hide();
}

function showOperator(): void {
  if (!operator) operator = createOperator();
  if (operator.isMinimized()) operator.restore();
  operator.show();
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

// Lets both windows show the chosen background picture; must be declared before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: BACKGROUND_SCHEME, privileges: { standard: true, secure: true } }]);

function serveBackgrounds(): void {
  protocol.handle(BACKGROUND_SCHEME, (req) => {
    const image = readBackground(backgroundsDir(), new URL(req.url).pathname.slice(1));
    return image ? new Response(new Uint8Array(image.bytes), { headers: { 'content-type': image.mime } }) : new Response(null, { status: 404 });
  });
}

function main(): void {
  app.setName(APP_NAME); // the old name has done its work by now; this one is what people see
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  );
  serveBackgrounds();
  if (process.platform === 'darwin') app.dock?.hide(); // menu-bar accessory: required to sit above another app's full-screen Space

  const dbPath = [join(ROOT, 'data', 'bible.sqlite'), join(process.resourcesPath ?? '', 'bible.sqlite')].find((p) => existsSync(p));
  if (!dbPath) throw new Error('bible.sqlite not found. Run "npm run db:build" first.');
  const local = new BibleStore(dbPath);
  const settings = loadSettings();
  let deviceId = settings.fumsDeviceId;
  if (!deviceId) {
    deviceId = randomUUID();
    saveSettings({ fumsDeviceId: deviceId });
  }
  const usageFile = join(app.getPath('userData'), 'usage.json');
  const usage = new UsageMeter({
    read: () => (existsSync(usageFile) ? readFileSync(usageFile, 'utf8') : null),
    write: (s) => writeFileSync(usageFile, s),
    now: () => Date.now(),
  });
  const cacheFile = join(app.getPath('userData'), 'apibible-cache.bin');
  const remote = new RemoteBibles({
    getKey: getApiBibleKey,
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    readCache: () => (existsSync(cacheFile) ? readFileSync(cacheFile, 'utf8') : null),
    writeCache: (data) => (data === null ? rmSync(cacheFile, { force: true }) : writeFileSync(cacheFile, data)),
    encrypt: (text) => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available');
      return safeStorage.encryptString(text).toString('base64');
    },
    decrypt: (blob) => safeStorage.decryptString(Buffer.from(blob, 'base64')),
    loadTranslations: () => (hasApiBibleKey() ? (loadSettings().apiBibleTranslations ?? []) : []),
    saveTranslations: (t) => void saveSettings({ apiBibleTranslations: t, apiBibleListVersion: API_BIBLE_LIST_VERSION }),
    deviceId,
    onRequest: () => usage.addApiCall(),
    log: (m) => console.warn(m),
  });
  const bible = new CompositeBible(local, remote);
  app.setLoginItemSettings({ openAtLogin: settings.openAtLogin });

  // FUMS: report each display of API.Bible text once, when it is actually on the projector.
  let reportedFor = -1;
  const reported = new Set<string>();
  const reportUsage = () => {
    const live = controller.state.live;
    if (!live || controller.state.blanked || live.texts.some((t) => t.loading)) return;
    if (live.shownAt !== reportedFor) {
      reportedFor = live.shownAt;
      reported.clear();
    }
    const fresh = live.texts.filter((t) => t.fumsToken && !reported.has(t.translation));
    for (const t of fresh) reported.add(t.translation);
    if (fresh.length) void remote.reportDisplay(fresh.map((t) => t.fumsToken!));
  };
  const broadcast = () => {
    for (const w of [operator, overlay]) if (w && !w.isDestroyed()) w.webContents.send('state', controller.state);
    updateTray();
    reportUsage();
    updates.setListening(controller.state.listening);
    hideKeys.sync(!!controller.state.live && !controller.state.blanked);
  };
  // A Mac app can only replace itself when it is signed with an Apple Developer ID, so Macs are only told.
  const updates = new AutoUpdate({
    find: () => findUpdate(app.getVersion(), (input, init) => fetch(input, init)),
    settings: loadSettings,
    installer: process.platform === 'win32' && app.isPackaged ? windowsInstaller((m) => console.warn(m)) : null,
    onChange: (update) => {
      const { update: last, updateDismissed } = controller.state;
      controller.patch({ update, updateDismissed: updateDismissed && !reopensWindow(last, update) });
    },
  });
  beforeQuit = () => updates.beforeQuit();
  // The clicker (by default) and the emergency shortcut hide the overlay instantly.
  const hideKeys = new HideKeys({
    shortcuts: globalShortcut,
    onHide: () => controller.clear(),
    onClicker: (d) => void (d === 'forward' ? controller.clickerForward() : controller.clickerBack()),
    onProblem: (m) => controller.notice(m),
  });
  const controller = new Controller({
    bible,
    pack: en,
    onState: broadcast,
    commands: voiceCommandsFrom(settings),
    hideTiming: hideTimingFrom(settings),
    onNeedRemote: (code, ref) => {
      remote.fetchPassage(code, ref).then(
        (r) => controller.fillRemote(code, ref, r),
        (e: unknown) => controller.fillRemote(code, ref, { error: describeError(e) }),
      );
    },
    initial: { mode: settings.mode, translations: displayTranslationsFrom(settings) },
  });
  // Check the key's translations at startup; the last known list is used until then.
  // Skipped when the list is less than a week old: each check costs several API.Bible requests.
  const checkedRecently = settings.apiBibleListVersion === API_BIBLE_LIST_VERSION && Date.now() - settings.apiBibleCheckedAt < 7 * 24 * 3600 * 1000 && remote.list().length > 0;
  const afterKeysOpen = () => {
    remote.openCache();
    if (checkedRecently || !getApiBibleKey()) return;
    remote.refresh().then(
      () => {
        saveSettings({ apiBibleCheckedAt: Date.now() });
        controller.setTranslations(displayTranslationsFrom(loadSettings()));
      },
      (e: unknown) => controller.notice(`API.Bible check failed: ${describeError(e)}. Using the translations found last time.`),
    );
  };
  if (app.runningUnderARM64Translation) {
    controller.notice('This is the Intel version of the app, but this Mac has Apple silicon. It works, but it opens slowly. For a faster start, download the Apple silicon version from letsturnto.com.');
  }
  controller.patch({ appVersion: app.getVersion() });
  controllerRef = controller;
  const firstWindow = createOperator();
  operator = firstWindow;
  const keysOpened = new Promise<void>((done) => firstWindow.once('show', () => void openSavedKeys(firstWindow).finally(done)));
  void keysOpened.then(afterKeysOpen);
  const session: Session = {
    keysOpened,
    controller,
    bible,
    remote,
    usage,
    operator: () => operator,
    overlay: () => overlay,
    rebuildOverlay,
    hideKeys,
    updates,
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

  rebuildOverlay();
  screen.on('display-added', rebuildOverlay);
  screen.on('display-removed', rebuildOverlay);
  screen.on('display-metrics-changed', rebuildOverlay);

  hideKeys.configure(settings.hideWith, settings.emergencyShortcut);

  // One-colour template image: macOS tints it for light and dark menu bars.
  const trayIcon = nativeImage.createFromPath(join(ROOT, 'assets', 'tray', 'iconTemplate.png'));
  trayIcon.setTemplateImage(true);
  tray = new Tray(trayIcon);
  if (process.platform === 'darwin') app.dock?.setIcon(nativeImage.createFromPath(join(ROOT, 'assets', 'icon.png')));
  updateTray();
  stopListening = wireIpc(session).stopListening;

  setTimeout(() => void updates.check(), UPDATE_FIRST_CHECK_MS);
  setInterval(() => void updates.check(), UPDATE_CHECK_EVERY_MS);
}

function updateTray(): void {
  if (!tray) return;
  const statusWords: Record<string, string> = { off: 'Off', connecting: 'Connecting', live: 'Listening', reconnecting: 'Reconnecting', error: 'Error' };
  const status = currentStatus();
  const problem = controllerRef?.state.listenProblem ?? controllerRef?.state.keyProblem ?? null;
  tray.setTitle(problem ? ' !' : status === 'live' ? ' ●' : status === 'off' ? '' : ' !'); // the logo, plus a dot while listening
  const words = problem ? 'Not hearing the sermon' : (statusWords[status] ?? status);
  tray.setToolTip(`${APP_NAME}: ${words}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Status: ${words}`, enabled: false },
      { label: 'Show control window', click: showOperator },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

function currentStatus(): string {
  return controllerRef?.state.engineStatus ?? 'off';
}

// A second copy would listen, and be billed, twice. Opening the app again shows the window instead.
if (app.requestSingleInstanceLock()) {
  app.whenReady().then(main);
  app.on('second-instance', showOperator);
  app.on('activate', () => {
    if (controllerRef) showOperator();
  });
} else app.quit();
app.on('before-quit', () => {
  quitting = true;
  beforeQuit();
});
app.on('window-all-closed', () => {
  // Stay in the menu bar; the overlay window keeps the app alive.
});
app.on('will-quit', () => globalShortcut.unregisterAll());
