import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";

/* Reads a zip file without any other program, because the image that HQ is built in has
   none. It trusts nothing in the zip: a name that leads out of the folder, a link, or a
   file that is not what its header says stops the build. */

const inflate = promisify(zlib.inflateRaw);

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;
/** The end of a zip can carry a comment of up to 64 KB after it. */
const LONGEST_END = 22 + 0xffff;
const LINK = 0o120000;
const FILE_TYPE = 0o170000;

/** Everything in the zip but folders. */
async function listOf(file) {
  const { size } = await file.stat();
  const tail = await readAt(
    file,
    Math.max(0, size - LONGEST_END),
    Math.min(size, LONGEST_END),
  );
  let end = tail.length - 22;
  while (end >= 0 && tail.readUInt32LE(end) !== END) end--;
  if (end < 0) throw new Error("This is not a zip file");
  const count = tail.readUInt16LE(end + 10);
  const list = await readAt(
    file,
    tail.readUInt32LE(end + 16),
    tail.readUInt32LE(end + 12),
  );

  const entries = [];
  const names = new Set();
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (list.readUInt32LE(at) !== ENTRY)
      throw new Error("The zip's list is damaged");
    const nameLength = list.readUInt16LE(at + 28);
    const name = list.toString("utf8", at + 46, at + 46 + nameLength);
    const mode = list.readUInt32LE(at + 38) >>> 16;
    checkName(name);
    if ((mode & FILE_TYPE) === LINK) throw new Error(`${name} is a link`);
    if (names.has(name)) throw new Error(`${name} is in the zip twice`);
    names.add(name);
    if (!name.endsWith("/"))
      entries.push({
        name,
        method: list.readUInt16LE(at + 10),
        crc: list.readUInt32LE(at + 16),
        packed: list.readUInt32LE(at + 20),
        size: list.readUInt32LE(at + 24),
        header: list.readUInt32LE(at + 42),
      });
    at +=
      46 + nameLength + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
  }

  return entries;
}

export async function openZip(filePath) {
  const file = await fs.open(filePath);
  let entries;
  try {
    entries = await listOf(file);
  } catch (err) {
    await file.close();
    throw err;
  }
  return {
    entries,
    /** The bytes of one file, checked against what the zip says about it. */
    async read({ name, method, crc, packed, size: wanted, header }) {
      const local = await readAt(file, header, 30);
      const start =
        header + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      const raw = await readAt(file, start, packed);
      if (method !== STORED && method !== DEFLATED)
        throw new Error(`${name} is packed in a way this cannot read`);
      const data =
        method === DEFLATED
          ? await inflate(raw, { maxOutputLength: wanted || 1 })
          : raw;
      if (data.length !== wanted || zlib.crc32(data) !== crc)
        throw new Error(`${name} is damaged`);
      return data;
    },
    close: () => file.close(),
  };
}

function checkName(name) {
  const parts = name.split("/");
  if (
    path.posix.isAbsolute(name) ||
    /[\\:\0]/.test(name) ||
    parts.includes("..")
  )
    throw new Error(`The zip has a file with a bad name: ${name}`);
}

async function readAt(file, position, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error("The zip ends too early");
  return buffer;
}
