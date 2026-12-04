/** Encodes PCM and mono AudioBuffer data to FLAC in the browser with libflac.js, for stem export. */

import { Encoder } from 'libflacjs/lib/encoder';
import { DRY_STEM_EXPORT } from '@/utils/constants';

/** libflac.js build served from `public/vendor/libflac`, loaded on export. */
const FLAC_SCRIPT_URL = '/vendor/libflac/libflac.min.wasm.js';
const FLAC_SCRIPT_DIR = '/vendor/libflac/';

type FlacHost = ConstructorParameters<typeof Encoder>[0];

interface BrowserFlac extends FlacHost {
  isReady: () => boolean;
  onready: (() => void) | undefined;
}

let loading: Promise<BrowserFlac> | null = null;

function whenReady(flac: BrowserFlac): Promise<void> {
  if (flac.isReady()) return Promise.resolve();
  return new Promise((resolve) => {
    flac.onready = () => resolve();
  });
}

/**
 * Load the FLAC encoder in the browser. The wasm file is fetched from
 * `FLAC_SCRIPT_DIR`, which the script reads before it starts.
 */
function loadBrowserFlac(): Promise<BrowserFlac> {
  if (loading) return loading;
  const pending = new Promise<BrowserFlac>((resolve, reject) => {
    const page = window as Window & { Flac?: BrowserFlac; FLAC_SCRIPT_LOCATION?: string };
    page.FLAC_SCRIPT_LOCATION = FLAC_SCRIPT_DIR;
    const finish = () => {
      const flac = page.Flac;
      if (!flac) {
        reject(new Error('Could not load the FLAC encoder'));
        return;
      }
      whenReady(flac).then(() => resolve(flac), reject);
    };
    if (page.Flac) {
      finish();
      return;
    }
    const script = document.createElement('script');
    script.src = FLAC_SCRIPT_URL;
    script.async = true;
    script.onload = finish;
    script.onerror = () => reject(new Error('Could not load the FLAC encoder'));
    document.head.appendChild(script);
  });
  loading = pending.catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Quantize one float sample to signed 16-bit, matching the 24-bit WAV rounding. */
function quantizeSample(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  const scaled = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  if (scaled < -0x8000) return -0x8000;
  if (scaled > 0x7fff) return 0x7fff;
  return scaled;
}

/**
 * Encode mono float samples to a 16-bit FLAC file at compression level 8.
 * The result has `samples.length` samples and no encoder delay.
 */
export async function encodePcm16Flac(
  flac: FlacHost,
  samples: Float32Array,
  sampleRate: number,
): Promise<Uint8Array> {
  if (!(sampleRate > 0) || samples.length === 0) {
    throw new Error('FLAC encode failed');
  }
  const pcm = new Int32Array(samples.length);
  for (let i = 0; i < samples.length; i++) pcm[i] = quantizeSample(samples[i]);

  const encoder = new Encoder(flac, {
    sampleRate,
    channels: 1,
    bitsPerSample: DRY_STEM_EXPORT.BIT_DEPTH,
    compression: DRY_STEM_EXPORT.FLAC_COMPRESSION_LEVEL,
    totalSamples: pcm.length,
    verify: false,
    isOgg: false,
  });
  try {
    const chunkSize = DRY_STEM_EXPORT.ENCODE_CHUNK_SAMPLES;
    for (let offset = 0; offset < pcm.length; offset += chunkSize) {
      const end = Math.min(pcm.length, offset + chunkSize);
      // A fresh array: libflacjs derives the sample count from byteLength - byteOffset,
      // which is wrong for a subarray and walks off the end of the wasm heap.
      const chunk = new Int32Array(pcm.subarray(offset, end));
      if (!encoder.encode(chunk, chunk.length)) throw new Error('FLAC encode failed');
      if (end < pcm.length) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (!encoder.encode()) throw new Error('FLAC encode failed');
    if (encoder.metadata?.total_samples !== pcm.length || encoder.metadata.bitsPerSample !== DRY_STEM_EXPORT.BIT_DEPTH) {
      throw new Error('FLAC encode failed');
    }
    return encoder.getSamples();
  } finally {
    encoder.destroy();
  }
}

/** Encode one rendered mono stem. */
export async function encodeMonoFlac16(buffer: AudioBuffer): Promise<Uint8Array> {
  if (buffer.numberOfChannels !== 1) throw new Error('Dry stems are mono');
  const flac = await loadBrowserFlac();
  return encodePcm16Flac(flac, buffer.getChannelData(0), buffer.sampleRate);
}
