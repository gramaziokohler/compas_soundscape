import { describe, expect, it } from 'vitest';
import { crc32, zipFiles } from './zip-files';

describe('zipFiles', () => {
  it('matches the CRC of the PNG reference bytes', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('round-trips a stored or deflated entry', async () => {
    const payload = new TextEncoder().encode('dry-track');
    const zipped = await zipFiles([{ name: 'tracks/01-footsteps.wav', data: payload }]);
    const view = new DataView(zipped.buffer, zipped.byteOffset, zipped.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const nameLength = view.getUint16(26, true);
    const name = new TextDecoder().decode(zipped.subarray(30, 30 + nameLength));
    expect(name).toBe('tracks/01-footsteps.wav');
    const method = view.getUint16(8, true);
    const compressedSize = view.getUint32(18, true);
    const body = zipped.subarray(30 + nameLength, 30 + nameLength + compressedSize);
    const bytes = method === 0
      ? body
      : new Uint8Array(await new Response(
        new Blob([body as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
      ).arrayBuffer());
    expect(new TextDecoder().decode(bytes)).toBe('dry-track');
  });
});
