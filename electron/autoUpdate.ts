// Decides when a new version is announced, downloaded and installed, so that an update never
// gets in the way of a service. Electron-free: the installer and the settings are passed in.

import type { UpdateState } from './state';
import type { UpdateCheck } from './updates';

/** Downloads and runs the installer for a new version. Only Windows has one so far (windowsInstaller.ts). */
export interface UpdateInstaller {
  /** Fetches this version, or keeps the copy already fetched. Rejects when it fails or is cancelled. */
  download(version: string, onProgress: (percent: number) => void): Promise<void>;
  cancelDownload(): void;
  /** Closes the app, installs without questions and opens the new version. */
  installAndRestart(): void;
  /** Whether a downloaded version is installed as the app quits. */
  setInstallOnQuit(on: boolean): void;
}

export interface AutoUpdateDeps {
  find(): Promise<UpdateCheck>;
  settings(): { checkForUpdates: boolean; installUpdates: boolean };
  /** Null where the app can't update itself: the operator is only told about the new version. */
  installer: UpdateInstaller | null;
  onChange(update: UpdateState): void;
}

/** Closing the update window is about one version, and lasts until the download they asked for has ended. */
export function reopensWindow(last: UpdateState, next: UpdateState): boolean {
  return next.version !== last.version || (last.phase === 'downloading' && next.phase !== 'downloading');
}

export class AutoUpdate {
  private found: string | null = null;
  private ready: string | null = null;
  /** The operator pressed "Install update" for the version found, so its progress is shown. */
  private asked = false;
  /** The version whose download the operator cancelled, so it isn't fetched again until they ask. */
  private declined: string | null = null;
  /** We stopped the download ourselves, which is not a failure to report. */
  private stopped = false;
  private percent = 0;
  private downloading = false;
  private listening = false;

  constructor(private readonly deps: AutoUpdateDeps) {}

  /** The daily check. It says nothing when there is no news or no connection. */
  async check(): Promise<void> {
    if (!this.deps.settings().checkForUpdates) return;
    const result = await this.deps.find();
    if (typeof result === 'object') await this.announce(result.version);
  }

  /** The operator pressed "Check for updates", so every outcome gets an answer. Works with the daily check off. */
  async checkNow(): Promise<void> {
    if (this.asked && this.downloading) return; // its progress is on screen
    this.show('checking');
    const result = await this.deps.find();
    if (typeof result === 'object') return this.announce(result.version);
    // A version already found stays on offer when a later check can't connect.
    if (this.found && result === 'failed') this.showFound();
    else this.show(result);
  }

  /** A download would compete with the live speech connection, so it stops while listening and resumes after. */
  setListening(listening: boolean): void {
    if (listening === this.listening) return;
    this.listening = listening;
    if (listening) this.stopDownload();
    else void this.download();
  }

  /** The operator pressed "Install update" or "Try again". */
  async install(): Promise<void> {
    if (!this.deps.installer || !this.found) return;
    this.asked = true;
    this.declined = null;
    this.showFound();
    await this.download();
  }

  /** The operator pressed "Cancel" during the download. */
  cancel(): void {
    if (!this.asked || this.ready === this.found) return;
    this.asked = false;
    this.declined = this.found;
    this.stopDownload();
    this.showFound();
  }

  /** The operator pressed "Quit and restart". */
  restart(): void {
    if (this.ready && this.ready === this.found && !this.listening) this.deps.installer?.installAndRestart();
  }

  /**
   * Quitting installs only for those who chose automatic updates; others press "Quit and restart".
   * Quitting while listening may be a quick restart during a service, so nothing is installed then.
   */
  beforeQuit(): void {
    this.deps.installer?.setInstallOnQuit(this.ready !== null && !this.listening && this.automatic());
  }

  private automatic(): boolean {
    const { checkForUpdates, installUpdates } = this.deps.settings();
    return checkForUpdates && installUpdates;
  }

  private stopDownload(): void {
    if (!this.downloading) return;
    this.stopped = true;
    this.deps.installer?.cancelDownload();
  }

  private async announce(version: string): Promise<void> {
    if (version !== this.found) this.asked = false;
    this.found = version;
    this.showFound();
    await this.download();
  }

  private showFound(): void {
    if (this.ready === this.found) this.show('ready');
    else this.show(this.asked ? 'downloading' : 'available');
  }

  private show(phase: UpdateState['phase']): void {
    this.deps.onChange({
      phase,
      version: this.found,
      percent: this.percent,
      canInstall: this.deps.installer !== null,
    });
  }

  private async download(): Promise<void> {
    const { installer } = this.deps;
    const version = this.found;
    if (!installer || !version) return;
    if (!this.asked && (!this.automatic() || this.declined === version)) return;
    if (this.listening || this.downloading || this.ready === version) return;
    this.downloading = true;
    this.stopped = false;
    this.percent = 0;
    let done = false;
    try {
      await installer.download(version, (percent) => {
        const whole = Math.floor(percent);
        if (whole === this.percent) return;
        this.percent = whole;
        if (this.asked && this.downloading) this.show('downloading');
      });
      done = true;
    } catch {
      // Cancelled, offline or refused.
    }
    this.downloading = false;
    if (done) {
      this.ready = version;
      this.showFound();
    } else if (!this.stopped) {
      if (this.asked) this.show('downloadFailed');
      this.asked = false;
      return; // tried again at the next check, or when they press "Try again"
    }
    // Listening may have ended before the stopped download had, or a newer version may be out.
    await this.download();
  }
}
