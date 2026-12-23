import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { compress } from "./compress.mjs";

const LIST = "files.json";

/** A folder that is being filled. It remembers a hash of every file, for the name of the
    version, and which files still need a compressed copy. */
export function createFolder(root) {
  const hashes = {};
  const uncompressed = [];
  return {
    /** @param packed the compressed copy, when there is one already */
    put(name, data, packed) {
      const target = path.join(root, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
      hashes[name] = createHash("sha256").update(data).digest("hex");
      if (packed) fs.writeFileSync(`${target}.br`, packed);
      else uncompressed.push(target);
    },
    /** Takes over a folder that `keepList` was called for. */
    takeOver(other) {
      fs.cpSync(other, root, {
        recursive: true,
        mode: fs.constants.COPYFILE_FICLONE,
      });
      const list = path.join(root, LIST);
      Object.assign(hashes, JSON.parse(fs.readFileSync(list, "utf8")));
      fs.rmSync(list);
    },
    compress: () => compress(uncompressed),
    keepList: () =>
      fs.writeFileSync(path.join(root, LIST), JSON.stringify(hashes)),
    count: () => Object.keys(hashes).length,
    /** The same for the same files, whatever made them. */
    version() {
      const all = createHash("sha256");
      for (const name of Object.keys(hashes).sort())
        all.update(`${name} ${hashes[name]}\n`);
      return all.digest("hex").slice(0, 12);
    },
  };
}
