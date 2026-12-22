// Brings Bolster's licensed font and icons into the Bolster HQ build.
//
// Why a copy step: this repository is public and neither licence allows
// redistribution, so the output is gitignored and comes from the private
// costcertified-js checkout instead. Set BOLSTER_BRAND_SOURCE when that checkout
// (with its node_modules installed) is not at ~/repos/costcertified-js.
//
// Only what HQ uses is taken: the four Cera Pro files bolster-hq.css declares,
// and the Font Awesome Pro light glyphs named in brand-icons.json. A build that
// skips this step still works, showing Inter and the free icons instead.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

const source =
  process.env.BOLSTER_BRAND_SOURCE || join(homedir(), "repos/costcertified-js");
const repoPath = (path) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));

const fontTarget = repoPath("public/assets/fonts/cera-pro/");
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
const names = JSON.parse(
  readFileSync(repoPath("src/features/bolster-hq/brand-icons.json"), "utf8"),
);
const icons = Object.fromEntries(
  Object.entries(names).map(([key, name]) => {
    const icon = lightIcons.get(name);
    // Stop rather than ship one solid icon among light ones.
    if (!icon) throw new Error(`No Font Awesome light icon named "${name}"`);
    return [key, icon];
  }),
);
writeFileSync(
  repoPath("src/features/bolster-hq/brand-icons.generated.json"),
  JSON.stringify(icons),
);

console.log(
  `Staged ${FONTS.length} fonts and ${Object.keys(icons).length} icons`,
);
