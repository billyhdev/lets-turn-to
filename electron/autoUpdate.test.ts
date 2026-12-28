import { describe, expect, it, vi } from 'vitest';
import { AutoUpdate, reopensWindow, type UpdateInstaller } from './autoUpdate';
import { initialState, type UpdateState } from './state';
import type { UpdateCheck } from './updates';

const AUTOMATIC = { checkForUpdates: true, installUpdates: true };
const ASK_FIRST = { checkForUpdates: true, installUpdates: false };

function setup(options: { installer?: boolean; settings?: typeof AUTOMATIC } = {}) {
  const pending: { resolve: () => void; reject: (e: Error) => void; progress: (percent: number) => void }[] = [];
  const installer = {
    download: vi.fn(
      (_version: string, progress: (percent: number) => void) =>
        new Promise<void>((resolve, reject) => pending.push({ resolve, reject, progress })),
    ),
    cancelDownload: vi.fn(() => pending.at(-1)?.reject(new Error('cancelled'))),
    installAndRestart: vi.fn(),
    setInstallOnQuit: vi.fn(),
  } satisfies UpdateInstaller;
  const shown: UpdateState[] = [initialState().update];
  const find = vi.fn(async (): Promise<UpdateCheck> => ({ version: '0.5.0' }));
  const updates = new AutoUpdate({
    find,
    settings: () => options.settings ?? ASK_FIRST,
    installer: options.installer === false ? null : installer,
    onChange: (u) => shown.push(u),
  });
  const settle = () => new Promise((done) => setImmediate(done));
  const now = () => shown.at(-1)!;
  return { updates, installer, now, shown, find, settle, pending };
}

describe('AutoUpdate, asking first', () => {
  it('downloads only once the operator says so, shows progress, then offers the restart', async () => {
    const t = setup();
    await t.updates.check();
    expect(t.now()).toEqual({ phase: 'available', version: '0.5.0', percent: 0, canInstall: true });
    expect(t.installer.download).not.toHaveBeenCalled();
    void t.updates.install();
    expect(t.now().phase).toBe('downloading');
    t.pending[0]!.progress(41.7);
    expect(t.now()).toMatchObject({ phase: 'downloading', percent: 41 });
    const count = t.shown.length;
    t.pending[0]!.progress(41.9); // the same whole number: nothing new to show
    expect(t.shown).toHaveLength(count);
    t.pending[0]!.resolve();
    await t.settle();
    expect(t.now().phase).toBe('ready');
    expect(t.installer.installAndRestart).not.toHaveBeenCalled();
    t.updates.restart();
    expect(t.installer.installAndRestart).toHaveBeenCalledOnce();
  });

  it('does not install on quit: only "Quit and restart" does', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.pending[0]!.resolve();
    await t.settle();
    t.updates.beforeQuit();
    expect(t.installer.setInstallOnQuit).toHaveBeenLastCalledWith(false);
  });

  it('says when a download fails, and tries again when asked', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.pending[0]!.reject(new Error('offline'));
    await t.settle();
    expect(t.now().phase).toBe('downloadFailed');
    expect(t.installer.download).toHaveBeenCalledOnce();
    void t.updates.install();
    expect(t.now()).toMatchObject({ phase: 'downloading', percent: 0 });
    expect(t.installer.download).toHaveBeenCalledTimes(2);
  });

  it('goes back to the offer when the download is cancelled', async () => {
    for (const settings of [ASK_FIRST, AUTOMATIC]) {
      const t = setup({ settings });
      void t.updates.check();
      await t.settle();
      void t.updates.install();
      t.updates.cancel();
      await t.settle();
      expect(t.now().phase).toBe('available');
      expect(t.installer.download).toHaveBeenCalledOnce();
      void t.updates.install();
      expect(t.installer.download).toHaveBeenCalledTimes(2);
    }
  });

  it('starts again when asked again before the cancelled download has ended', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.updates.cancel();
    void t.updates.install();
    await t.settle();
    expect(t.now().phase).toBe('downloading');
    expect(t.installer.download).toHaveBeenCalledTimes(2);
  });

  it('waits while listening and carries on afterwards, without calling it a failure', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.updates.setListening(true);
    await t.settle();
    expect(t.now().phase).toBe('downloading');
    t.updates.setListening(false);
    expect(t.installer.download).toHaveBeenCalledTimes(2);
  });

  it('carries on when listening ends before the stopped download has', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.updates.setListening(true);
    t.updates.setListening(false);
    await t.settle();
    expect(t.now().phase).toBe('downloading');
    expect(t.installer.download).toHaveBeenCalledTimes(2);
  });

  it('offers a newer version instead of the one already downloaded', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.pending[0]!.resolve();
    await t.settle();
    t.find.mockResolvedValue({ version: '0.6.0' });
    await t.updates.check();
    expect(t.now()).toMatchObject({ phase: 'available', version: '0.6.0' });
    t.updates.restart();
    expect(t.installer.installAndRestart).not.toHaveBeenCalled();
  });

  it('only tells about the version where the app cannot install it', async () => {
    const t = setup({ installer: false, settings: AUTOMATIC });
    await t.updates.check();
    await t.updates.install();
    expect(t.now()).toMatchObject({ phase: 'available', canInstall: false });
  });
});

describe('AutoUpdate, checking by hand', () => {
  it('answers every time, also with the daily check turned off', async () => {
    const t = setup({ settings: { checkForUpdates: false, installUpdates: true } });
    t.find.mockResolvedValue('upToDate');
    const check = t.updates.checkNow();
    expect(t.now().phase).toBe('checking');
    await check;
    expect(t.now().phase).toBe('upToDate');
    t.find.mockResolvedValue('failed');
    await t.updates.checkNow();
    expect(t.now().phase).toBe('failed');
    t.find.mockResolvedValue({ version: '0.5.0' });
    await t.updates.checkNow();
    expect(t.now()).toMatchObject({ phase: 'available', version: '0.5.0' });
    expect(t.installer.download).not.toHaveBeenCalled();
  });

  it('keeps an update that is ready when the check cannot connect', async () => {
    const t = setup();
    await t.updates.check();
    void t.updates.install();
    t.pending[0]!.resolve();
    await t.settle();
    t.find.mockResolvedValue('failed');
    await t.updates.checkNow();
    expect(t.now().phase).toBe('ready');
  });

  it('stays quiet about the daily check when there is no news', async () => {
    const t = setup();
    for (const result of ['upToDate', 'failed'] as const) {
      t.find.mockResolvedValue(result);
      await t.updates.check();
    }
    expect(t.shown).toHaveLength(1);
  });
});

describe('AutoUpdate, updating automatically', () => {
  it('announces the version, downloads it, then says it is ready', async () => {
    const t = setup({ settings: AUTOMATIC });
    void t.updates.check();
    await t.settle();
    expect(t.now()).toMatchObject({ phase: 'available', version: '0.5.0' });
    t.pending[0]!.resolve();
    await t.settle();
    expect(t.now().phase).toBe('ready');
    t.updates.restart();
    expect(t.installer.installAndRestart).toHaveBeenCalledOnce();
    await t.updates.check(); // the next day: still ready, not fetched twice
    expect(t.now().phase).toBe('ready');
    expect(t.installer.download).toHaveBeenCalledOnce();
  });

  it('does not download while listening, and starts once listening stops', async () => {
    const t = setup({ settings: AUTOMATIC });
    t.updates.setListening(true);
    await t.updates.check();
    expect(t.now().version).toBe('0.5.0');
    expect(t.installer.download).not.toHaveBeenCalled();
    t.updates.setListening(false);
    expect(t.installer.download).toHaveBeenCalledOnce();
  });

  it('drops a download when listening starts and tries again afterwards', async () => {
    const t = setup({ settings: AUTOMATIC });
    void t.updates.check();
    await t.settle();
    t.updates.setListening(true);
    await t.settle();
    expect(t.installer.cancelDownload).toHaveBeenCalledOnce();
    expect(t.now().phase).toBe('available');
    t.updates.setListening(false);
    expect(t.installer.download).toHaveBeenCalledTimes(2);
  });

  it('never installs while listening', async () => {
    const t = setup({ settings: AUTOMATIC });
    void t.updates.check();
    await t.settle();
    t.pending[0]!.resolve();
    await t.settle();
    t.updates.setListening(true);
    t.updates.restart();
    expect(t.installer.installAndRestart).not.toHaveBeenCalled();
    t.updates.beforeQuit();
    expect(t.installer.setInstallOnQuit).toHaveBeenLastCalledWith(false);
    t.updates.setListening(false);
    t.updates.beforeQuit();
    expect(t.installer.setInstallOnQuit).toHaveBeenLastCalledWith(true);
  });

  it('asks nothing when checking is turned off', async () => {
    const t = setup({ settings: { checkForUpdates: false, installUpdates: true } });
    await t.updates.check();
    expect(t.find).not.toHaveBeenCalled();
  });

  it('keeps the announcement when a download fails', async () => {
    const t = setup({ settings: AUTOMATIC });
    void t.updates.check();
    await t.settle();
    t.pending[0]!.reject(new Error('offline'));
    await t.settle();
    expect(t.now()).toMatchObject({ phase: 'available', version: '0.5.0' });
  });
});

describe('a closed update window', () => {
  const at = (phase: UpdateState['phase'], version = '0.5.0'): UpdateState => ({ phase, version, percent: 0, canInstall: true });

  it('stays closed for the same version, also after another check', () => {
    expect(reopensWindow(at('available'), at('checking'))).toBe(false);
    expect(reopensWindow(at('checking'), at('available'))).toBe(false);
    expect(reopensWindow(at('ready'), at('ready'))).toBe(false);
    expect(reopensWindow(at('downloading'), at('downloading'))).toBe(false);
  });

  it('comes back when the download has ended, or for a newer version', () => {
    expect(reopensWindow(at('downloading'), at('ready'))).toBe(true);
    expect(reopensWindow(at('downloading'), at('downloadFailed'))).toBe(true);
    expect(reopensWindow(at('available'), at('available', '0.6.0'))).toBe(true);
  });
});
