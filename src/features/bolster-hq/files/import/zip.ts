import { Inflate } from "fflate";

/* Reads a zip where it lies. An export of a whole company can be gigabytes, so only
   the list at its end is read first, and each file when it is needed. */

export interface ZipEntry {
  /** Folders and name, with "/" between them. */
  path: string;
  size: number;
  read: () => Promise<Blob>;
}

const END = 0x06054b50;
const END_64 = 0x06064b50;
const LISTED = 0x02014b50;
/** The end can have a comment of this length after it. */
const MAX_END = 22 + 0xffff;
const ONE_ENTRY = 46;
const ASK_64 = 0xffffffff;
const PART = 1024 * 1024;

const viewOf = async (blob: Blob, from: number, to: number) =>
  new DataView(await blob.slice(from, to).arrayBuffer());

/** Where the list of files is, and how long. */
async function findList(zip: Blob) {
  const from = Math.max(0, zip.size - MAX_END);
  const tail = await viewOf(zip, from, zip.size);
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) !== END) continue;
    const size = tail.getUint32(i + 12, true);
    const at = tail.getUint32(i + 16, true);
    if (at !== ASK_64 && size !== ASK_64) return { at, size };
    // Larger than 4 GB. The real numbers are in a second end before this one.
    const where = Number(tail.getBigUint64(i - 12, true));
    const end = await viewOf(zip, where, where + 56);
    if (end.getUint32(0, true) !== END_64) break;
    return {
      size: Number(end.getBigUint64(40, true)),
      at: Number(end.getBigUint64(48, true)),
    };
  }
  throw new Error("This is not a zip file, or part of it is missing");
}

/** The numbers that did not fit, in the order they are asked for. */
function* large(extra: DataView): Generator<number> {
  for (let i = 0; i + 4 <= extra.byteLength; ) {
    const size = extra.getUint16(i + 2, true);
    if (extra.getUint16(i, true) === 1)
      for (let at = i + 4; at + 8 <= i + 4 + size; at += 8)
        yield Number(extra.getBigUint64(at, true));
    i += 4 + size;
  }
}

export async function readZip(zip: Blob): Promise<ZipEntry[]> {
  const { at: start, size } = await findList(zip);
  const list = await viewOf(zip, start, start + size);
  const entries: ZipEntry[] = [];
  for (let i = 0; i + ONE_ENTRY <= list.byteLength; ) {
    if (list.getUint32(i, true) !== LISTED) break;
    const flags = list.getUint16(i + 8, true);
    const method = list.getUint16(i + 10, true);
    const nameSize = list.getUint16(i + 28, true);
    const extraSize = list.getUint16(i + 30, true);
    const nameAt = list.byteOffset + i + ONE_ENTRY;
    const name = new Uint8Array(list.buffer, nameAt, nameSize);
    const more = large(new DataView(list.buffer, nameAt + nameSize, extraSize));
    const real = (n: number) => (n === ASK_64 ? (more.next().value ?? n) : n);
    const full = real(list.getUint32(i + 24, true));
    const packed = real(list.getUint32(i + 20, true));
    const at = real(list.getUint32(i + 42, true));
    i += ONE_ENTRY + nameSize + extraSize + list.getUint16(i + 32, true);
    const path = decodeName(name, Boolean(flags & 0x800));
    if (path.endsWith("/")) continue;
    entries.push({
      path,
      size: full,
      read: async () => {
        if (flags & 1) throw new Error("It is locked with a password");
        const head = await viewOf(zip, at, at + 30);
        const from =
          at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const data = zip.slice(from, from + packed);
        if (method === 0) return data;
        if (method === 8) return inflate(data);
        throw new Error("It is packed in a way HQ cannot read");
      },
    });
  }
  return entries;
}

/* Names without the mark for UTF-8 mostly are UTF-8 all the same. */
function decodeName(bytes: Uint8Array, isUtf8: boolean) {
  try {
    return new TextDecoder("utf-8", { fatal: !isUtf8 }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Bit by bit, so that the page can be used meanwhile. */
async function inflate(data: Blob): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const unpack = new Inflate((part) =>
    parts.push(part as Uint8Array<ArrayBuffer>),
  );
  for (let at = 0; at < data.size || at === 0; at += PART) {
    const part = await data.slice(at, at + PART).arrayBuffer();
    unpack.push(new Uint8Array(part), at + PART >= data.size);
  }
  return new Blob(parts);
}
