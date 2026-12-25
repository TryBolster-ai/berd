import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BolsterHqApp } from "../BolsterHqApp";
import { SidebarFiles } from "../components/sidebar/SidebarFiles";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import { setFoldersOpen } from "../files/drive/openFolders";
import { FilesInbox } from "../files/panels/inbox/FilesInbox";
import type { FileNotice } from "../files/types";
import { fileActions, useFiles } from "../files/useFiles";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* Nothing has a size here, so a list that draws only what is on the screen would
   draw nothing. That is tried in a browser. */
vi.mock("../files/drive/useOuterRows", () => ({
  useOuterRows: (_list: unknown, count: number) => ({
    height: 0,
    show: () => {},
    lines: Array.from({ length: count }, (_, index) => ({ index, top: 0 })),
  }),
}));

const reset = async () => {
  window.localStorage.clear();
  await act(async () => {
    await useBolsterHqStore.getState().resetWorkspaceData();
    useBolsterHqStore.setState({
      hydrated: true,
      view: "canvas",
      activeFileId: null,
    });
  });
};

describe("sidebar sections, for a company that turned Stuff off", () => {
  beforeEach(async () => {
    await reset();
    act(() =>
      useBolsterHqStore.setState({
        sidebarItems: [{ id: "stuff", kind: "builtin", hidden: true }],
      }),
    );
  });
  const section = (name: string) => screen.getByRole("button", { name });

  it("starts with Files closed and the other sections open", () => {
    render(<BolsterHqApp />);
    expect(section("Channels")).toHaveAttribute("aria-expanded", "true");
    expect(section("Direct messages")).toHaveAttribute("aria-expanded", "true");
    expect(section("Files")).toHaveAttribute("aria-expanded", "false");
  });

  it("remembers a closed section", async () => {
    const user = userEvent.setup();
    const first = render(<BolsterHqApp />);
    await user.click(section("Channels"));
    first.unmount();
    render(<BolsterHqApp />);
    expect(section("Channels")).toHaveAttribute("aria-expanded", "false");
  });
});

describe("files in the sidebar", () => {
  beforeEach(async () => {
    await reset();
    setFoldersOpen(["handbook"], false);
    useFiles.setState({
      loaded: true,
      files: byId(
        fileWith({ id: "handbook", title: "Handbook" }),
        fileWith({ id: "holidays", title: "Holidays", parentId: "handbook" }),
        fileWith({ id: "photo", title: "Photo", kind: "image" }),
        fileWith({ id: "scan", title: "Scan", kind: "pdf" }),
        fileWith({ id: "plan", title: "Plan", starredAt: "2026-12-01" }),
        fileWith({ id: "salaries", title: "Salaries", onlyAsAdmin: true }),
      ),
    });
  });
  const open = async () => {
    const user = userEvent.setup();
    const shown = render(<SidebarFiles title="Files" />);
    if (!screen.queryByRole("tree"))
      await user.click(screen.getByRole("button", { name: "Files" }));
    const tree = () =>
      screen.queryAllByRole("treeitem").map((i) => i.textContent);
    return { user, tree, ...shown };
  };

  it("has every file except those only an admin sees", async () => {
    const { tree } = await open();
    expect(tree()).toEqual(["Handbook", "Photo", "Plan", "Scan"]);
    const favourites = screen.getByRole("region", { name: "Favourites" });
    expect(within(favourites).getByText("Plan")).toBeInTheDocument();
  });

  it("shows a new spreadsheet at once, and offers to add nothing inside it", async () => {
    const { tree } = await open();
    for (const [id, kind] of [
      ["budget", "sheet"],
      ["letter", "document"],
      ["pitch", "slides"],
    ] as const)
      act(() => fileActions.put(fileWith({ id, title: id, kind })));
    expect(tree()).toEqual([
      "budget",
      "Handbook",
      "letter",
      "Photo",
      "pitch",
      "Plan",
      "Scan",
    ]);
    expect(
      screen.getByRole("button", { name: "Add a page in Plan" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add a page in budget" }),
    ).toBeNull();
  });

  it("changes an icon from the sidebar without opening the file", async () => {
    const { user } = await open();
    const change = vi.spyOn(fileActions, "update").mockResolvedValue();
    await user.click(
      screen.getByRole("button", { name: "Change icon of Handbook" }),
    );
    await user.type(await screen.findByLabelText("Search emoji"), "rocket");
    await user.click(await screen.findByRole("button", { name: "rocket" }));
    expect(change).toHaveBeenCalledWith("handbook", { icon: "🚀" });
    expect(useBolsterHqStore.getState().activeFileId).toBeNull();
    change.mockRestore();
  });

  it("says that something waits in the inbox, and only then", async () => {
    const user = userEvent.setup();
    render(<FilesInbox inSidebar />);
    const inbox = () => screen.queryByRole("button", { name: /Files inbox/ });
    expect(inbox()).toBeNull();
    const asks: FileNotice = {
      id: "n",
      fileId: "plan",
      kind: "comment",
      fromId: "ben",
      detail: { text: "Is this right?" },
      createdAt: "2026-12-23T10:00:00Z",
      readAt: null,
    };
    act(() => useFiles.setState({ notices: [asks] }));
    expect(inbox()).toHaveAccessibleName("Files inbox, 1 new");
    await user.click(inbox() as HTMLElement);
    expect(screen.getByText("Is this right?")).toBeInTheDocument();
  });

  it("opens a page's pages and remembers it", async () => {
    const { user, tree, unmount } = await open();
    await user.click(screen.getByRole("button", { name: "Open Handbook" }));
    expect(tree()).toEqual(["Handbook", "Holidays", "Photo", "Plan", "Scan"]);
    unmount();
    expect(JSON.stringify({ ...window.localStorage })).toContain("handbook");
    expect((await open()).tree()).toContain("Holidays");
  });

  it("opens what the open page is in and marks the page", async () => {
    await open();
    act(() => useBolsterHqStore.getState().openFile("holidays"));
    expect(screen.getByRole("treeitem", { name: /Holidays/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("works with the arrow keys", async () => {
    const { user, tree } = await open();
    act(() => screen.getByRole("tree").focus());
    await user.keyboard("{ArrowRight}");
    expect(tree()).toContain("Holidays");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(useBolsterHqStore.getState().activeFileId).toBe("holidays");
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(tree()).not.toContain("Holidays");
  });
});
