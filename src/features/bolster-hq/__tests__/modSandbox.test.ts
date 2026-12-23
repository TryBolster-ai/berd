// @vitest-environment node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(
    new URL("../../../../public/mod-sandbox.html", import.meta.url),
  ),
  "utf8",
);
const policy = page.match(/content="(default-src[^"]*)"/)?.[1] ?? "";

/* Tests run in no browser, so this holds on to what makes the page work in all of them:
   with 'self' instead, mods started in Chrome and Firefox and never in Safari. */
it("names its own script by its hash, and nothing by 'self'", () => {
  const scripts = [...page.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  expect(scripts).toHaveLength(1);
  const [, attributes, script] = scripts[0];
  expect(attributes).toBe("");
  const hash = createHash("sha256").update(script).digest("base64");
  expect(policy).toContain(`script-src 'sha256-${hash}' blob:;`);
  expect(policy).not.toContain("'self'");
});

it("lets a mod ask nothing of the network", () => {
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("connect-src 'none'");
});
