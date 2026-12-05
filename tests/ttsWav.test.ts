import { describe, expect, it } from 'vitest';
import { padWav } from '../src/tts/engine';
import { checkDisk } from '../src/services/monitor';
import { isStaleAutocomplete } from '../src/framework/router';

/** A 16-bit mono WAV at `rate`, holding `samples`. */
function wav(rate: number, samples: number[]): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(s, i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8, 'ascii');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'ascii');
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

describe('padWav', () => {
  it('adds silence before and after the speech, with correct sizes', () => {
    const out = padWav(wav(1000, [100, -100]), 3, 2);
    expect(out.readUInt32LE(40)).toBe((3 + 2 + 2) * 2);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    const samples = Array.from({ length: 7 }, (_, i) => out.readInt16LE(44 + i * 2));
    expect(samples).toEqual([0, 0, 0, 100, -100, 0, 0]);
  });

  it('leaves the WAV alone without padding, and anything that is not a WAV', () => {
    const w = wav(24000, [1, 2, 3]);
    expect(padWav(w, 0, 0).equals(w)).toBe(true);
    const junk = Buffer.from('not a wav file at all, just some text here.....');
    expect(padWav(junk, 100, 100)).toBe(junk);
  });
});

describe('low disk warning', () => {
  it('alerts once when free space drops under 2 GB, and again only after it recovered', () => {
    expect(checkDisk(10, false)).toBe(false);
    expect(checkDisk(1.5, false)).toBe(true);
    expect(checkDisk(1.2, true)).toBe(true);
    expect(checkDisk(null, true)).toBe(false);
  });
});

describe('autocomplete errors', () => {
  it("Discord's dropped suggestions (10062) and 503s aren't logged; other errors are", () => {
    expect(isStaleAutocomplete({ code: 10062 })).toBe(true);
    expect(isStaleAutocomplete({ status: 503 })).toBe(true);
    expect(isStaleAutocomplete(new Error('boom'))).toBe(false);
    expect(isStaleAutocomplete({ code: 50035, status: 400 })).toBe(false);
  });
});
