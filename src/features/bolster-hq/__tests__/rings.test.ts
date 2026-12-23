import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");

/* Berd's own styles take every outline away, see the ring in bolster-hq.css. A template
   that had the keyboard, a picture that was chosen in a page and the cell someone was
   writing in had one for a ring, and so nothing could be seen. */
it("draws no ring that is never seen", () => {
  const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" });
  const unseen = files
    .filter((name) => name.endsWith(".css"))
    .flatMap((name) =>
      [
        ...readFileSync(path.join(ROOT, name), "utf8").matchAll(
          /outline: (?!none)[^;]+/g,
        ),
      ].map(([rule]) => `${name}: ${rule}`),
    );
  expect(unseen, "use a box-shadow").toEqual([]);
});
