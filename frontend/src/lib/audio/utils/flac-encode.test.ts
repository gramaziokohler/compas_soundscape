import { createHash } from 'crypto';
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { Decoder } from 'libflacjs/lib/decoder';
import { describe, expect, it } from 'vitest';
import { encodePcm16Flac } from './flac-encode';
import type { Encoder } from 'libflacjs/lib/encoder';

type FlacHost = ConstructorParameters<typeof Encoder>[0] & {
  isReady: () => boolean;
  onready: (() => void) | undefined;
};

const require = createRequire(import.meta.url);

async function loadFlac(): Promise<FlacHost> {
  const wasmPath = require.resolve('libflacjs/dist/libflac.min.wasm.wasm');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('libflac') && url.includes('.wasm')) {
      const bytes = readFileSync(wasmPath);
      return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/wasm' } });
    }
    return originalFetch(input, init);
  };
  try {
    const flac = require('libflacjs/dist/libflac.min.wasm.js') as FlacHost;
    if (!flac.isReady()) {
      await new Promise<void>((resolve) => {
        flac.onready = () => resolve();
      });
    }
    return flac;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function readInt16(bytes: Uint8Array): Int16Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Int16Array(copy.buffer);
}

describe('encodePcm16Flac', () => {
  it('writes 16-bit mono FLAC that decodes to the same samples', async () => {
    const flac = await loadFlac();
    const sampleRate = 48000;
    const length = DRY_CHUNK + 10;
    const samples = new Float32Array(length);
    samples[0] = -1;
    samples[1] = 1;
    samples[2] = 0;
    for (let i = 3; i < length; i++) samples[i] = Math.sin(i / 18) * 0.5;

    const encoded = await encodePcm16Flac(flac, samples, sampleRate);
    expect(encoded[0]).toBe(0x66);
    expect(encoded[1]).toBe(0x4c);
    expect(encoded[2]).toBe(0x61);
    expect(encoded[3]).toBe(0x43);

    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
    const b0 = view.getUint8(18);
    const b1 = view.getUint8(19);
    const b2 = view.getUint8(20);
    const b3 = view.getUint8(21);
    const rate = (b0 << 12) | (b1 << 4) | (b2 >> 4);
    const channels = ((b2 >> 1) & 0x7) + 1;
    const bits = (((b2 & 1) << 4) | (b3 >> 4)) + 1;
    const total = (b3 & 0x0f) * 2 ** 32 + view.getUint32(22);
    expect(rate).toBe(sampleRate);
    expect(channels).toBe(1);
    expect(bits).toBe(16);
    expect(total).toBe(length);

    const bytes = new Uint8Array(encoded.byteLength);
    bytes.set(encoded);
    const decoder = new Decoder(flac, { verify: false, isOgg: false });
    expect(decoder.decode(bytes)).toBe(true);
    const decoded = readInt16(decoder.getSamples(false)[0]);
    decoder.destroy();
    expect(decoded.length).toBe(length);
    expect(decoded[0]).toBe(-32768);
    expect(decoded[1]).toBe(32767);
    expect(decoded[2]).toBe(0);
    for (let i = 3; i < length; i++) {
      const expected = samples[i] < 0 ? Math.round(samples[i] * 0x8000) : Math.round(samples[i] * 0x7fff);
      expect(decoded[i]).toBe(expected + 0);
    }
    expect(encoded.byteLength).toBeLessThan(length * 2);
  });

  it('serves the libflac build the tests encode with', () => {
    for (const name of ['libflac.min.wasm.js', 'libflac.min.wasm.wasm']) {
      const packaged = readFileSync(require.resolve(`libflacjs/dist/${name}`));
      const served = readFileSync(new URL(`../../../../public/vendor/libflac/${name}`, import.meta.url));
      expect(createHash('sha256').update(packaged).digest('hex')).toBe(
        createHash('sha256').update(served).digest('hex'),
      );
    }
  });
});

const DRY_CHUNK = 48_000;
