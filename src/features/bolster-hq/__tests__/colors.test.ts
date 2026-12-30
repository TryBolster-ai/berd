import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const HQ = path.resolve(import.meta.dirname, "..");
const PLACES = [HQ, path.resolve(HQ, "../../app/hq")];

/* A color with a name that nobody defined is no error anywhere, the browser just leaves it
   out. "Connect database" lost its yellow that way and was black on dark grey. */
it("uses no color or size of HQ that is not defined", () => {
  const texts = PLACES.flatMap((place) =>
    readdirSync(place, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.(css|tsx?)$/.test(name))
      .map((name) => ({
        name,
        text: readFileSync(path.join(place, name), "utf8"),
      })),
  );
  const defined = new Set(
    texts.flatMap(({ text }) =>
      [...text.matchAll(/(--b-[\w-]+)["'\]]*\s*:/g)].map(([, name]) => name),
    ),
  );
  /* Not those with a fallback, and not a name that is put together while it runs, such as
     `--b-tint-${color}`. */
  const unknown = texts.flatMap(({ name, text }) =>
    [...text.matchAll(/(?:var|-)\((--b-[\w-]+)\)/g)]
      .filter(([, used]) => !defined.has(used))
      .map(([, used]) => `${name}: ${used}`),
  );
  expect(unknown).toEqual([]);
});
