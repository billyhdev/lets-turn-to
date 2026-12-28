// The update window at the bottom right of the control window, and the Updates tab in Settings.
// Both show the same update, so one closed with "Later" can still be installed from Settings.

import type { AppState, Settings } from '../shared/api';
import { RELEASES } from './links';

const send = (cmd: Parameters<typeof window.stv.send>[0]) => window.stv.send(cmd);
const ON_WINDOWS = navigator.userAgent.includes('Windows');

/** Never during a service: main doesn't download or install while listening either. */
export function UpdateWindow({ state }: { state: AppState }) {
  const { phase, version } = state.update;
  const hasNews = phase === 'available' || phase === 'downloading' || phase === 'downloadFailed' || phase === 'ready';
  if (!hasNews || !version || state.updateDismissed || state.listening) return null;
  const close = () => send({ type: 'dismissUpdate' });
  return (
    <aside className="update-window" role="dialog" aria-label="App update">
      <button className="close" aria-label="Close" title="Close" onClick={close}>
        ×
      </button>
      <UpdateSteps state={state} onLater={close} />
    </aside>
  );
}

/** What is happening with the new version, and the buttons for the next step. */
function UpdateSteps({ state, onLater }: { state: AppState; onLater?: () => void }) {
  const { phase, version, percent, canInstall } = state.update;
  const later = onLater && <button onClick={onLater}>Later</button>;
  const releases = (label: string) => <button onClick={() => void window.stv.openExternal(RELEASES)}>{label}</button>;
  switch (phase) {
    case 'available':
      return (
        <>
          <h3>Version {version} is available</h3>
          <p>{canInstall ? 'You can keep using the app while it downloads.' : 'Download it from our website, then open it to replace this version.'}</p>
          <div className="row">
            {canInstall ? (
              <button className="primary" disabled={state.listening} onClick={() => send({ type: 'installUpdate' })}>
                Install update
              </button>
            ) : (
              <button className="primary" onClick={() => void window.stv.openExternal(RELEASES)}>
                Go to download page
              </button>
            )}
            {canInstall && releases('See what’s new')}
            {later}
          </div>
        </>
      );
    case 'downloading':
      return (
        <>
          <h3>Downloading version {version}</h3>
          <div className="progress">
            <progress max={100} value={percent} aria-label="Download progress" />
            <span>{percent}%</span>
          </div>
          <div className="row">
            <button onClick={() => send({ type: 'cancelUpdate' })}>Cancel</button>
          </div>
        </>
      );
    case 'downloadFailed':
      return (
        <>
          <h3>Version {version} could not be downloaded</h3>
          <p>Check your internet connection and try again, or download it from our website.</p>
          <div className="row">
            <button className="primary" disabled={state.listening} onClick={() => send({ type: 'installUpdate' })}>
              Try again
            </button>
            {releases('Go to download page')}
            {later}
          </div>
        </>
      );
    case 'ready':
      return (
        <>
          <h3>Version {version} is ready to install</h3>
          <p>The app closes, updates and opens again by itself.</p>
          <div className="row">
            <button className="primary" disabled={state.listening} onClick={() => send({ type: 'restartToUpdate' })}>
              Quit and restart
            </button>
            {later}
          </div>
        </>
      );
    default:
      return null;
  }
}

export function UpdatesTab({ state, s, save }: { state: AppState; s: Settings; save: (p: Partial<Settings>) => Promise<void> }) {
  const { phase } = state.update;
  return (
    <div className="tabpanel">
      <section data-tutorial="updates">
        <h3>Let’s Turn To {state.appVersion}</h3>
        <div className="row">
          <button disabled={phase === 'checking' || phase === 'downloading'} onClick={() => send({ type: 'checkForUpdate' })}>
            {phase === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>
          <span role="status">
            {phase === 'upToDate' && 'You have the latest version.'}
            {phase === 'failed' && 'Could not check. Check your internet connection and try again.'}
          </span>
        </div>
        <UpdateSteps state={state} />
        {state.listening && state.update.version && state.update.canInstall && (
          <p className="hint">Updates wait until you stop listening.</p>
        )}
      </section>
      <section>
        <label className="check">
          <input type="checkbox" checked={s.checkForUpdates} onChange={(e) => void save({ checkForUpdates: e.target.checked })} />
          Tell me when a new version is available
        </label>
        {ON_WINDOWS && (
          <label className="check">
            <input
              type="checkbox"
              checked={s.checkForUpdates && s.installUpdates}
              disabled={!s.checkForUpdates}
              onChange={(e) => void save({ installUpdates: e.target.checked })}
            />
            Update automatically: download new versions and install them when I quit the app
          </label>
        )}
        <p className="hint">
          Asks GitHub once a day.{' '}
          {ON_WINDOWS ? 'Nothing is downloaded or installed while the app is listening.' : 'It never downloads or installs anything by itself.'}
        </p>
      </section>
    </div>
  );
}
