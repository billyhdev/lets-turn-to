// The only speech surface the rest of the app sees.

export type TranscriptWord = { text: string; startMs: number; endMs: number };

export type TranscriptEvent = {
  text: string; // words for this segment only
  isFinal: boolean; // false = interim, may be revised
  speechFinal: boolean; // true = speaker paused
  startMs: number;
  endMs: number;
  receivedAt: number; // local clock, for latency measurement
  words?: TranscriptWord[]; // per-word timings when the engine provides them
};

export type EngineStatus = 'connecting' | 'live' | 'reconnecting' | 'error';

export interface SpeechEngine {
  start(opts: { sampleRate: 16000; keyterms: string[] }): Promise<void>;
  pushAudio(pcm16: Int16Array): void;
  stop(): Promise<void>;
  on(event: 'transcript', cb: (e: TranscriptEvent) => void): void;
  on(event: 'status', cb: (s: EngineStatus) => void): void;
}

/** Tiny typed event helper shared by engine implementations. */
export class Emitter {
  private transcript: ((e: TranscriptEvent) => void)[] = [];
  private status: ((s: EngineStatus) => void)[] = [];
  on(event: 'transcript', cb: (e: TranscriptEvent) => void): void;
  on(event: 'status', cb: (s: EngineStatus) => void): void;
  on(event: 'transcript' | 'status', cb: ((e: TranscriptEvent) => void) | ((s: EngineStatus) => void)): void {
    if (event === 'transcript') this.transcript.push(cb as (e: TranscriptEvent) => void);
    else this.status.push(cb as (s: EngineStatus) => void);
  }
  protected emitTranscript(e: TranscriptEvent): void {
    for (const cb of this.transcript) cb(e);
  }
  protected emitStatus(s: EngineStatus): void {
    for (const cb of this.status) cb(s);
  }
}
