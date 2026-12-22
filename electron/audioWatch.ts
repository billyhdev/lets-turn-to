// Notices when the control window stops delivering microphone audio while the app says it is listening.
// The window sends a frame about every 100 ms, even in silence, so a gap means capture has stopped.
// Electron-free: the clock is passed in.

/** Long enough for a slow start or a brief stall; short enough to miss only a sentence or two. */
export const AUDIO_GAP_MS = 5_000;

export type AudioChange = 'lost' | 'back' | null;

export class AudioWatch {
  private lastFrameAt: number | null = null; // null until the first frame, so a permission prompt is not a fault
  private missing = false;

  constructor(private readonly now: () => number) {}

  /** Call when listening starts or stops. */
  reset(): void {
    this.lastFrameAt = null;
    this.missing = false;
  }

  /** Call for every frame. Returns 'back' for the first one after a gap. */
  frame(): AudioChange {
    this.lastFrameAt = this.now();
    if (!this.missing) return null;
    this.missing = false;
    return 'back';
  }

  /** Call every so often while listening. Returns 'lost' once per gap. */
  check(): AudioChange {
    if (this.missing || this.lastFrameAt === null || this.now() - this.lastFrameAt < AUDIO_GAP_MS) return null;
    this.missing = true;
    return 'lost';
  }

  get isMissing(): boolean {
    return this.missing;
  }
}
