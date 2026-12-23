/* What a font file says about itself. Every font carries its names, its owner and its
   licence in a table called "name". */

const KEPT = { 0: "copyright", 1: "family", 13: "licence", 14: "licenceUrl" };
const MACINTOSH = 1;

/** @returns {{copyright?: string, family?: string, licence?: string, licenceUrl?: string}} */
export function namesIn(font) {
  const tables = font.readUInt16BE(4);
  let at = -1;
  for (let i = 0; i < tables; i++) {
    const record = 12 + i * 16;
    if (font.toString("latin1", record, record + 4) === "name")
      at = font.readUInt32BE(record + 8);
  }
  if (at < 0) return {};
  const names = {};
  const count = font.readUInt16BE(at + 2);
  const texts = at + font.readUInt16BE(at + 4);
  for (let i = 0; i < count; i++) {
    const record = at + 6 + i * 12;
    const key = KEPT[font.readUInt16BE(record + 6)];
    if (!key || names[key]) continue;
    const start = texts + font.readUInt16BE(record + 10);
    const raw = font.subarray(start, start + font.readUInt16BE(record + 8));
    names[key] =
      font.readUInt16BE(record) === MACINTOSH
        ? raw.toString("latin1")
        : Buffer.from(raw).swap16().toString("utf16le");
  }
  return names;
}
