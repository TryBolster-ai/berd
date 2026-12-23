import fs from "node:fs";
import path from "node:path";
import { createFolder } from "./build/folder.mjs";
import { prepare } from "./build/prepare.mjs";
import { SOURCE_FILE, sourceZip } from "./build/source.mjs";

/* Makes office/dist, which server/office.mjs gives out. Run it with
   `node office/build.mjs`; nothing has to be installed. The first time it fetches
   625 MB and takes some minutes, after that a second. With the name of another folder it
   goes there, so that someone can try a change while others use the first one.

   Everything but the first page goes into a folder named after what is in it. So
   browsers can keep it for good, and a new version is a new address. The same sources
   give the same folder. */

const HERE = import.meta.dirname;
const SRC = path.join(HERE, "src");
const DIST = path.resolve(process.argv[2] ?? path.join(HERE, "dist"));
const CACHE = path.join(HERE, ".cache");
/** Filled here and moved when it is whole, so a build that fails leaves the old one. Two
    can run at the same time. */
const NEXT = path.join(CACHE, `next-${process.pid}`);
const HOST_PAGE = "host.html";

if (!RegExp.escape)
  throw new Error(
    `This needs Node 24 or later, and this is ${process.version}.`,
  );

fs.rmSync(NEXT, { recursive: true, force: true });
const folder = createFolder(path.join(NEXT, "all"));
folder.takeOver(await prepare(CACHE));
for (const name of fs.readdirSync(SRC, { recursive: true })) {
  const file = path.join(SRC, name);
  if (name !== HOST_PAGE && fs.statSync(file).isFile())
    folder.put(`hq/${name.split(path.sep).join("/")}`, fs.readFileSync(file));
}
folder.put("LICENSE.txt", fs.readFileSync(path.join(HERE, "LICENSE")));
folder.put(SOURCE_FILE, await sourceZip());
await folder.compress();

const version = folder.version();
fs.renameSync(path.join(NEXT, "all"), path.join(NEXT, version));
const page = fs.readFileSync(path.join(SRC, HOST_PAGE), "utf8");
fs.writeFileSync(
  path.join(NEXT, HOST_PAGE),
  page.replaceAll("{version}", version),
);
fs.rmSync(DIST, { recursive: true, force: true });
fs.renameSync(NEXT, DIST);
console.log(`${DIST} has version ${version} with ${folder.count()} files`);
