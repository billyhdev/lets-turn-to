import { describe, expect, it } from 'vitest';
import { AUDIO_GAP_MS, AudioWatch } from './audioWatch';

function setup() {
  let t = 1000;
  const watch = new AudioWatch(() => t);
  return { watch, advance: (ms: number) => (t += ms) };
}

describe('AudioWatch', () => {
  it('reports a gap once, then the return of audio once', () => {
    const { watch, advance } = setup();
    watch.frame();
    advance(AUDIO_GAP_MS - 1);
    expect(watch.check()).toBeNull();
    advance(1);
    expect(watch.check()).toBe('lost');
    expect(watch.check()).toBeNull();
    expect(watch.isMissing).toBe(true);
    expect(watch.frame()).toBe('back');
    expect(watch.frame()).toBeNull();
  });

  it('waits for the first frame, so a microphone permission prompt is not a fault', () => {
    const { watch, advance } = setup();
    advance(AUDIO_GAP_MS * 10);
    expect(watch.check()).toBeNull();
  });

  it('starts afresh after a reset', () => {
    const { watch, advance } = setup();
    watch.frame();
    advance(AUDIO_GAP_MS);
    watch.check();
    watch.reset();
    expect(watch.isMissing).toBe(false);
    advance(AUDIO_GAP_MS);
    expect(watch.check()).toBeNull();
  });
});
