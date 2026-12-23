// Stops a build whose licensed icons are older than the list of icons HQ uses.
// Such a build would show a solid free icon here and there among the light ones.
//
// Without any licensed icons it passes: anyone may build HQ with the free set.
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";

const folder = new URL("../src/features/bolster-hq/", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, folder), "utf8"));

if (existsSync(new URL("brand-icons.generated.json", folder))) {
  const icons = read("brand-icons.generated.json");
  const old = Object.entries(read("brand-icons.json")).filter(
    ([key, name]) =>
      ![icons[key]?.iconName, ...(icons[key]?.icon[2] ?? [])].includes(name),
  );
  if (old.length > 0) {
    console.error(
      `Licensed icons missing: ${old.map(([key]) => key).join(", ")}. Run "pnpm brand:publish"`,
    );
    process.exit(1);
  }
}
