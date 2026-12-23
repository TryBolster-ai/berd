import fs from "node:fs";
import path from "node:path";
import { pack, writeZip } from "../src/files/zip.js";

/* The source code of this part in one file. Under the AGPL whoever uses the editors over
   a network may have the source code of what runs there, also when they never see the
   repository that HQ is built from. "About" in the editors links to it. */

const OFFICE = path.join(import.meta.dirname, "..");
const PARTS = ["LICENSE", "README.md", "build.mjs", "build", "src"];

export const SOURCE_FILE = "source.zip";

export async function sourceZip() {
  const files = PARTS.flatMap((part) => {
    if (!fs.statSync(path.join(OFFICE, part)).isDirectory()) return [part];
    return fs
      .readdirSync(path.join(OFFICE, part), { recursive: true })
      .map((name) => path.join(part, name))
      .filter((name) => fs.statSync(path.join(OFFICE, name)).isFile());
  });
  const packed = new Map();
  for (const file of files.map((f) => f.split(path.sep).join("/")).sort())
    packed.set(
      `office/${file}`,
      await pack(fs.readFileSync(path.join(OFFICE, file))),
    );
  return writeZip(packed);
}
