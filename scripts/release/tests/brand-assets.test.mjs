import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { bringBrandAssets, missingIcons } from "../../brand/assets.mjs";

const ICONS = "src/features/bolster-hq/brand-icons.generated.json";
let folder;
let repo;
let source;

const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const names = (icons) =>
  put(
    join(repo, "src/features/bolster-hq/brand-icons.json"),
    JSON.stringify(icons),
  );

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "brand-assets-"));
  repo = join(folder, "berd");
  source = join(folder, "costcertified-js");
  names({ box: "cube" });
  put(join(source, "package.json"), "{}");
  for (const weight of ["Light", "Regular", "Regular-Italic", "Medium"])
    put(join(source, `src/assets/fonts/cera-pro/Cera-Pro-${weight}.woff2`), "");
  put(
    join(source, "node_modules/@fortawesome/pro-light-svg-icons/index.js"),
    `exports.fal = {
      faCube: { prefix: "fal", iconName: "cube", icon: [1, 1, [], "", ""] },
      faBrush: { prefix: "fal", iconName: "paintbrush", icon: [1, 1, ["paint-brush"], "", ""] },
    };`,
  );
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

test("a new worktree gets the licensed icons and fonts by itself, once", () => {
  expect(missingIcons(repo)).toBeNull();
  expect(bringBrandAssets({ source, repo })).toBe(true);
  expect(missingIcons(repo)).toEqual([]);
  expect(JSON.parse(readFileSync(join(repo, ICONS), "utf8")).box.prefix).toBe(
    "fal",
  );
  expect(
    existsSync(join(repo, "public/assets/fonts/cera-pro/Cera-Pro-Light.woff2")),
  ).toBe(true);
  expect(bringBrandAssets({ source, repo })).toBe(false);
});

test("icons from before one was added are brought up to date", () => {
  bringBrandAssets({ source, repo });
  names({ box: "cube", brush: "paint-brush" });
  expect(missingIcons(repo)).toEqual(["brush"]);
  expect(bringBrandAssets({ source, repo })).toBe(true);
  expect(missingIcons(repo)).toEqual([]);
});

test("without Bolster's checkout HQ is built with the free icons", () => {
  expect(bringBrandAssets({ source: join(folder, "none"), repo })).toBe(false);
  expect(existsSync(join(repo, ICONS))).toBe(false);
});

test("an icon the light set does not have stops it", () => {
  names({ box: "no-such-icon" });
  expect(() => bringBrandAssets({ source, repo })).toThrow("no-such-icon");
});
