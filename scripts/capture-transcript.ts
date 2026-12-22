// Streams a 16 kHz mono 16-bit WAV through Deepgram at real-time speed and saves the
// transcript events, so they can be replayed for free as often as needed.
//   DEEPGRAM_API_KEY=... npm run capture -- recordings/sermon1.wav
//   DEEPGRAM_API_KEY=... npm run capture -- recordings/sermon1.ko.wav   (a Korean sermon: the name ends in .ko)
// KEYTERMS=false leaves out the book-name hints, to compare with and without them.

import { readFileSync, writeFileSync } from 'node:fs';
import { DeepgramEngine } from '../electron/speech/deepgram';
import type { TranscriptEvent } from '../electron/speech/engine';
import { en } from '../parser/en';
import { ko } from '../parser/ko';

const FRAME_MS = 100;

function pcmFromWav(buf: Buffer): Int16Array {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Not a WAV file');
  let off = 12;
  let fmt: { channels: number; rate: number; bits: number } | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === 'data') {
      if (!fmt || fmt.channels !== 1 || fmt.rate !== 16000 || fmt.bits !== 16) {
        throw new Error('Need 16 kHz mono 16-bit PCM: ffmpeg -i in.mp3 -ac 1 -ar 16000 -sample_fmt s16 out.wav');
      }
      return new Int16Array(buf.buffer.slice(buf.byteOffset + off + 8, buf.byteOffset + off + 8 + size));
    }
    off += 8 + size + (size % 2);
  }
  throw new Error('No data chunk');
}

async function main(): Promise<void> {
  const file = process.argv[2];
  const key = process.env.DEEPGRAM_API_KEY;
  if (!file || !key) throw new Error('Usage: DEEPGRAM_API_KEY=... npm run capture -- recordings/NAME.wav');
  const pcm = pcmFromWav(readFileSync(file));
  const events: TranscriptEvent[] = [];
  const korean = /\.ko\.wav$/i.test(file);
  const pack = korean ? ko : en;
  const engine = new DeepgramEngine({ apiKey: key, language: korean ? 'ko' : 'en-US', numerals: process.env.NUMERALS === 'true' });
  engine.on('transcript', (e) => {
    events.push(e);
    if (e.isFinal && e.text) process.stdout.write(`${(e.endMs / 1000).toFixed(1)}s ${e.text}\n`);
  });
  engine.on('status', (s) => console.error(`[${s}]`));
  await engine.start({ sampleRate: 16000, keyterms: process.env.KEYTERMS === 'false' ? [] : pack.keyterms });
  await new Promise((r) => setTimeout(r, 1500)); // wait for the socket
  const step = (16000 * FRAME_MS) / 1000;
  for (let i = 0; i < pcm.length; i += step) {
    engine.pushAudio(pcm.subarray(i, i + step));
    await new Promise((r) => setTimeout(r, FRAME_MS));
  }
  await engine.stop();
  const out = file.replace(/\.wav$/i, '.events.json');
  writeFileSync(out, JSON.stringify(events));
  console.error(`saved ${events.length} events to ${out}`);
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
