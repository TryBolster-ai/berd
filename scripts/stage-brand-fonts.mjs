// Copies the licensed Cera Pro body font into public/ so the Bolster HQ build
// can serve it.
//
// Why a copy step: this repository is public and the font licence does not allow
// redistribution, so the files are gitignored and come from the private
// costcertified-js checkout instead. Set BOLSTER_BRAND_FONT_DIR when that
// checkout is not at ~/repos/costcertified-js.
//
// Only the four files bolster-hq.css declares are copied. A build that skips
// this step still works and shows Inter instead.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const FILES = [
  "Cera-Pro-Light.woff2",
  "Cera-Pro-Regular.woff2",
  "Cera-Pro-Regular-Italic.woff2",
  "Cera-Pro-Medium.woff2",
];

const source =
  process.env.BOLSTER_BRAND_FONT_DIR ||
  join(homedir(), "repos/costcertified-js/src/assets/fonts/cera-pro");
const target = fileURLToPath(
  new URL("../public/assets/fonts/cera-pro/", import.meta.url),
);

const missing = FILES.filter((file) => !existsSync(join(source, file)));
if (missing.length > 0) {
  console.error(`Cera Pro not found in ${source}: ${missing.join(", ")}`);
  process.exit(1);
}

mkdirSync(target, { recursive: true });
for (const file of FILES) copyFileSync(join(source, file), join(target, file));
console.log(`Staged ${FILES.length} Cera Pro files in ${target}`);
