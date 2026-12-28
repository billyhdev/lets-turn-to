import { describe, expect, it, vi } from 'vitest';
import { AutoUpdate, type UpdateInstaller } from './autoUpdate';

function setup(options: { installer?: boolean; settings?: { checkForUpdates: boolean; installUpdates: boolean } } = {}) {
  const pending: { resolve: () => void; reject: (e: Error) => void }[] = [];
  const installer = {
    download: vi.fn(() => new Promise<void>((resolve, reject) => pending.push({ resolve, reject }))),
    cancelDownload: vi.fn(() => pending.at(-1)?.reject(new Error('cancelled'))),
    installAndRestart: vi.fn(),
    setInstallOnQuit: vi.fn(),
  } satisfies UpdateInstaller;
  const state: { updateVersion?: string; updateReady?: boolean } = {};
  const find = vi.fn(async (): Promise<string | null> => '0.5.0');
  const updates = new AutoUpdate({
    find,
    settings: () => options.settings ?? { checkForUpdates: true, installUpdates: true },
    installer: options.installer === false ? null : installer,
    onChange: (p) => Object.assign(state, p),
  });
  const settle = () => new Promise((done) => setImmediate(done));
  return { updates, installer, state, find, settle, pending };
}

describe('AutoUpdate', () => {
  it('announces the version, downloads it, then says it is ready', async () => {
    const t = setup();
    void t.updates.check();
    await t.settle();
    expect(t.state).toEqual({ updateVersion: '0.5.0', updateReady: false });
    t.pending[0]!.resolve();
    await t.settle();
    expect(t.state.updateReady).toBe(true);
    t.updates.installNow();
    expect(t.installer.installAndRestart).toHaveBeenCalledOnce();
    await t.updates.check(); // the next day: still ready, not fetched twice
    expect(t.state.updateReady).toBe(true);
    expect(t.installer.download).toHaveBeenCalledOnce();
  });

  it('does not download while listening, and starts once listening stops', async () => {
    const t = setup();
    t.updates.setListening(true);
    await t.updates.check();
    expect(t.state.updateVersion).toBe('0.5.0');
    expect(t.installer.download).not.toHaveBeenCalled();
    t.updates.setListening(false);
    expect(t.installer.download).toHaveBeenCalledOnce();
  });

  it('drops a download when listening starts and tries again afterwards', async () => {
    const t = setup();
    void t.updates.check();
    await t.settle();
    t.updates.setListening(true);
    await t.settle();
    expect(t.installer.cancelDownload).toHaveBeenCalledOnce();
    expect(t.state.updateReady).toBe(false);
    t.updates.setListening(false);
    expect(t.installer.download).toHaveBeenCalledTimes(2);
  });

  it('never installs while listening', async () => {
    const t = setup();
    void t.updates.check();
    await t.settle();
    t.pending[0]!.resolve();
    await t.settle();
    t.updates.setListening(true);
    t.updates.installNow();
    expect(t.installer.installAndRestart).not.toHaveBeenCalled();
    t.updates.beforeQuit();
    expect(t.installer.setInstallOnQuit).toHaveBeenLastCalledWith(false);
    t.updates.setListening(false);
    t.updates.beforeQuit();
    expect(t.installer.setInstallOnQuit).toHaveBeenLastCalledWith(true);
  });

  it('only announces the version when installing is turned off or not possible', async () => {
    for (const t of [setup({ installer: false }), setup({ settings: { checkForUpdates: true, installUpdates: false } })]) {
      await t.updates.check();
      expect(t.state).toEqual({ updateVersion: '0.5.0', updateReady: false });
      expect(t.installer.download).not.toHaveBeenCalled();
    }
  });

  it('asks nothing when checking is turned off', async () => {
    const t = setup({ settings: { checkForUpdates: false, installUpdates: true } });
    await t.updates.check();
    expect(t.find).not.toHaveBeenCalled();
  });

  it('keeps the announcement when a download fails', async () => {
    const t = setup();
    void t.updates.check();
    await t.settle();
    t.pending[0]!.reject(new Error('offline'));
    await t.settle();
    expect(t.state).toEqual({ updateVersion: '0.5.0', updateReady: false });
  });
});
