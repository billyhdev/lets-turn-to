// Deepgram Nova-3 streaming client.
// Message formats checked against Deepgram's docs on 6 December 2026:
//   keep-alive: {"type":"KeepAlive"} as a TEXT frame, every 3-5 s (socket closes after 10 s without audio or keep-alive)
//   close:      {"type":"CloseStream"}; the server flushes final results, sends Metadata, then closes.

import WebSocket from 'ws';
import { Emitter, type SpeechEngine, type TranscriptEvent } from './engine';

export type DeepgramOptions = {
  apiKey: string;
  language?: string; // 'en-US' now; 'ko' with the Korean speech phase
  endpointingMs?: number; // 200-500
  numerals?: boolean;
  /** True lets Deepgram use the audio for its Model Improvement Program. Default false (opted out). */
  shareAudioForTraining?: boolean;
  url?: string; // overridable for tests
};

const BACKOFF_MS = [1000, 2000, 4000, 8000];
const KEEPALIVE_MS = 4000;

type DgWord = { word: string; punctuated_word?: string; start: number; end: number };
type DgResults = {
  type: 'Results';
  is_final?: boolean;
  speech_final?: boolean;
  start?: number;
  duration?: number;
  channel?: { alternatives?: { transcript?: string; words?: DgWord[] }[] };
};

export function buildUrl(o: DeepgramOptions, keyterms: string[]): string {
  const q = new URLSearchParams({
    model: 'nova-3',
    language: o.language ?? 'en-US',
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    interim_results: 'true',
    endpointing: String(o.endpointingMs ?? 300),
    punctuate: 'false',
    smart_format: 'false',
    numerals: String(o.numerals ?? false),
  });
  // Opted out of Deepgram's Model Improvement Program unless the user chose to share: audio is then kept
  // only as long as needed to transcribe it.
  if (!o.shareAudioForTraining) q.set('mip_opt_out', 'true');
  for (const k of keyterms) q.append('keyterm', k);
  return `${o.url ?? 'wss://api.deepgram.com/v1/listen'}?${q.toString()}`;
}

/** Converts one Deepgram Results message into a TranscriptEvent, or null if it carries no words. */
export function toEvent(msg: DgResults, receivedAt: number): TranscriptEvent | null {
  const alt = msg.channel?.alternatives?.[0];
  const text = (alt?.transcript ?? '').trim();
  const start = (msg.start ?? 0) * 1000;
  const end = start + (msg.duration ?? 0) * 1000;
  // Empty finals carry nothing; empty interims are kept so a retracted interim clears.
  if (!text && msg.is_final && !msg.speech_final) return null;
  return {
    text,
    isFinal: !!msg.is_final,
    speechFinal: !!msg.speech_final,
    startMs: start,
    endMs: end,
    receivedAt,
    words: alt?.words?.map((w) => ({ text: w.word, startMs: w.start * 1000, endMs: w.end * 1000 })),
  };
}

export class DeepgramEngine extends Emitter implements SpeechEngine {
  private ws: WebSocket | null = null;
  private keepAlive: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private stopping = false;
  private keyterms: string[] = [];
  /** Each new connection restarts Deepgram's clock at 0; offset it so time keeps moving forward. */
  private connectionBaseMs = 0;
  private lastEndMs = 0;

  constructor(private readonly opts: DeepgramOptions) {
    super();
  }

  async start(o: { sampleRate: 16000; keyterms: string[] }): Promise<void> {
    this.keyterms = o.keyterms;
    this.stopping = false;
    this.attempt = 0;
    this.connect('connecting');
  }

  private connect(status: 'connecting' | 'reconnecting'): void {
    this.emitStatus(status);
    const ws = new WebSocket(buildUrl(this.opts, this.keyterms), { headers: { Authorization: `Token ${this.opts.apiKey}` } });
    this.ws = ws;
    ws.on('open', () => {
      this.attempt = 0;
      this.connectionBaseMs = this.lastEndMs;
      this.emitStatus('live');
      this.keepAlive = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'KeepAlive' }));
      }, KEEPALIVE_MS);
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      try {
        const msg = JSON.parse(data.toString()) as DgResults | { type: string };
        if (msg.type === 'Results') {
          const e = toEvent(msg as DgResults, Date.now());
          if (e) {
            const b = this.connectionBaseMs;
            const shifted = {
              ...e,
              startMs: e.startMs + b,
              endMs: e.endMs + b,
              words: e.words?.map((w) => ({ ...w, startMs: w.startMs + b, endMs: w.endMs + b })),
            };
            this.lastEndMs = Math.max(this.lastEndMs, shifted.endMs);
            this.emitTranscript(shifted);
          }
        }
      } catch {
        // ignore malformed messages
      }
    });
    ws.on('close', () => this.onDrop(ws));
    ws.on('error', () => this.onDrop(ws));
  }

  private onDrop(ws: WebSocket): void {
    if (this.ws !== ws) return; // stale socket
    this.clearKeepAlive();
    this.ws = null;
    if (this.stopping) return;
    // Audio captured while disconnected is dropped, not queued.
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!;
    this.attempt++;
    this.emitStatus('reconnecting');
    this.reconnectTimer = setTimeout(() => this.connect('reconnecting'), delay);
  }

  pushAudio(pcm16: Int16Array): void {
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(Buffer.from(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength));
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.clearKeepAlive();
    const ws = this.ws;
    if (!ws) return;
    await new Promise<void>((resolve) => {
      const done = setTimeout(() => {
        ws.terminate();
        resolve();
      }, 3000);
      ws.once('close', () => {
        clearTimeout(done);
        resolve();
      });
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' }));
      else ws.terminate();
    });
    this.ws = null;
  }

  private clearKeepAlive(): void {
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
  }
}
