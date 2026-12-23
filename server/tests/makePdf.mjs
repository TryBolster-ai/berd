import crypto from "node:crypto";
import zlib from "node:zlib";

/* Small PDFs for tests, written by hand so that no file has to be stored here. */

const PAD = Buffer.from(
  "28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a",
  "hex",
);
const md5 = (...parts) =>
  crypto.createHash("md5").update(Buffer.concat(parts)).digest();

/** Node has it no more, and old locked PDFs use nothing else. */
function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  let j = 0;
  return Buffer.from(data).map((byte) => {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    return byte ^ s[(s[i] + s[j]) & 255];
  });
}

const hex = (buffer) => `<${buffer.toString("hex")}>`;
const text = (words) => `(${words.replace(/[\\()]/g, "\\$&")})`;

/**
 * @param pages the words on each page, null for a page without any, as from a scanner
 * @param fields text fields of a form, by name
 * @param lockedWith a password that is needed to open it
 * @param isPacked compresses the pages, so that a small file can hold a lot
 */
export function makePdf({
  pages = ["Hello"],
  fields = {},
  lockedWith,
  isPacked = false,
}) {
  const objects = [];
  const add = (body) => objects.push(body);
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`);
  const names = Object.keys(fields);
  const firstField = 4 + pages.length * 2;
  const refs = names.map((_, i) => `${firstField + i} 0 R`).join(" ");
  add(
    `<</Type/Catalog/Pages 2 0 R${names.length ? `/AcroForm<</Fields[${refs}]/DA(/F1 12 Tf 0 g)/DR<</Font<</F1 3 0 R>>>>>>` : ""}>>`,
  );
  add(`<</Type/Pages/Kids[${kids.join(" ")}]/Count ${pages.length}>>`);
  add("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
  pages.forEach((words, i) => {
    add(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${5 + i * 2} 0 R/Resources<</Font<</F1 3 0 R>>>>${i === 0 && refs ? `/Annots[${refs}]` : ""}>>`,
    );
    add({
      stream: words
        ? `BT /F1 12 Tf 72 700 Td ${text(words)} Tj ET`
        : "0.5 g 0 0 612 792 re f",
    });
  });
  for (const name of names)
    add(
      `<</Type/Annot/Subtype/Widget/FT/Tx/T${text(name)}/V${text(fields[name])}/Rect[72 600 300 620]/P 4 0 R/F 4>>`,
    );

  const id = Buffer.alloc(16, 7);
  let lock = null;
  if (lockedWith) {
    const word = Buffer.concat([Buffer.from(lockedWith), PAD]).subarray(0, 32);
    const O = rc4(md5(word).subarray(0, 5), word);
    const P = Buffer.alloc(4);
    P.writeInt32LE(-4);
    const key = md5(word, O, P, id).subarray(0, 5);
    lock = {
      dict: `<</Filter/Standard/V 1/R 2/O${hex(O)}/U${hex(rc4(key, PAD))}/P -4>>`,
      of: (n, data) =>
        rc4(
          md5(key, Buffer.from([n & 255, n >> 8, 0, 0, 0])).subarray(0, 10),
          data,
        ),
    };
  }

  const out = [Buffer.from("%PDF-1.4\n")];
  const at = [];
  const size = () => out.reduce((sum, b) => sum + b.length, 0);
  const write = (n, body) => {
    at[n] = size();
    if (body.stream === undefined) {
      out.push(Buffer.from(`${n} 0 obj\n${body}\nendobj\n`));
      return;
    }
    const plain = isPacked
      ? zlib.deflateSync(body.stream)
      : Buffer.from(body.stream);
    const data = lock ? lock.of(n, plain) : plain;
    out.push(
      Buffer.from(
        `${n} 0 obj\n<</Length ${data.length}${isPacked ? "/Filter/FlateDecode" : ""}>>\nstream\n`,
      ),
      data,
      Buffer.from("\nendstream\nendobj\n"),
    );
  };
  objects.forEach((body, i) => {
    write(i + 1, body);
  });
  if (lock) write(objects.length + 1, lock.dict);
  const start = size();
  const count = at.length;
  const rows = at
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`);
  out.push(
    Buffer.from(
      `xref\n0 ${count}\n0000000000 65535 f \n${rows.join("")}trailer\n<</Size ${count}/Root 1 0 R/ID[${hex(id)}${hex(id)}]${lock ? `/Encrypt ${count - 1} 0 R` : ""}>>\nstartxref\n${start}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(out);
}
