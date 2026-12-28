#!/usr/bin/env node
// Lists what the installed app offers to HQ's screens: its commands, permissions, network
// addresses and the versions of what it runs. Goes into src-tauri/shell-offers.json, which
// is in the app, and in each release of the screens.
//
// Screens update by themselves and the app around them does not. So screens that need
// something an installed app does not have would break there. The app compares both lists
// and leaves out a release that needs more than it offers.
//
// This only sees that something is new, by its name. Something that keeps its name and
// works in another way needs a new name, or older apps take screens that do not fit.
//
//   node scripts/release/client/shell-offers.mjs           writes the list
//   node scripts/release/client/shell-offers.mjs --check   fails when it is not current
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
export const OFFERS_FILE = "src-tauri/shell-offers.json";

/** Commands whose callers gracefully fall back on older installed shells, so adding them
    must not block OTA updates with "This update needs a new installer". */
const OPTIONAL_COMMANDS = new Set([
  "hq_pull_latest_workspace",
  "git_pull_base_branch",
]);

/** The commands every build of the app has. Not those behind a Cargo feature: screens
    call them only in a build that turns on the same feature. */
export function commandsIn(source) {
  const list = source.match(/generate_handler!\[([\s\S]*?)\n\s*\]\)/)?.[1];
  if (!list) throw new Error("lib.rs has no generate_handler![…] any more");
  const commands = [];
  let optional = false;
  for (const line of list.split("\n").map((l) => l.trim())) {
    if (line.startsWith("#[cfg(feature")) optional = true;
    const name = line.match(/^(?:\w+::)*(\w+),?$/)?.[1];
    if (!name) continue;
    if (!optional && !OPTIONAL_COMMANDS.has(name)) commands.push(name);
    optional = false;
  }
  return commands;
}

const sourcesOf = (value) =>
  Array.isArray(value) ? value : String(value).split(/\s+/).filter(Boolean);

export function shellOffers(root = ROOT) {
  const read = (file) => readFileSync(path.join(root, file), "utf8");
  const json = (file) => JSON.parse(read(file));
  const offers = commandsIn(read("src-tauri/src/lib.rs")).map(
    (name) => `command:${name}`,
  );

  const capabilities = "src-tauri/capabilities";
  for (const file of readdirSync(path.join(root, capabilities))) {
    const { identifier, permissions } = json(`${capabilities}/${file}`);
    for (const permission of permissions) {
      const { identifier: id, allow } =
        typeof permission === "string"
          ? { identifier: permission }
          : permission;
      const base = `permission:${identifier}:${id}`;
      if (allow)
        for (const a of allow) offers.push(`${base}:${Object.values(a)}`);
      else offers.push(base);
    }
  }

  const { security } = json("src-tauri/tauri.conf.json").app;
  for (const [directive, sources] of Object.entries(security.csp))
    for (const source of sourcesOf(sources))
      offers.push(`csp:${directive} ${source}`);
  for (const scope of security.assetProtocol.scope)
    offers.push(`files:${scope}`);

  // The app has one half of these and the screens the other. A build of the app fails
  // unless both have the same major and minor version, so this half says enough.
  const tauri = "node_modules/@tauri-apps";
  for (const name of readdirSync(path.join(root, tauri)))
    if (name === "api" || name.startsWith("plugin-")) {
      const { version } = json(`${tauri}/${name}/package.json`);
      offers.push(`tauri:${name} ${version.split(".", 2).join(".")}`);
    }

  offers.push(`goose:${json("goose-backend.lock.json").commit}`);
  const protocol = read("src-tauri/plugins/berdctl/src/discovery.rs").match(
    /PROTOCOL_VERSION: u32 = (\d+)/,
  )?.[1];
  if (!protocol)
    throw new Error("discovery.rs has no PROTOCOL_VERSION any more");
  offers.push(`berdctl:${protocol}`);
  return [...new Set(offers)].sort();
}

export const asFile = (offers) => `${JSON.stringify(offers, null, 2)}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.join(ROOT, OFFERS_FILE);
  const wanted = asFile(shellOffers());
  if (!process.argv.includes("--check")) writeFileSync(file, wanted);
  else if (readFileSync(file, "utf8") !== wanted) {
    console.error(
      `${OFFERS_FILE} is not current. Run: node scripts/release/client/shell-offers.mjs`,
    );
    process.exit(1);
  }
}
