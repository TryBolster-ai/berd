import { FileError } from "../errors.mjs";

/* A preview is drawn by a browser, and a browser sends what it likes. This looks at the
   bytes themselves before anyone else's browser is asked to show them: that it is a
   still picture, of a kind every browser knows, and small. A few bytes can say that they
   are a picture of a billion dots, and everybody who opened the folder would run out of
   memory. Whether it looks like the file nobody can check here, which is why only
   someone who may change the file can send one. */

/** What a browser makes is about 20 KB. */
const MOST_BYTES = 64 * 1024;
const LONGEST_SIDE = 1_024;

const text = (bytes, at, length) => bytes.toString("latin1", at, at + length);

/** The three forms of WebP. Those that move are not among them. */
function webp(bytes) {
  if (text(bytes, 0, 4) !== "RIFF" || text(bytes, 8, 4) !== "WEBP") return null;
  const size = (width, height) => ({ mime: "image/webp", width, height });
  switch (text(bytes, 12, 4)) {
    case "VP8 ":
      return size(
        bytes.readUInt16LE(26) & 0x3fff,
        bytes.readUInt16LE(28) & 0x3fff,
      );
    case "VP8L": {
      const packed = bytes.readUInt32LE(21);
      return size((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
    }
    case "VP8X":
      return bytes[20] & 2
        ? null
        : size(bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1);
    default:
      return null;
  }
}

/** Not every browser can write WebP. Those that cannot send this. */
function jpeg(bytes) {
  if (bytes.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (bytes[at] === 0xff) {
    const kind = bytes[at + 1];
    // C4, C8 and CC are in the same row and say something else.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind))
      return {
        mime: "image/jpeg",
        width: bytes.readUInt16BE(at + 7),
        height: bytes.readUInt16BE(at + 5),
      };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

/** What kind of picture it is. Throws when it is none that can be a preview. */
export function readPicture(bytes) {
  let found = null;
  try {
    found = webp(bytes) ?? jpeg(bytes);
  } catch (err) {
    // It ends before it has said how large it is.
    if (!(err instanceof RangeError)) throw err;
  }
  const fits = (side) => side > 0 && side <= LONGEST_SIDE;
  if (
    !found ||
    bytes.length > MOST_BYTES ||
    !fits(found.width) ||
    !fits(found.height)
  )
    throw new FileError("A preview is one small WebP or JPEG picture");
  return found;
}
