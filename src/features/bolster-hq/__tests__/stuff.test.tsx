import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceSidebar } from "../components/sidebar/WorkspaceSidebar";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import { forgetUndo, undoLast } from "../files/drive/undo";
import { fileActions, useFiles } from "../files/useFiles";
import { arrangeSidebar } from "../lib/sidebarLayout";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { emitRealtime } from "../platform/realtime";
import { connectStuff, setOpen, useStuff } from "../stuff/useStuff";
import type { Place } from "../stuff/tree";

/* Nothing has a size here, so a list that draws only what is on the screen would
   draw nothing. */
vi.mock("../files/drive/useOuterRows", () => ({
  useOuterRows: (_list: unknown, count: number) => ({
    height: 0,
    show: () => {},
    lines: Array.from({ length: count }, (_, index) => ({ index, top: 0 })),
  }),
}));

/** What the server keeps, and everything it was asked to do. */
let kept: Place[] = [];
let asked: { method: string; path: string; body: unknown }[] = [];
let refuse = false;
/** Nothing arrives, neither a change nor a question. */
let away = false;
vi.mock("../platform/bridge", async (original) => ({
  ...(await original<typeof import("../platform/bridge")>()),
  callHqServer: async (method: string, path: string, body?: unknown) => {
    if (!path.startsWith("/api/v1/stuff")) throw new Error("no server");
    if (away) throw new Error("HQ could not be reached");
    if (method === "GET") return { places: kept };
    asked.push({ method, path: path.slice("/api/v1/stuff".length), body });
    if (refuse) throw new Error("Only people who may change the sidebar can");
    const { moves, title, parentId, position } = (body ?? {}) as {
      moves?: Omit<Place, "title">[];
    } & Place;
    if (path.endsWith("/folders")) {
      const place = { id: "folder:new", title, parentId, position };
      kept = [...kept, place];
      return { place };
    }
    for (const m of moves ?? [])
      kept = [
        ...kept.filter((p) => p.id !== m.id),
        { title: "", ...kept.find((p) => p.id === m.id), ...m },
      ];
    if (method === "DELETE")
      kept = kept.filter((p) => !path.endsWith(encodeURIComponent(p.id)));
    return { ok: true };
  },
}));

const hq = () => useBolsterHqStore.getState();
const place = (id: string, parentId: string | null, position = 1): Place => ({
  id,
  parentId,
  position,
  title: "",
});
const lines = () =>
  within(screen.getByRole("tree", { name: "Stuff" }))
    .queryAllByRole("treeitem")
    .map((i) => i.textContent?.trim());
const openMenu = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) => {
  await user.click(screen.getByRole("button", { name: `Actions for ${name}` }));
};

/** Clicks something in the dialog that is open. */
const choose = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) => {
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name }));
};

beforeEach(async () => {
  window.localStorage.clear();
  kept = [];
  asked = [];
  refuse = false;
  away = false;
  forgetUndo();
  await act(async () => {
    await hq().resetWorkspaceData();
    useBolsterHqStore.setState({
      hydrated: true,
      view: "canvas",
      serverAuthenticated: false,
    });
    const [first, second] = hq().channels;
    useBolsterHqStore.setState({
      channels: [
        { ...first, id: "general", name: "general", private: false, unread: 0 },
        { ...second, id: "bugs", name: "bugs", private: false, unread: 0 },
      ],
      dashboards: [{ ...hq().dashboards[0], id: "ads", name: "Ad optimizer" }],
    });
    useFiles.setState({
      loaded: true,
      files: byId(fileWith({ id: "plan", title: "Plan" })),
    });
    useStuff.setState({ places: [], settled: true });
    setOpen("section:files", true);
  });
});

/** Dialogs open inside HQ's root, whose colours they need. */
const show = () =>
  render(
    <div className="bolster-hq-root">
      <WorkspaceSidebar />
    </div>,
  );

const turnOn = () =>
  act(() =>
    hq().changeSidebar([
      {
        item: {
          id: "stuff",
          kind: "builtin",
          title: "Stuff",
          position: 0,
          hidden: true,
        },
        patch: { hidden: false },
      },
    ]),
  );

const MARKETING = {
  id: "folder:mk",
  title: "Marketing",
  parentId: null,
  position: 1,
};
/** Starts with these places, as the server has them. */
const startWith = (...places: Place[]) => {
  kept = places;
  useStuff.setState({ places, settled: true });
  setOpen("folder:mk", true);
};

/** The line with this name: the nth, when it is in several places. */
const line = (name: string, nth = 0) => {
  const found = screen
    .getAllByRole("treeitem")
    .filter((i) => i.textContent?.trim() === name)[nth];
  if (!found) throw new Error(`No line ${name}`);
  return found;
};
/** Drags one line to another, to a part of its height. */
const drag = async (from: Element, to: Element, part = 0.5) => {
  // Nothing has a size or a place here.
  vi.spyOn(to, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 100),
  );
  if (to.parentElement)
    vi.spyOn(to.parentElement, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 200, 100),
    );
  document.elementFromPoint = () => to;
  // There are no pointer events here, only mouse events that can have their names.
  const send = (type: string, target: Element | Window, clientY: number) =>
    fireEvent(
      target,
      new MouseEvent(type, { bubbles: true, clientX: 50, clientY }),
    );
  await act(async () => {
    send("pointerdown", from, 900);
    send("pointermove", window, part * 100);
    send("pointerup", window, part * 100);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

describe("Stuff in the sidebar", () => {
  it("is there until someone turns it off, which gives the sections back", async () => {
    const user = userEvent.setup();
    show();

    const flip = async () => {
      await user.click(screen.getByRole("button", { name: "Edit sidebar" }));
      await user.click(screen.getByRole("switch", { name: "Stuff" }));
      await user.click(screen.getByRole("button", { name: "Done" }));
    };
    expect(lines()).toEqual(["Channels", "general", "bugs", "Files", "Plan"]);
    // One's own things are not part of it.
    expect(
      screen.getByRole("button", { name: "Direct messages" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: /^HQ canvas/ })).toBeVisible();

    await flip();
    expect(screen.queryByRole("tree", { name: "Stuff" })).toBeNull();
    expect(screen.getByRole("button", { name: "Channels" })).toBeVisible();

    await flip();
    expect(lines()).toContain("Channels");
    // Said outright, because a server takes what it is not told for "not hidden".
    expect(hq().sidebarItems).toContainEqual({
      id: "stuff",
      kind: "builtin",
      hidden: false,
    });
  });

  it("makes a folder and puts a channel in it", async () => {
    const user = userEvent.setup();
    turnOn();
    show();
    await user.click(screen.getByRole("button", { name: "Add to Stuff" }));
    await user.click(screen.getByRole("menuitem", { name: "Folder" }));
    await user.type(
      await screen.findByRole("textbox", { name: /^Name/ }),
      "Marketing{Enter}",
    );
    await waitFor(() => expect(lines()).toContain("Marketing"));

    await openMenu(user, "bugs");
    await user.click(screen.getByRole("menuitem", { name: "Put in a folder" }));
    await choose(user, "Marketing");
    expect(lines()).toEqual([
      "Channels",
      "general",
      "Files",
      "Plan",
      "Marketing",
      "bugs",
    ]);
    await openMenu(user, "bugs");
    await user.click(
      screen.getByRole("menuitem", { name: "Put back in Channels" }),
    );
    await waitFor(() =>
      expect(lines().slice(0, 3)).toEqual(["Channels", "general", "bugs"]),
    );
  });

  it("adds a dashboard, which has no other place in the sidebar", async () => {
    const user = userEvent.setup();
    turnOn();
    show();
    await user.click(screen.getByRole("button", { name: "Add to Stuff" }));
    await user.click(
      screen.getByRole("menuitem", { name: "Something already in HQ" }),
    );
    await user.type(await screen.findByLabelText("Search"), "optim");
    await user.click(screen.getByRole("button", { name: /Ad optimizer/ }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(lines()).toContain("Ad optimizer"));
    await user.click(screen.getByRole("button", { name: "Ad optimizer" }));
    expect(hq()).toMatchObject({
      view: "settings",
      settingsSection: "artifacts",
      activeDashboardId: "ads",
    });
  });

  it("puts a channel back when the server refuses, and says why", async () => {
    const user = userEvent.setup();
    turnOn();
    kept = [
      { id: "folder:mk", title: "Marketing", parentId: null, position: 9 },
    ];
    useStuff.setState({ places: kept });
    show();
    refuse = true;
    await openMenu(user, "bugs");
    await user.click(screen.getByRole("menuitem", { name: "Put in a folder" }));
    await choose(user, "Marketing");
    await waitFor(() =>
      expect(lines()).toEqual([
        "Marketing",
        "Channels",
        "general",
        "bugs",
        "Files",
        "Plan",
      ]),
    );
    expect(asked).toHaveLength(1);
  });

  it("lets someone who may not change the sidebar open things and nothing more", async () => {
    turnOn();
    act(() =>
      useBolsterHqStore.setState((s) => ({
        serverAuthenticated: true,
        people: s.people.map((p) => ({ ...p, permissions: [] })),
      })),
    );
    const user = userEvent.setup();
    show();
    expect(
      screen.queryByRole("button", { name: "Actions for bugs" }),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add to Stuff" }));
    expect(screen.queryByRole("menuitem", { name: "Folder" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Channel" })).toBeVisible();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "bugs" }));
    expect(hq()).toMatchObject({ view: "channel", activeChannelId: "bugs" });
  });

  it("shows everything where it comes from when the server is slow to answer", async () => {
    vi.useFakeTimers();
    const disconnect = connectStuff();
    useStuff.setState({ settled: false });
    show();
    expect(screen.queryByRole("tree", { name: "Stuff" })).toBeNull();
    act(() => vi.advanceTimersByTime(2_000));
    vi.useRealTimers();
    disconnect();
    expect(lines()).toContain("general");
  });

  it("shows where things are to someone who just got to see them", async () => {
    turnOn();
    const disconnect = connectStuff();
    show();
    await waitFor(() => expect(lines().slice(0, 1)).toEqual(["Channels"]));
    kept = [
      { id: "folder:mk", title: "Marketing", parentId: null, position: 9 },
      { id: "channel:bugs", title: "", parentId: "folder:mk", position: 1 },
    ];
    act(() => setOpen("folder:mk", true));
    act(() => emitRealtime("workspace_refresh", "{}"));
    await waitFor(() =>
      expect(lines().slice(0, 3)).toEqual(["Marketing", "bugs", "Channels"]),
    );
    disconnect();
  });

  it("does not show a change that never arrived", async () => {
    const user = userEvent.setup();
    turnOn();
    startWith(MARKETING);
    const disconnect = connectStuff();
    show();
    await waitFor(() => expect(lines()[0]).toBe("Marketing"));
    away = true;
    await openMenu(user, "bugs");
    await user.click(screen.getByRole("menuitem", { name: "Put in a folder" }));
    await choose(user, "Marketing");
    await waitFor(() =>
      expect(lines().slice(0, 4)).toEqual([
        "Marketing",
        "Channels",
        "general",
        "bugs",
      ]),
    );
    disconnect();
  });

  it("forgets the place of a channel that goes to Channels, to keep its order there", async () => {
    const user = userEvent.setup();
    turnOn();
    startWith(MARKETING, place("channel:bugs", "folder:mk"));
    show();
    await openMenu(user, "bugs");
    await user.click(screen.getByRole("menuitem", { name: "Put in a folder" }));
    await choose(user, "Channels");
    await waitFor(() => expect(asked.map((a) => a.method)).toEqual(["DELETE"]));
    expect(lines()).toEqual([
      "Marketing",
      "Channels",
      "general",
      "bugs",
      "Files",
      "Plan",
    ]);
  });

  it("does not drag a line when someone presses on an entry of its menu", async () => {
    const user = userEvent.setup();
    turnOn();
    startWith(MARKETING);
    show();
    await openMenu(user, "Marketing");
    await drag(
      screen.getByRole("menuitem", { name: "Delete folder" }),
      line("Channels"),
    );
    expect(asked).toEqual([]);
  });

  it("says on a closed folder that there is something new in it", () => {
    turnOn();
    act(() =>
      useBolsterHqStore.setState((s) => ({
        channels: s.channels.map((c) => ({ ...c, unread: 3 })),
      })),
    );
    startWith(MARKETING, place("channel:bugs", "folder:mk"));
    setOpen("folder:mk", false);
    show();
    expect(line("Marketing3")).toBeVisible();
    act(() => setOpen("folder:mk", true));
    expect(lines().slice(0, 2)).toEqual(["Marketing", "bugs3"]);
  });

  it("leaves the old order as it was when the first items change places", async () => {
    const user = userEvent.setup();
    turnOn();
    show();
    const order = () => arrangeSidebar(hq().sidebarItems, []).map((i) => i.id);
    const before = order();
    await user.click(screen.getByRole("button", { name: "Edit sidebar" }));
    await user.click(
      screen.getByRole("button", { name: "Move HQ canvas down" }),
    );
    expect(order().slice(0, 2)).toEqual([before[1], before[0]]);
    await user.click(screen.getByRole("button", { name: "Move My day down" }));
    expect(order()).toEqual(before);
  });

  it("opens the folder of a channel that someone goes to", async () => {
    turnOn();
    startWith(MARKETING, place("channel:bugs", "folder:mk"));
    setOpen("folder:mk", false);
    show();
    expect(lines()).not.toContain("bugs");
    act(() => hq().openChannel("bugs", "tasks"));
    await waitFor(() => expect(lines()).toContain("bugs"));
    expect(line("bugs")).toHaveAttribute("aria-selected", "true");
  });

  it("moves a channel past the next one on the screen, not past one in a folder", async () => {
    const user = userEvent.setup();
    turnOn();
    act(() =>
      useBolsterHqStore.setState((s) => ({
        channels: [...s.channels, { ...s.channels[0], id: "ops", name: "ops" }],
      })),
    );
    startWith(MARKETING, place("channel:bugs", "folder:mk"));
    show();
    act(() => screen.getByRole("tree", { name: "Stuff" }).focus());
    await user.keyboard("{Home}{ArrowDown}{ArrowDown}{ArrowDown}");
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(lines().slice(2, 5)).toEqual(["Channels", "ops", "general"]);
  });
});

describe("dragging files in Stuff", () => {
  const SPEC = fileWith({ id: "spec", title: "Spec", parentId: "a" });
  let moved: [string, unknown][] = [];
  beforeEach(() => {
    moved = [];
    vi.spyOn(fileActions, "update").mockImplementation(async (id, change) => {
      moved.push([id, change]);
      useFiles.setState((s) => ({
        files: { ...s.files, [id]: { ...s.files[id], ...change } },
      }));
    });
    useFiles.setState({
      files: byId(
        fileWith({ id: "a", title: "A", kind: "folder", position: 1 }),
        fileWith({ id: "b", title: "B", kind: "folder", position: 2 }),
        SPEC,
      ),
    });
    setOpen("a", true);
    turnOn();
  });
  const inMarketing = () => kept.some((p) => p.id === "file:spec");

  it("puts one in a folder here without moving it in Files", async () => {
    startWith(MARKETING);
    show();
    await drag(line("Spec"), line("Marketing"));
    await waitFor(() => expect(inMarketing()).toBe(true));
    expect(moved).toEqual([]);
    expect(lines()).toEqual([
      "Marketing",
      "Spec",
      "Channels",
      "general",
      "bugs",
      "Files",
      "A",
      "Spec",
      "B",
    ]);
  });

  it("keeps it here when it moves within Files", async () => {
    startWith(MARKETING, place("file:spec", "folder:mk"));
    show();
    await drag(line("Spec", 1), line("B"));
    expect(moved).toEqual([["spec", { parentId: "b" }]]);
    expect(inMarketing()).toBe(true);
    await drag(line("B"), line("Files"));
    expect(inMarketing()).toBe(true);
  });

  it("takes it away here when it goes from here to a folder of Files, and Undo puts it back", async () => {
    startWith(MARKETING, place("file:spec", "folder:mk"));
    show();
    await drag(line("Spec"), line("B"));
    expect(moved).toEqual([["spec", { parentId: "b" }]]);
    expect(inMarketing()).toBe(false);
    act(() => void undoLast());
    await waitFor(() => expect(inMarketing()).toBe(true));
    expect(useFiles.getState().files.spec.parentId).toBe("a");
  });

  it("also takes it away here when it was there already", async () => {
    startWith(MARKETING, place("file:spec", "folder:mk"));
    show();
    await drag(line("Spec"), line("A"));
    await waitFor(() => expect(inMarketing()).toBe(false));
    expect(moved).toEqual([]);
  });

  it("goes nowhere beside a file that someone put here, for who may not change that", async () => {
    startWith(MARKETING, place("file:spec", "folder:mk"));
    act(() =>
      useBolsterHqStore.setState((s) => ({
        serverAuthenticated: true,
        people: s.people.map((p) => ({ ...p, permissions: [] })),
      })),
    );
    show();
    await drag(line("B"), line("Spec"), 0.9);
    expect(moved).toEqual([]);
    expect(asked).toEqual([]);
  });
});

describe("Stuff with the keyboard", () => {
  it("opens the menu of a line, and is on that line again afterwards", async () => {
    const user = userEvent.setup();
    turnOn();
    startWith(MARKETING);
    show();
    act(() => screen.getByRole("tree", { name: "Stuff" }).focus());
    await user.keyboard("{ArrowDown}{ArrowDown}{Shift>}{F10}{/Shift}");
    await user.click(
      await screen.findByRole("menuitem", { name: "Put in a folder" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Put “general” in a folder" }),
    ).toBeVisible();
    await choose(user, "Marketing");
    await waitFor(() => expect(lines()[1]).toBe("general"));
  });

  it("changes the order of files, past those that are in a folder here", async () => {
    const update = vi.spyOn(fileActions, "update").mockResolvedValue();
    useFiles.setState({
      files: byId(
        ...["a", "b", "c"].map((id, i) =>
          fileWith({ id, title: id, position: i + 1 }),
        ),
      ),
    });
    turnOn();
    startWith(MARKETING, place("file:b", "folder:mk"));
    show();
    const user = userEvent.setup();
    act(() => screen.getByRole("tree", { name: "Stuff" }).focus());
    await user.keyboard("{End}{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const [id, change] = update.mock.calls[0];
    expect(id).toBe("c");
    expect(change.position).toBeLessThan(1);
  });

  it("goes through it with the keyboard", async () => {
    const user = userEvent.setup();
    turnOn();
    show();
    act(() => screen.getByRole("tree", { name: "Stuff" }).focus());
    // Channels, closed and opened again, then general, then bugs.
    await user.keyboard("{ArrowLeft}");
    expect(lines()).toEqual(["Channels", "Files", "Plan"]);
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowDown}{Enter}");
    expect(hq().activeChannelId).toBe("bugs");
    // Its own order, the same one as without Stuff.
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(lines()).toEqual(["Channels", "bugs", "general", "Files", "Plan"]);
    expect(asked).toEqual([]);
  });
});
