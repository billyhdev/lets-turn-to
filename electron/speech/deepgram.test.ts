import { describe, expect, it } from 'vitest';
import { buildUrl, toEvent } from './deepgram';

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
