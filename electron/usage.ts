// Usage meter: how much speech-service audio and how many API.Bible requests this app has used,
// per calendar month. Electron-free: storage is injected. Only counts what this app sends.

type MonthUse = { audioSec: number; apiCalls: number };
type Stored = { months: Record<string, MonthUse>; since: string };

export type UsageSnapshot = {
  month: string; // "2026-12"
  audioSecMonth: number;
  audioSecTotal: number;
  apiCallsMonth: number;
  apiCallsTotal: number;
  since: string; // ISO date this meter started
};

export const monthKey = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export class UsageMeter {
  private data: Stored;
  private dirty = false;

  constructor(
    private readonly d: { read: () => string | null; write: (s: string) => void; now: () => number },
  ) {
    let loaded: Stored | null = null;
    try {
      const raw = d.read();
      if (raw) loaded = JSON.parse(raw) as Stored;
    } catch {
      loaded = null; // unreadable: start again
    }
    this.data = loaded && loaded.months ? loaded : { months: {}, since: new Date(d.now()).toISOString().slice(0, 10) };
  }

  private cur(): MonthUse {
    const k = monthKey(this.d.now());
    return (this.data.months[k] ??= { audioSec: 0, apiCalls: 0 });
  }

  /** Seconds of audio sent to the speech service (counted once per recogniser). */
  addAudio(seconds: number): void {
    this.cur().audioSec += seconds;
    this.dirty = true;
  }

  addApiCall(n = 1): void {
    this.cur().apiCalls += n;
    this.dirty = true;
  }

  snapshot(): UsageSnapshot {
    const k = monthKey(this.d.now());
    const m = this.data.months[k] ?? { audioSec: 0, apiCalls: 0 };
    const all = Object.values(this.data.months);
    return {
      month: k,
      audioSecMonth: m.audioSec,
      audioSecTotal: all.reduce((a, x) => a + x.audioSec, 0),
      apiCallsMonth: m.apiCalls,
      apiCallsTotal: all.reduce((a, x) => a + x.apiCalls, 0),
      since: this.data.since,
    };
  }

  /** Writes to disk if anything changed. Call every so often and when listening stops. */
  save(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.d.write(JSON.stringify(this.data));
  }
}

/** Estimated cost in dollars of audio at ratePerHour. */
export const audioCost = (seconds: number, ratePerHour: number): number => (seconds / 3600) * ratePerHour;
