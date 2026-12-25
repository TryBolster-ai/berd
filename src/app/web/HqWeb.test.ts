// @vitest-environment node

import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectStaticValueImportGraph,
  SRC_ROOT,
} from "../__tests__/importGraph";

describe("Bolster HQ in a browser", () => {
  const graph = collectStaticValueImportGraph(
    path.join(SRC_ROOT, "app/web/HqWeb.tsx"),
  );
  const files = [...graph].map((file) => path.relative(SRC_ROOT, file));

  it("downloads nothing of the Berd desktop app", () => {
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

  it("downloads what opens a file only when someone opens one", () => {
    const start = "features/bolster-hq/files/";
    const inFiles = files
      .filter((file) => file.startsWith(start))
      .map((file) => file.slice(start.length));
    // The sidebar shows the company's pages.
    expect(inFiles).toContain("drive/SidebarTree.tsx");
    const later = [
      "FilesView.tsx",
      "drive/Drive.tsx",
      "drive/MoveDialog.tsx",
      "panels/",
      "database/",
      "import/",
      "screen/FileScreen.tsx",
      "editors/",
      "previews/",
    ];
    // Small. The icons of files, what sees that a preview has to be drawn, and what
    // someone was asking about a file, which an update keeps.
    const allowed = [
      "previews/connect.ts",
      "previews/kinds.ts",
      "editors/media/address.ts",
      "editors/page/features/inline/common/",
      "panels/agent/drafts.ts",
      "panels/agent/whose.ts",
    ];
    expect(
      inFiles.filter(
        (file) =>
          later.some((part) => file.startsWith(part)) &&
          !allowed.some((part) => file.startsWith(part)),
      ),
    ).toEqual([]);
  });

  it("downloads the pages of a product only when someone opens one", () => {
    const start = "features/bolster-hq/products/";
    // What the sidebar needs, which lists the products. And the drafts, which an update
    // keeps: at that moment the server may no longer have the rest of this version. And
    // whether a change is being coded, for which the frame leaves out its own side panel.
    expect(files.filter((file) => file.startsWith(start)).sort()).toEqual([
      `${start}AddProductDialog.tsx`,
      `${start}SidebarProducts.tsx`,
      `${start}code/onCodingPage.ts`,
      `${start}drafts.ts`,
      `${start}parts.tsx`,
      `${start}useProducts.ts`,
    ]);
  });

  it("downloads nothing for coding on one's own computer, on no page of a product", () => {
    const pages = [
      ...collectStaticValueImportGraph(
        path.join(SRC_ROOT, "features/bolster-hq/products/ProductsView.tsx"),
      ),
    ].map((file) => path.relative(SRC_ROOT, file));
    // It offers the desk, and brings it only in the desktop app.
    expect(pages).toContain("features/bolster-hq/products/code/CodeTab.tsx");
    expect(
      pages.filter((file) =>
        ["app/", "features/chat/"].some((start) => file.startsWith(start)),
      ),
    ).toEqual([]);
  });
});
