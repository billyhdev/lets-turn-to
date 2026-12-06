// Feeds saved transcript events through the SpeechEngine interface.
// Used by tests and the replay harness; costs nothing to run.

import { Emitter, type SpeechEngine, type TranscriptEvent } from './engine';

export class ReplayEngine extends Emitter implements SpeechEngine {
  private timers: ReturnType<typeof setTimeout>[] = [];

  /** speed 0 = emit everything synchronously; 1 = real time. */
  constructor(
    private readonly events: TranscriptEvent[],
    private readonly speed = 0,
  ) {
    super();
  }

  async start(): Promise<void> {
    this.emitStatus('live');
    if (this.speed === 0) {
      for (const e of this.events) this.emitTranscript({ ...e, receivedAt: Date.now() });
      return;
    }
    const t0 = this.events[0]?.endMs ?? 0;
    for (const e of this.events) {
      this.timers.push(setTimeout(() => this.emitTranscript({ ...e, receivedAt: Date.now() }), (e.endMs - t0) / this.speed));
    }
  }

  pushAudio(): void {
    // Audio is ignored: the transcript is already known.
  }

  async stop(): Promise<void> {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
