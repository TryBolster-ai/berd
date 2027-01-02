import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  asOldAs,
  committedAtOf,
  describe as describeBuild,
  RELEASE,
  RELEASE_FILES,
  SIGNATURE,
} from "../client/describe.mjs";
import {
  asFile,
  commandsIn,
  OFFERS_FILE,
  shellOffers,
} from "../client/shell-offers.mjs";
import { isSignedBy, sign } from "../client/sign.mjs";

const ROOT = path.resolve(import.meta.dirname, "../../..");
let dist;
const file = (name) => path.join(dist, name);
const read = (name) => readFileSync(file(name), "utf8");
const json = (name) => JSON.parse(read(name));
const describe = (more) =>
  describeBuild(dist, { needs: ["command:a"], ...more });

beforeEach(() => {
  dist = mkdtempSync(path.join(tmpdir(), "hq-dist-"));
  mkdirSync(file("assets"));
  writeFileSync(
    file("index.html"),
    '<html><head><script>let a = 1;</script><script type="module" src="/assets/a.js"></script></head></html>',
  );
  writeFileSync(file("assets/a.js"), "a();");
});
afterEach(() => rmSync(dist, { recursive: true }));

test("an app without the licensed font takes the release of its own commit, which has it", () => {
  expect(asOldAs(dist, 5)).toBe(4);
  mkdirSync(file("assets/fonts/cera-pro"), { recursive: true });
  for (const weight of ["Light", "Regular", "Regular-Italic", "Medium"])
    writeFileSync(file(`assets/fonts/cera-pro/Cera-Pro-${weight}.woff2`), "");
  expect(asOldAs(dist, 5)).toBe(5);
});

test("the list of what the app offers is current", () => {
  // Run `node scripts/release/client/shell-offers.mjs` when this fails.
  expect(readFileSync(path.join(ROOT, OFFERS_FILE), "utf8")).toBe(
    asFile(shellOffers()),
  );
});

test("only commands that every build has are offered", () => {
  expect(
    commandsIn(`x.invoke_handler(tauri::generate_handler![
            commands::a::one,
            #[cfg(feature = "block-x")]
            commands::a::two,
            #[cfg(target_os = "macos")]
            commands::a::three,
            four,
        ])`),
  ).toEqual(["one", "three", "four"]);
});

test("a build says which release it is, and what is in it", async () => {
  const { id } = await describe({ committedAt: 5 });
  expect(json(RELEASE)).toEqual({ id, committedAt: 5 });
  expect(read("index.html")).toContain(
    `<meta name="hq-release" content="${id}" data-committed-at="5" />`,
  );
  const { files, needs, scripts } = json(RELEASE_FILES);
  expect(needs).toEqual(["command:a"]);
  expect(Object.keys(files)).toEqual(["assets/a.js", "index.html"]);
  for (const [name, { sha256, size }] of Object.entries(files)) {
    expect(sha256).toBe(createHash("sha256").update(read(name)).digest("hex"));
    expect(size).toBe(read(name).length);
  }
  const code = createHash("sha256").update("let a = 1;").digest("base64");
  expect(scripts["index.html"]).toEqual([`'sha256-${code}'`]);
});

test("a release with the same screens is the same release", async () => {
  const { id } = await describe({ committedAt: 5 });
  expect((await describe({ committedAt: 6 })).id).toBe(id);
  expect(read("index.html").match(/hq-release/g)).toHaveLength(1);
  writeFileSync(file("assets/a.js"), "b();");
  expect((await describe({ committedAt: 7 })).id).not.toBe(id);
});

test("only the key of the app signs a release for it", async () => {
  const make = (name) => {
    execFileSync(
      path.join(ROOT, "node_modules/.bin/tauri"),
      ["signer", "generate", "--ci", "-w", file(name)],
      { stdio: "ignore" },
    );
    const [key, publicKey] = [read(name), read(`${name}.pub`)];
    rmSync(file(name));
    rmSync(file(`${name}.pub`));
    return { key, publicKey };
  };
  const [ours, theirs] = [make("ours"), make("theirs")];
  const { id } = await describe({ committedAt: 5 });
  // Nothing fails then: HQ is released, and only the apps do not get it.
  for (const publicKey of [ours.publicKey, ""]) {
    expect(sign(dist, { key: theirs.key, publicKey })).toBe(false);
    expect(json(RELEASE).signed).toBeUndefined();
    expect(existsSync(file(SIGNATURE))).toBe(false);
  }

  expect(sign(dist, ours)).toBe(true);
  expect(json(RELEASE)).toEqual({ id, committedAt: 5, signed: true });
  const said = [read(SIGNATURE), Buffer.from(read(RELEASE_FILES))];
  expect(isSignedBy(ours.publicKey, ...said)).toBe(true);
  expect(isSignedBy(theirs.publicKey, ...said)).toBe(false);
  expect(isSignedBy("", ...said)).toBe(false);
  // Described anew, it is no longer signed.
  await describe({ committedAt: 6 });
  expect(json(RELEASE).signed).toBeUndefined();
});

test("a damaged key does not stop the release", async () => {
  await describe({ committedAt: 5 });
  const said = execFileSync(
    process.execPath,
    [path.join(ROOT, "scripts/release/client/sign.mjs"), dist],
    {
      env: { ...process.env, HQ_UPDATE_KEY: "damaged" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  expect(said).toContain("Apps are not offered this release");
  expect(json(RELEASE).signed).toBeUndefined();
  expect(existsSync(file(SIGNATURE))).toBe(false);
});

test("a build is as new as the code of main that is in it", () => {
  expect(committedAtOf("1700000000")).toBe(1_700_000_000_000);

  const git = (at, ...args) =>
    execFileSync("git", ["-C", dist, ...args], {
      stdio: "ignore",
      env: {
        ...process.env,
        GIT_COMMITTER_DATE: `${at} +0000`,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t",
      },
    });
  const commit = (at) => git(at, "commit", "--allow-empty", "-m", "x");
  git(1_700_000_000, "init");
  commit(1_700_000_100);
  git(1_700_000_100, "update-ref", "refs/remotes/origin/main", "HEAD");
  // Not on main yet, and main went on without it.
  commit(1_700_000_200);
  expect(committedAtOf(undefined, dist)).toBe(1_700_000_100_000);
});
