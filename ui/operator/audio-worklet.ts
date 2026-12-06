// AudioWorklet: downsamples the input to 16 kHz mono 16-bit PCM and posts ~100 ms frames
// with their RMS level. Runs on the audio thread.

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const TARGET_RATE = 16000;
const FRAME_SAMPLES = 1600; // 100 ms at 16 kHz

class PcmDownsampler extends AudioWorkletProcessor {
  private readonly ratio = sampleRate / TARGET_RATE;
  private acc = 0; // fractional position
  private sum = 0;
  private count = 0;
  private frame = new Int16Array(FRAME_SAMPLES);
  private n = 0;
  private sq = 0;

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    const ch0 = input?.[0];
    if (!ch0) return true;
    for (let i = 0; i < ch0.length; i++) {
      // Mix down to mono if needed.
      let x = ch0[i]!;
      if (input.length > 1) {
        for (let c = 1; c < input.length; c++) x += input[c]![i]!;
        x /= input.length;
      }
      // Box-filter decimation: average the input samples that fall into each output sample.
      this.sum += x;
      this.count++;
      this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        const y = Math.max(-1, Math.min(1, this.sum / this.count));
        this.sum = 0;
        this.count = 0;
        this.frame[this.n++] = y < 0 ? y * 0x8000 : y * 0x7fff;
        this.sq += y * y;
        if (this.n === FRAME_SAMPLES) {
          const rms = Math.sqrt(this.sq / FRAME_SAMPLES);
          this.port.postMessage({ pcm: this.frame.buffer, rms }, [this.frame.buffer]);
          this.frame = new Int16Array(FRAME_SAMPLES);
          this.n = 0;
          this.sq = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('pcm-downsampler', PcmDownsampler);
