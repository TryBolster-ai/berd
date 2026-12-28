import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* The HQ server runs from its source, so its image needs the packages it imports and
   nothing of the app's build tools. server/package.json is that list, in exactly the
   versions that are installed here: the browser and the server must read a page with
   the same code, or one drops what the other wrote.

   Run it after adding a package to the server or updating one:
   `node scripts/server-packages.mjs`. A server test fails until that is done. */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SERVER = path.join(ROOT, "server");
const IMPORTS =
  /(?:^import\s+|^(?:import|export)\b[^;"]*?\sfrom\s+|\bimport\()"([^."/][^"]*)"/gm;

/* Imported by a package and not by the server itself. */
const PEERS = ["katex"];

const packageOf = (name) =>
  name
    .split("/")
    .slice(0, name.startsWith("@") ? 2 : 1)
    .join("/");

const lockPackages = () =>
  JSON.parse(fs.readFileSync(path.join(SERVER, "package-lock.json"), "utf8"))
    .packages ?? {};

const installed = (name) => {
  for (const base of [ROOT, SERVER]) {
    const manifest = path.join(base, "node_modules", name, "package.json");
    if (fs.existsSync(manifest)) {
      return JSON.parse(fs.readFileSync(manifest, "utf8")).version;
    }
  }
  const locked = lockPackages()[`node_modules/${name}`]?.version;
  if (locked) return locked;
  throw new Error(
    `Package "${name}" is not installed in root or server node_modules and not pinned in server/package-lock.json`,
  );
};

/** What server/package.json should say. */
export function serverPackages() {
  const names = new Set(PEERS);
  for (const file of fs.readdirSync(SERVER, { recursive: true })) {
    if (!file.endsWith(".mjs") || /^(tests|node_modules)\//.test(file))
      continue;
    const source = fs.readFileSync(path.join(SERVER, file), "utf8");
    for (const [, name] of source.matchAll(IMPORTS))
      if (!name.startsWith("node:")) names.add(packageOf(name));
  }
  return {
    name: "bolster-hq-server",
    private: true,
    type: "module",
    dependencies: Object.fromEntries(
      [...names].sort().map((name) => [name, installed(name)]),
    ),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(
    path.join(SERVER, "package.json"),
    `${JSON.stringify(serverPackages(), null, 2)}\n`,
  );
  execFileSync(
    "npm",
    [
      "install",
      "--package-lock-only",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--registry=https://registry.npmjs.org",
    ],
    { cwd: SERVER, stdio: "inherit" },
  );
}
