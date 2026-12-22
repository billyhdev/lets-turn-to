import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { DeepgramEngine, buildUrl, checkKey, describeProblem, refusalReason, toEvent } from './deepgram';
import type { EngineProblem, EngineStatus } from './engine';

describe('deepgram', () => {
  it('builds the listen URL with the plan parameters and one keyterm per term', () => {
    const u = new URL(buildUrl({ apiKey: 'k' }, ['Habakkuk', 'Haggai']));
    expect(u.origin + u.pathname).toBe('wss://api.deepgram.com/v1/listen');
    expect(Object.fromEntries([...u.searchParams].filter(([k]) => k !== 'keyterm'))).toEqual({
      model: 'nova-3',
      language: 'en-US',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
      endpointing: '300',
      punctuate: 'false',
      smart_format: 'false',
      numerals: 'false',
      mip_opt_out: 'true',
    });
    expect(u.searchParams.getAll('keyterm')).toEqual(['Habakkuk', 'Haggai']);
  });

  it('opts out of model training unless the user chose to share audio', () => {
    expect(new URL(buildUrl({ apiKey: 'k', shareAudioForTraining: false }, [])).searchParams.get('mip_opt_out')).toBe('true');
    expect(new URL(buildUrl({ apiKey: 'k', shareAudioForTraining: true }, [])).searchParams.has('mip_opt_out')).toBe(false);
  });

  it('maps a Results message to a transcript event with word timings', () => {
    const e = toEvent(
      {
        type: 'Results',
        is_final: true,
        speech_final: false,
        start: 1.5,
        duration: 1.0,
        channel: { alternatives: [{ transcript: 'john three', words: [{ word: 'john', start: 1.5, end: 1.8 }, { word: 'three', start: 1.9, end: 2.3 }] }] },
      },
      42,
    );
    expect(e).toEqual({
      text: 'john three',
      isFinal: true,
      speechFinal: false,
      startMs: 1500,
      endMs: 2500,
      receivedAt: 42,
      words: [
        { text: 'john', startMs: 1500, endMs: 1800 },
        { text: 'three', startMs: 1900, endMs: 2300 },
      ],
    });
  });

  it('keeps empty interims (they retract the previous interim) and drops empty finals', () => {
    expect(toEvent({ type: 'Results', is_final: false, channel: { alternatives: [{ transcript: '' }] } }, 0)?.text).toBe('');
    expect(toEvent({ type: 'Results', is_final: true, channel: { alternatives: [{ transcript: '' }] } }, 0)).toBeNull();
  });
});

/** A local server that refuses connections with the given statuses in turn; 101 accepts, then drops at once. */
async function serve(statuses: number[]) {
  const http = createServer();
  const wss = new WebSocketServer({ noServer: true });
  let n = 0;
  const urls: string[] = [];
  http.on('upgrade', (req, socket, head) => {
    urls.push(req.url ?? '');
    const status = statuses[Math.min(n++, statuses.length - 1)]!;
    if (status === 101) wss.handleUpgrade(req, socket, head, (ws) => ws.close());
    else socket.end(`HTTP/1.1 ${status} Refused\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
  });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const { port } = http.address() as AddressInfo;
  const engine = new DeepgramEngine({ apiKey: 'k', url: `ws://127.0.0.1:${port}` });
  const statusesSeen: EngineStatus[] = [];
  engine.on('status', (s) => statusesSeen.push(s));
  const problem = new Promise<EngineProblem>((r) => engine.on('problem', r));
  return { engine, problem, statusesSeen, attempts: () => n, urls, close: () => http.close() };
}

describe('refused connections', () => {
  it.each([
    [401, 'badKey'],
    [402, 'noCredit'],
    [403, 'noAccess'],
  ] as const)('gives up on %i and says why', async (status, reason) => {
    const s = await serve([status]);
    await s.engine.start({ sampleRate: 16000, keyterms: [] });
    expect(await s.problem).toEqual({ reason, fatal: true });
    expect(s.statusesSeen).toEqual(['connecting', 'error']);
    expect(s.attempts()).toBe(1);
    s.close();
  });

  it('keeps trying when a key that was working is refused mid-service', async () => {
    const s = await serve([101, 401]);
    await s.engine.start({ sampleRate: 16000, keyterms: [] });
    expect(await s.problem).toEqual({ reason: 'badKey', fatal: false });
    expect(s.statusesSeen.at(-1)).toBe('reconnecting');
    await s.engine.stop();
    s.close();
  });

  it('retries a server fault', async () => {
    const s = await serve([503, 401]);
    await s.engine.start({ sampleRate: 16000, keyterms: [] });
    await s.problem;
    expect(s.statusesSeen).toContain('reconnecting');
    expect(s.attempts()).toBe(2);
    s.close();
  });

  it('goes on without book-name hints if Deepgram rejects the request', async () => {
    const s = await serve([400, 401]);
    await s.engine.start({ sampleRate: 16000, keyterms: ['하박국'] });
    await s.problem;
    expect(s.urls.map((u) => new URL(u, 'ws://x').searchParams.getAll('keyterm'))).toEqual([['하박국'], []]);
    s.close();
  });

  it('gives every problem a next step in plain words', () => {
    for (const r of ['badKey', 'noAccess', 'noCredit', 'unreachable'] as const) expect(describeProblem(r)).toMatch(/Settings|Add credit|Check the internet/);
    expect(refusalReason(500)).toBeNull();
    expect(refusalReason(undefined)).toBeNull();
  });
});

describe('checkKey', () => {
  const answer = (status: number) => async () => new Response('{}', { status });
  it('tells an accepted key, a refused key and no answer apart', async () => {
    expect(await checkKey('k', answer(200))).toBe('ok');
    expect(await checkKey('k', answer(401))).toBe('refused');
    expect(await checkKey('k', answer(500))).toBe('unknown');
    expect(await checkKey('k', async () => Promise.reject(new Error('offline')))).toBe('unknown');
  });
});
