// @vitest-environment node

import path from "node:path";
import { expect, it } from "vitest";
import {
  collectStaticValueImportGraph,
  SRC_ROOT,
} from "@/app/__tests__/importGraph";

/* HqWeb.test.ts looks at what a browser gets when it opens HQ. The pages of a product come
   later, and one of them brings the chat of the desktop app on a desktop. */
it("the pages of a product bring nothing of the desktop app to a browser", () => {
  const files = [
    ...collectStaticValueImportGraph(
      path.join(SRC_ROOT, "features/bolster-hq/products/ProductsView.tsx"),
    ),
  ].map((file) => path.relative(SRC_ROOT, file));
  expect(files).toContain("features/bolster-hq/products/code/CodeTab.tsx");
  expect(
    files.filter(
      (file) =>
        !file.startsWith("features/bolster-hq/") && !file.startsWith("shared/"),
    ),
  ).toEqual([]);
});
