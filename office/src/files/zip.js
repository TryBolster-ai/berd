/* Office files are zip files. This reads one and writes it again with some parts left
   out or changed. The parts nobody touches are copied as they are, without unpacking
   them, so they cannot come out different. */

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;
/** Names are in UTF-8. */
const UTF8_NAMES = 0x0800;
const LONGEST_END = 22 + 0xffff;
/** All parts together, unpacked. A few letters can unpack to more than any computer has
    room for, and the whole page would stop with the file. No browser can show an office
    file of this size either. */
const LARGEST = 1024 ** 3;

const through = (bytes, stream) =>
  new Blob([bytes]).stream().pipeThrough(stream);
const deflate = async (bytes) =>
  new Uint8Array(
    await new Response(
      through(bytes, new CompressionStream("deflate-raw")),
    ).arrayBuffer(),
  );
/** Stops at the size that the file says, whatever else is in there. */
async function inflate(bytes, size) {
  const all = new Uint8Array(size);
  let at = 0;
  // Safari cannot go through a stream with `for`.
  const reader = through(
    bytes,
    new DecompressionStream("deflate-raw"),
  ).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return all.subarray(0, at);
    if (at + value.length > size) {
      void reader.cancel().catch(() => {});
      throw new Error("The zip file is damaged");
    }
    all.set(value, at);
    at += value.length;
  }
}

/** Whether these bytes start like a zip file. */
export const isZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;

/** @returns the parts by name, each with its packed bytes. Throws when it is no zip. */
export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const first = Math.max(0, bytes.length - LONGEST_END);
  while (end >= first && view.getUint32(end, true) !== END) end--;
  if (end < first) throw new Error("This is not a zip file");
  const names = new TextDecoder();
  const parts = new Map();
  let total = 0;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== ENTRY)
      throw new Error("The zip file is damaged");
    const nameLength = view.getUint16(at + 28, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const packed = view.getUint32(at + 20, true);
    const header = view.getUint32(at + 42, true);
    const start =
      header +
      30 +
      view.getUint16(header + 26, true) +
      view.getUint16(header + 28, true);
    const size = view.getUint32(at + 24, true);
    total += size;
    if (total > LARGEST) throw new Error("The zip file is too large");
    parts.set(name, {
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      size,
      raw: bytes.subarray(start, start + packed),
    });
    at +=
      46 +
      nameLength +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return parts;
}

/** The bytes of one part. Throws when they are not the ones that were put in. */
export async function unpack({ method, raw, size, crc }) {
  const bytes = method === DEFLATED ? await inflate(raw, size) : raw;
  if (bytes.length !== size || crc32(bytes) !== crc)
    throw new Error("The zip file is damaged");
  return bytes;
}

/** A part to put into a zip. `store` keeps bytes that are compressed already. */
export async function pack(bytes, { store = false } = {}) {
  return {
    method: store ? STORED : DEFLATED,
    crc: crc32(bytes),
    size: bytes.length,
    raw: store ? bytes : await deflate(bytes),
  };
}

/** @param parts by name, as `readZip` and `pack` give them */
export function writeZip(parts) {
  const text = new TextEncoder();
  const files = [];
  const list = [];
  let at = 0;
  for (const [name, { method, crc, size, raw }] of parts) {
    const nameBytes = text.encode(name);
    // The fields that a file's own header and its line in the list have in common.
    const common = [
      [2, 20],
      [2, UTF8_NAMES],
      [2, method],
      [4, 0],
      [4, crc],
      [4, raw.length],
      [4, size],
      [2, nameBytes.length],
      [2, 0],
    ];
    const header = fields([[4, LOCAL], ...common]);
    files.push(header, nameBytes, raw);
    list.push(
      fields([
        [4, ENTRY],
        [2, 20],
        ...common,
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, at],
      ]),
      nameBytes,
    );
    at += header.length + nameBytes.length + raw.length;
  }
  const listSize = list.reduce((sum, b) => sum + b.length, 0);
  const end = fields([
    [4, END],
    [4, 0],
    [2, parts.size],
    [2, parts.size],
    [4, listSize],
    [4, at],
    [2, 0],
  ]);
  return join([...files, ...list, end]);
}

function fields(list) {
  const bytes = new Uint8Array(list.reduce((sum, [size]) => sum + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [size, value] of list) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return bytes;
}

function join(chunks) {
  const all = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
