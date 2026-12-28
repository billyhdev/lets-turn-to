// Decides when a new version is announced, downloaded and installed, so that an update never
// gets in the way of a service. Electron-free: the installer and the settings are passed in.

/** Downloads and runs the installer for a new version. Only Windows has one so far (windowsInstaller.ts). */
export interface UpdateInstaller {
  /** Fetches this version, or keeps the copy already fetched. Rejects when it fails or is cancelled. */
  download(version: string): Promise<void>;
  cancelDownload(): void;
  /** Closes the app, installs without questions and opens the new version. */
  installAndRestart(): void;
  /** Whether a downloaded version is installed as the app quits. */
  setInstallOnQuit(on: boolean): void;
}

export interface AutoUpdateDeps {
  /** The newer version, or null. */
  find(): Promise<string | null>;
  settings(): { checkForUpdates: boolean; installUpdates: boolean };
  /** Null where the app can't update itself: the operator is only told about the new version. */
  installer: UpdateInstaller | null;
  onChange(patch: { updateVersion?: string; updateReady?: boolean }): void;
}

export class AutoUpdate {
  private found: string | null = null;
  private ready: string | null = null;
  private downloading = false;
  private listening = false;

  constructor(private readonly deps: AutoUpdateDeps) {}

  async check(): Promise<void> {
    if (!this.deps.settings().checkForUpdates) return;
    const version = await this.deps.find();
    if (!version) return;
    this.found = version;
    this.deps.onChange({ updateVersion: version, updateReady: this.ready === version });
    await this.download();
  }

  /** A download would compete with the live speech connection, so it stops while listening and resumes after. */
  setListening(listening: boolean): void {
    if (listening === this.listening) return;
    this.listening = listening;
    if (listening) {
      if (this.downloading) this.deps.installer?.cancelDownload();
    } else void this.download();
  }

  /** The operator pressed "Restart and update". */
  installNow(): void {
    if (this.ready && !this.listening) this.deps.installer?.installAndRestart();
  }

  /** Quitting while listening may be a quick restart during a service, so nothing is installed then. */
  beforeQuit(): void {
    const { checkForUpdates, installUpdates } = this.deps.settings();
    this.deps.installer?.setInstallOnQuit(this.ready !== null && !this.listening && checkForUpdates && installUpdates);
  }

  private async download(): Promise<void> {
    const { installer } = this.deps;
    const version = this.found;
    const { checkForUpdates, installUpdates } = this.deps.settings();
    if (!installer || !version || !checkForUpdates || !installUpdates) return;
    if (this.listening || this.downloading || this.ready === version) return;
    this.downloading = true;
    let done = false;
    try {
      await installer.download(version);
      done = true;
    } catch {
      // Cancelled, offline or refused. The notice still links to the download page; try again later.
    }
    this.downloading = false;
    if (done) {
      this.ready = version;
      this.deps.onChange({ updateReady: true });
    }
  }
}
