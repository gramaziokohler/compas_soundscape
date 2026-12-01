/**
 * A zip of named byte files. Deflate when the runtime has CompressionStream,
 * otherwise store. Used by the dry-track export, which is several WAVs plus
 * a manifest and has to arrive as one download.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function crc32(data: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function header(
  signature: number,
  name: Uint8Array,
  method: number,
  checksum: number,
  compressedSize: number,
  uncompressedSize: number,
  localOffset?: number,
): Uint8Array {
  const central = localOffset !== undefined;
  const bytes = new Uint8Array((central ? 46 : 30) + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  view.setUint16(4, 20, true);
  if (central) view.setUint16(6, 20, true);
  // Bit 11: the file name is UTF-8.
  view.setUint16(central ? 8 : 6, 0x800, true);
  view.setUint16(central ? 10 : 8, method, true);
  view.setUint32(central ? 16 : 14, checksum, true);
  view.setUint32(central ? 20 : 18, compressedSize, true);
  view.setUint32(central ? 24 : 22, uncompressedSize, true);
  view.setUint16(central ? 28 : 26, name.length, true);
  if (central) view.setUint32(42, localOffset, true);
  bytes.set(name, central ? 46 : 30);
  return bytes;
}

/** Zip the entries. Names use forward slashes and are stored as UTF-8. */
export async function zipFiles(entries: readonly ZipEntry[]): Promise<Uint8Array> {
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const compressed = await deflateRaw(entry.data);
    const method = compressed ? 8 : 0;
    const payload = compressed ?? entry.data;
    const checksum = crc32(entry.data);
    const local = header(0x04034b50, name, method, checksum, payload.length, entry.data.length);
    locals.push(local, payload);
    central.push(header(0x02014b50, name, method, checksum, payload.length, entry.data.length, offset));
    offset += local.length + payload.length;
  }

  const centralBytes = concat(central);
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, entries.length, true);
  view.setUint16(10, entries.length, true);
  view.setUint32(12, centralBytes.length, true);
  view.setUint32(16, offset, true);
  return concat([...locals, centralBytes, end]);
}

export { crc32 };
