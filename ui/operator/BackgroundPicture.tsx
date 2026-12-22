// Settings: a picture from this computer behind the verse, with a preview and a darkness slider.

import { useState } from 'react';
import type { Settings } from '../shared/api';
import { backgroundDim, useBackgroundImage } from '../shared/background';

export function BackgroundPicture({ s, save }: { s: Settings; save: (p: Partial<Settings>) => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { url, failed } = useBackgroundImage(s.backgroundImage);
  const dim = backgroundDim(s.backgroundDim);

  const choose = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await window.stv.chooseBackground();
      if (r.error) setError(r.error);
      else if (r.name) await save({ backgroundImage: r.name });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-picture">
      <strong>Background picture</strong>
      {url && (
        <div className="bg-preview" style={{ backgroundColor: s.background, backgroundImage: `url("${url}")` }}>
          <div className="bg-dim" style={{ opacity: dim }} />
          <p>
            For God so loved the world…
            <small>John 3:16</small>
          </p>
        </div>
      )}
      <div className="row">
        <button disabled={busy} onClick={() => void choose()}>
          {s.backgroundImage ? 'Change picture…' : 'Choose a picture…'}
        </button>
        {s.backgroundImage && (
          <button
            disabled={busy}
            onClick={() => {
              setError('');
              void save({ backgroundImage: null });
            }}
          >
            Remove picture
          </button>
        )}
      </div>
      {url && (
        <label>
          Darken the picture ({Math.round(dim * 100)}%)
          <input
            type="range"
            min={0}
            max={90}
            step={5}
            value={Math.round(dim * 100)}
            onChange={(e) => void save({ backgroundDim: Number(e.target.value) / 100 })}
          />
        </label>
      )}
      {(error || failed) && (
        <p className="bg-error" role="alert">
          {error || 'This picture cannot be shown, so the background colour is used. Choose another one.'}
        </p>
      )}
      <p className="hint">
        {url
          ? 'Fills the projector and covers the slides while a verse is showing. Darker makes the white text easier to read.'
          : 'Use your own JPG, PNG, WebP or GIF behind the verse instead of the background colour.'}
      </p>
    </div>
  );
}
