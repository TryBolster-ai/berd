import { beforeEach, describe, expect, it, vi } from "vitest";
import { asked } from "../../browser/__tests__/fakeBrowser";
import { closePage, openPage } from "../../browser/pages";
import { useBrowser } from "../../browser/store";
import { beginMarking, markingOf } from "../marking";
import {
  closeSide,
  closeTab,
  forgetSide,
  offerTab,
  showTab,
  sideOf,
} from "../side";
import { filePage, fileTab, pageTab, previewPage } from "../tabs";

vi.mock(
  "@/shared/api/browser",
  () => import("../../browser/__tests__/fakeBrowser"),
);

const open = (url = "https://example.com/") => {
  const id = openPage("c1", { url });
  showTab("c1", pageTab(id));
  return id;
};
const ids = () => useBrowser.getState().pages.map(({ id }) => id);

beforeEach(() => {
  forgetSide("c1");
  forgetSide("c2");
  asked.length = 0;
});

describe("the tabs of the panel", () => {
  it("begins shut, with Preview in front", () => {
    expect(sideOf("c1")).toMatchObject({
      isOpen: false,
      front: "preview",
      opened: [],
    });
  });

  it("is one for each change", () => {
    showTab("c1", "changes");
    expect(sideOf("c2").isOpen).toBe(false);
  });

  it("keeps pages and files in the order they were opened, each once", () => {
    const page = open();
    showTab("c1", fileTab("/w/Plan.md"));
    showTab("c1", "design");
    showTab("c1", pageTab(page));
    expect(sideOf("c1").opened).toEqual([pageTab(page), "file:/w/Plan.md"]);
  });

  it("brings the neighbour to the front when the one in front is closed", () => {
    const [first, second, third] = [open(), open(), open()].map(pageTab);
    showTab("c1", second);
    closeTab("c1", second);
    expect(sideOf("c1")).toMatchObject({
      front: third,
      opened: [first, third],
    });
    closeTab("c1", third);
    expect(sideOf("c1").front).toBe(first);
    expect(ids()).toHaveLength(1);
  });

  it("goes back to the fixed tab the person was at, behind the last one", () => {
    showTab("c1", "changes");
    closeTab("c1", pageTab(open()));
    expect(sideOf("c1")).toMatchObject({ front: "changes", isOpen: true });
  });

  it("leaves what is in front when another one is closed", () => {
    const page = open();
    showTab("c1", "design");
    closeTab("c1", pageTab(page));
    expect(sideOf("c1").front).toBe("design");
  });

  it("cannot close what is always there", () => {
    showTab("c1", "design");
    closeTab("c1", "design");
    expect(sideOf("c1")).toMatchObject({ front: "design", isOpen: true });
  });

  it("loses the tab of a page that closed itself", () => {
    showTab("c1", "changes");
    const page = open();
    closePage(page);
    expect(sideOf("c1")).toMatchObject({ front: "changes", opened: [] });
  });

  it("ends the page of a file with its tab", () => {
    const id = filePage("c1", "/w/a.html");
    openPage("c1", { html: "<p>" }, id);
    showTab("c1", fileTab("/w/a.html"));
    closeTab("c1", fileTab("/w/a.html"));
    expect(ids()).toEqual([]);
  });

  it("has no tab for the page of Preview, and stays when that ends", () => {
    showTab("c1", "preview");
    openPage("c1", { url: "http://127.0.0.1:1540/" }, previewPage("c1"));
    closePage(previewPage("c1"));
    expect(sideOf("c1")).toMatchObject({ front: "preview", opened: [] });
  });
});

describe("what comes without being asked for", () => {
  const plan = fileTab("/w/Plan.md");

  it("opens a panel that nobody closed", () => {
    offerTab("c1", plan);
    expect(sideOf("c1")).toMatchObject({ isOpen: true, front: plan });
  });

  it("takes the place of what nobody chose", () => {
    offerTab("c1", "preview");
    offerTab("c1", plan);
    expect(sideOf("c1").front).toBe(plan);
  });

  it("only adds a tab beside what the person chose", () => {
    showTab("c1", "design");
    offerTab("c1", plan);
    expect(sideOf("c1")).toMatchObject({ front: "design", opened: [plan] });
  });

  it("may come to the front again once what was chosen is closed", () => {
    closeTab("c1", pageTab(open()));
    offerTab("c1", plan);
    expect(sideOf("c1").front).toBe(plan);
  });

  it("never opens a panel the person closed, until they open it again", () => {
    showTab("c1", "changes");
    closeSide("c1", "person");
    offerTab("c1", plan);
    expect(sideOf("c1")).toMatchObject({ isOpen: false, front: plan });
    showTab("c1", "changes");
    closeSide("c1", "hq");
    offerTab("c1", plan);
    expect(sideOf("c1").isOpen).toBe(true);
  });

  it("does not bring back a file whose tab the person closed, until they open it", () => {
    offerTab("c1", plan);
    closeTab("c1", plan);
    offerTab("c1", plan);
    expect(sideOf("c1")).toMatchObject({ front: "preview", opened: [] });
    offerTab("c1", fileTab("/w/Other.md"));
    expect(sideOf("c1").front).toBe(fileTab("/w/Other.md"));
    showTab("c1", plan);
    expect(sideOf("c1").front).toBe(plan);
    showTab("c1", "design");
    offerTab("c1", plan);
    expect(sideOf("c1").opened).toContain(plan);
  });

  it("does not count as closed by the person when HQ made room for the message", () => {
    offerTab("c1", plan);
    closeSide("c1", "hq");
    offerTab("c1", "preview");
    expect(sideOf("c1").isOpen).toBe(true);
  });
});

describe("when the change is taken off this computer", () => {
  it("ends its pages and forgets what was marked up, of no other change", () => {
    open();
    const other = openPage("c2", { url: "https://example.com/" });
    beginMarking("c1", { tab: "design", of: "the design" }, new Blob());
    forgetSide("c1");
    expect(ids()).toEqual([other]);
    expect(markingOf("c1")).toBeUndefined();
    expect(sideOf("c1")).toMatchObject({ isOpen: false, opened: [] });
  });

  it("also forgets it with the tab it was about", () => {
    const tab = pageTab(open());
    beginMarking("c1", { tab, of: "example.com" }, new Blob());
    closeTab("c1", tab);
    expect(markingOf("c1")).toBeUndefined();
  });
});
