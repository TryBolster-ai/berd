// Stops a build whose licensed icons are older than the list of icons HQ uses.
// Such a build would show a solid free icon here and there among the light ones.
//
// Without any licensed icons it passes: anyone may build HQ with the free set.
import process from "node:process";
import { missingIcons } from "./brand/assets.mjs";

const missing = missingIcons() ?? [];
if (missing.length > 0) {
  console.error(
    `Licensed icons missing: ${missing.join(", ")}. Run "pnpm brand:publish"`,
  );
  process.exit(1);
}
