// @vitest-environment node

import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectStaticValueImportGraph,
  SRC_ROOT,
} from "../__tests__/importGraph";

describe("Bolster HQ in a browser", () => {
  it("downloads nothing of the Berd desktop app", () => {
    const graph = collectStaticValueImportGraph(
      path.join(SRC_ROOT, "app/web/HqWeb.tsx"),
    );
    const files = [...graph].map((file) => path.relative(SRC_ROOT, file));
    expect(files).toContain("features/bolster-hq/BolsterHqApp.tsx");

    const allowed = [
      "app/web/",
      "app/shellMode.ts",
      "app/hooks/usePreventFileNavigation.ts",
      "features/bolster-hq/",
      "shared/",
    ];
    expect(
      files.filter((file) => !allowed.some((start) => file.startsWith(start))),
    ).toEqual([]);
  });
});
