// Downloads a new version on Windows and runs its installer, through electron-updater.
// The release must include latest.yml, which npm run dist:win writes: it holds the installer's checksum.

import { CancellationToken, autoUpdater } from 'electron-updater';
import type { UpdateInstaller } from './autoUpdate';

export function windowsInstaller(log: (message: string) => void): UpdateInstaller {
  const updater = autoUpdater; // creating it reads the app's own version, so only do this on Windows
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true; // must be on when the download ends; setInstallOnQuit decides at quit
  updater.disableWebInstaller = true;
  // electron-updater sends a random id that stays the same on this computer. We promise not to, so blank it.
  updater.requestHeaders = { 'x-user-staging-id': '0' };
  updater.logger = { info: () => {}, debug: () => {}, warn: (m) => log(String(m)), error: (m) => log(String(m)) };
  updater.on('error', () => {}); // logged above; without a listener an error would stop the app
  let token: CancellationToken | null = null;

  return {
    async download(version, onProgress) {
      const mine = new CancellationToken();
      token = mine;
      const report = (p: { percent: number }) => onProgress(p.percent);
      updater.on('download-progress', report);
      try {
        const found = await updater.checkForUpdates();
        if (!found?.isUpdateAvailable || found.updateInfo.version !== version) throw new Error(`No installer for ${version}`);
        if (mine.cancelled) throw new Error('Cancelled');
        await updater.downloadUpdate(mine);
      } finally {
        updater.off('download-progress', report);
        if (token === mine) token = null;
      }
    },
    cancelDownload: () => token?.cancel(),
    installAndRestart: () => updater.quitAndInstall(true, true),
    setInstallOnQuit: (on) => {
      updater.autoInstallOnAppQuit = on;
    },
  };
}
