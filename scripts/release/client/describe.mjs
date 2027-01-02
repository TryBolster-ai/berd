#!/usr/bin/env node
// The last step of `pnpm build`: says which release of HQ's screens this is, so that a tab
// or an app that is open can tell when there is a newer one, and an app can fetch it.
//
//   release.json         which release it is. Asked for every few minutes, so it is tiny.
//   release-files.json   every file with its hash, and what the release needs of the app.
//                        An app downloads only the files it does not have.
//   index.html           says which release it belongs to, for the screens themselves.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { isBranded } from "../../brand/assets.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
export const RELEASE = "release.json";
export const RELEASE_FILES = "release-files.json";
export const SIGNATURE = `${RELEASE_FILES}.sig`;
const OURS = new Set([RELEASE, RELEASE_FILES, SIGNATURE]);
const MARK = /\s*<meta name="hq-release"[^>]*>/;

const sha256 = (data) => createHash("sha256").update(data);
const hex = (data) => sha256(data).digest("hex");

/** The hashes a page's own scripts are allowed by. The app works them out for the screens
    it was built with, and cannot for those that it downloads. */
export const inlineScripts = (html) =>
  [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, code]) =>
      `'sha256-${sha256(code.replaceAll("\r\n", "\n")).digest("base64")}'`,
  );

async function filesIn(dist) {
  const entries = await readdir(dist, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => path.relative(dist, path.join(e.parentPath, e.name)))
    .map((name) => name.split(path.sep).join("/"))
    .filter((name) => !OURS.has(name))
    .sort();
}

/**
 * When the newest commit of main that is in this build was made. That says which of two
 * builds is the newer one. The time of the build does not: an app built today from last
 * week's code would never be offered this week's release, and would undo it when someone
 * installs that app. A build from another branch counts as the main that it started from.
 *
 * @param given in seconds, where a build has no git: the one of the website, in Docker
 */
export function committedAtOf(given, root = ROOT) {
  if (given) return Number(given) * 1000;
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    const commit = git("merge-base", "HEAD", "origin/main");
    return Number(git("log", "-1", "--format=%ct", commit)) * 1000;
  } catch {
    return Date.now();
  }
}

/**
 * The Mac app that GitHub builds is public, so it cannot have Bolster's licensed font and
 * icons. HQ's own release of the same commit does. An app only takes a release that is newer
 * than its own screens, and would have shown the free font and icons until the next one. So
 * screens without them count as a moment older than the release of their commit.
 */
export const asOldAs = (dist, committedAt) =>
  isBranded(dist) ? committedAt : committedAt - 1;

/**
 * @param needs what these screens may use of the app, see shell-offers.mjs
 * @param committedAt which of two releases is the newer one
 */
export async function describe(dist, { needs, committedAt }) {
  const at = (name) => path.join(dist, name);
  const names = await filesIn(dist);
  const page = (await readFile(at("index.html"), "utf8")).replace(MARK, "");
  const contents = new Map(
    await Promise.all(
      names.map(async (name) => [
        name,
        name === "index.html" ? Buffer.from(page) : await readFile(at(name)),
      ]),
    ),
  );
  // Of the content, so that a release that changes nothing on the screens is not one more
  // update. Without the mark, which has this in it.
  const id = hex(
    names.map((name) => `${hex(contents.get(name))} ${name}\n`).join(""),
  ).slice(0, 16);

  const marked = page.replace(
    /<head>/,
    `<head>\n    <meta name="hq-release" content="${id}" data-committed-at="${committedAt}" />`,
  );
  if (marked === page) throw new Error("index.html has no <head>");
  await writeFile(at("index.html"), marked);
  contents.set("index.html", Buffer.from(marked));

  const files = {};
  const scripts = {};
  for (const name of names) {
    const data = contents.get(name);
    files[name] = { sha256: hex(data), size: data.length };
    if (name.endsWith(".html")) scripts[name] = inlineScripts(String(data));
  }
  await writeFile(at(RELEASE), JSON.stringify({ id, committedAt }));
  await writeFile(
    at(RELEASE_FILES),
    JSON.stringify({ id, committedAt, needs, files, scripts }),
  );
  return { id, committedAt, count: names.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = path.resolve(process.argv[2] ?? "dist");
  const offers = new URL(
    "../../../src-tauri/shell-offers.json",
    import.meta.url,
  );
  if (!existsSync(offers))
    throw new Error("src-tauri/shell-offers.json is gone");
  const { id, count } = await describe(dist, {
    needs: JSON.parse(await readFile(offers, "utf8")),
    committedAt: asOldAs(dist, committedAtOf(process.env.HQ_COMMITTED_AT)),
  });
  console.log(`Release ${id}, ${count} files`);
}
