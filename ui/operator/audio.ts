// Microphone capture in the operator window. The main process tells it when to start and stop;
// frames go back over IPC, so the speech connection (and API key) stays in the main process.

import workletUrl from './audio-worklet.ts?worker&url';

let ctx: AudioContext | null = null;
let stream: MediaStream | null = null;

async function start(deviceId: string | null): Promise<void> {
  await stop();
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      channelCount: 1,
      // These distort speech for recognition.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  ctx = new AudioContext();
  await ctx.audioWorklet.addModule(workletUrl);
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'pcm-downsampler');
  node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => window.stv.audio(e.data.pcm, e.data.rms);
  src.connect(node);
}

async function stop(): Promise<void> {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (ctx) await ctx.close();
  ctx = null;
}

export function startAudioBridge(): void {
  window.stv.onAudioControl((c) => {
    if (c.action === 'start') {
      start(c.deviceId).catch((err: unknown) => {
        console.error(err);
        window.stv.send({ type: 'stop' });
        alert(`Could not open the microphone: ${String(err)}`);
      });
    } else void stop();
  });
}

export async function listInputs(): Promise<MediaDeviceInfo[]> {
  // Labels are only available after permission has been granted once.
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  } catch {
    // permission denied: list without labels
  }
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
}
