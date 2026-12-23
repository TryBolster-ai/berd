// @vitest-environment node

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/* What the desktop app may load. A rule of its own takes the place of `default-src`
   altogether, so it has to name HQ's own files again. The one for frames, added for the
   websites and editors that files show, did not: every mod runs in a frame of HQ, and in
   the desktop app none started any more. */
it("lets the desktop app load HQ's own files, everywhere", () => {
  const config = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL("../../../../src-tauri/tauri.conf.json", import.meta.url),
      ),
      "utf8",
    ),
  );
  const csp: Record<string, string> = config.app.security.csp;
  expect(csp["frame-src"]).toBeDefined();
  expect(
    Object.keys(csp).filter((rule) => !csp[rule].split(" ").includes("'self'")),
  ).toEqual([]);
});
