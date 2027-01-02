// Bolster's licensed font and icons, for a Bolster HQ build.
//
// Why they are copied in: this repository is public and neither licence allows
// redistribution, so the output is gitignored and comes from the private
// costcertified-js checkout instead. Set BOLSTER_BRAND_SOURCE when that checkout
// (with its node_modules installed) is not at ~/repos/costcertified-js.
//
// Only what HQ uses is taken: the four Cera Pro files bolster-hq.css declares,
// and the Font Awesome Pro light glyphs named in brand-icons.json. A build without
// them still works, showing Inter and the free icons instead.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const FONTS = [
  "Cera-Pro-Light.woff2",
  "Cera-Pro-Regular.woff2",
  "Cera-Pro-Regular-Italic.woff2",
  "Cera-Pro-Medium.woff2",
];

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const FONTS_IN_BUILD = "assets/fonts/cera-pro";
const FONT_FOLDER = `public/${FONTS_IN_BUILD}`;
const ICON_NAMES = "src/features/bolster-hq/brand-icons.json";
const ICONS = "src/features/bolster-hq/brand-icons.generated.json";

export const brandSource = () =>
  process.env.BOLSTER_BRAND_SOURCE || join(homedir(), "repos/costcertified-js");

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

/** Which licensed icons this checkout lacks or has under an older name, by HQ's name
    for them. Null when it has none at all, which is how anyone outside Bolster builds. */
export function missingIcons(repo = REPO) {
  if (!existsSync(join(repo, ICONS))) return null;
  const icons = read(join(repo, ICONS));
  return Object.entries(read(join(repo, ICON_NAMES)))
    .filter(
      ([key, name]) =>
        ![icons[key]?.iconName, ...(icons[key]?.icon[2] ?? [])].includes(name),
    )
    .map(([key]) => key);
}

/** Whether a finished build has the licensed font, and so the icons, which come with it. */
export const isBranded = (dist) =>
  FONTS.every((file) => existsSync(join(dist, FONTS_IN_BUILD, file)));

export function stageBrandAssets({ source = brandSource(), repo = REPO } = {}) {
  const fontTarget = join(repo, FONT_FOLDER);
  mkdirSync(fontTarget, { recursive: true });
  for (const file of FONTS) {
    copyFileSync(
      join(source, "src/assets/fonts/cera-pro", file),
      join(fontTarget, file),
    );
  }

  const { fal } = createRequire(join(source, "package.json"))(
    "@fortawesome/pro-light-svg-icons",
  );
  const lightIcons = new Map(
    Object.values(fal).flatMap((icon) =>
      [icon.iconName, ...icon.icon[2]].map((name) => [name, icon]),
    ),
  );
  const icons = Object.fromEntries(
    Object.entries(read(join(repo, ICON_NAMES))).map(([key, name]) => {
      const icon = lightIcons.get(name);
      // Stop rather than ship one solid icon among light ones.
      if (!icon) throw new Error(`No Font Awesome light icon named "${name}"`);
      return [key, icon];
    }),
  );
  writeFileSync(join(repo, ICONS), JSON.stringify(icons));
  return { fonts: FONTS.length, icons: Object.keys(icons).length };
}

/** Brings the licensed font and icons in when this checkout has none, or has them from
    before an icon was added. Says whether it did.

    A new worktree starts without them, because they are gitignored. That used to need
    `pnpm brand:assets` by hand, so an app started from one showed solid icons and
    looked like another version of Bolster HQ. Where there is no costcertified-js
    checkout, as in the release's own build, it leaves everything as it is. */
export function bringBrandAssets({ source = brandSource(), repo = REPO } = {}) {
  const complete =
    missingIcons(repo)?.length === 0 &&
    FONTS.every((file) => existsSync(join(repo, FONT_FOLDER, file)));
  if (complete || !existsSync(join(source, "package.json"))) return false;
  stageBrandAssets({ source, repo });
  return true;
}
