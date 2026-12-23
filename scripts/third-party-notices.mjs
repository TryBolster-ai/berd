#!/usr/bin/env node
/* Writes the licenses of every package in the app to one text file, next to the app
   itself. Most of them ask for that when their code is passed on, and the PDF viewer
   and the fonts bring notices of others along, such as those of PDFium.

   Usage: node scripts/third-party-notices.mjs dist/third-party-notices.txt

   It lists what is installed for the app and not what ends up in it, so it says rather
   too much than too little. The editors for office files are a program of their own and
   have their license in office/LICENSE. */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const LICENSE_FILE =
  /^(licen[cs]es?|copying|notices?|third[-_]party[-_]\w+)\b/i;

/** The license files of a package, also those in a folder of that name. */
function licensesIn(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => LICENSE_FILE.test(entry.name))
    .flatMap((entry) => {
      const at = path.join(dir, entry.name);
      return entry.isDirectory()
        ? readdirSync(at).map((name) => path.join(at, name))
        : [at];
    })
    .map((file) => readFileSync(file, "utf8").trim());
}

/** Every package with its license, in the order of their names. */
function noticesOf(byLicense) {
  const byText = new Map();
  for (const { name, versions, paths, license, author } of Object.values(
    byLicense,
  ).flat()) {
    const texts = [...new Set(paths.flatMap(licensesIn))];
    const text = texts.join("\n\n") || `License: ${license}`;
    const by = texts.length === 0 && author ? `, by ${author}` : "";
    const line = `${name} ${versions.join(", ")}${by}`;
    byText.set(text, [...(byText.get(text) ?? []), line]);
  }
  return [...byText]
    .map(([text, names]) => ({ names: names.sort(), text }))
    .sort((a, b) => a.names[0].localeCompare(b.names[0]))
    .map(({ names, text }) => `${names.join("\n")}\n\n${text}\n`)
    .join(`\n${"-".repeat(80)}\n\n`);
}

const [out] = process.argv.slice(2);
if (!out) throw new Error("Say which file to write");
const listed = execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
writeFileSync(
  out,
  `Bolster HQ contains software by others, under these licenses.\n\n${noticesOf(JSON.parse(listed))}`,
);
