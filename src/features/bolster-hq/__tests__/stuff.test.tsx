import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceSidebar } from "../components/sidebar/WorkspaceSidebar";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import { forgetUndo, undoLast } from "../files/drive/undo";
import { fileActions, useFiles } from "../files/useFiles";
import { FilesWithStuff } from "../stuff/FilesWithStuff";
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

// The screen of a folder needs a browser that can scroll. What it is given shows alone.
vi.mock("../files/later", async (original) => ({
  ...(await original<typeof import("../files/later")>()),
  FilesView: ({ also }: { also?: ReactNode }) => (
    <section aria-label="Files">{also}</section>
  ),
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
    // As the server does it, for an app that does not say that it knows these.
    if (method === "GET")
      return {
        places: path.endsWith("?in=files")
          ? kept
          : kept.filter((p) => !p.parentId?.startsWith("file:")),
      };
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

describe("folders of Files in Stuff", () => {
  const COMPANY = fileWith({ id: "co", title: "company", kind: "folder" });
  const FINANCE = fileWith({
    id: "fin",
    title: "finance",
    kind: "folder",
    parentId: "co",
  });
  const RUNWAY = fileWith({ id: "run", title: "Runway", parentId: "fin" });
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
      files: byId(COMPANY, FINANCE, RUNWAY, fileWith({ id: "plan" })),
    });
    for (const id of ["file:co", "file:fin"]) setOpen(id, true);
    // Only with a server are there files to make.
    act(() =>
      useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" }),
    );
    turnOn();
  });
  const inFinance = () =>
    kept.filter((p) => p.parentId === "file:fin").map((p) => p.id);

  it("take a channel that is dragged there, and show it before the files", async () => {
    show();
    await drag(line("bugs"), line("finance"));
    await waitFor(() => expect(inFinance()).toEqual(["channel:bugs"]));
    expect(lines()).toEqual([
      "Channels",
      "general",
      "Files",
      "company",
      "finance",
      "bugs",
      "Runway",
      "plan",
    ]);
    // On what is in the folder it goes there as well, and next to what was put there.
    await drag(line("general"), line("Runway"), 0.1);
    await waitFor(() =>
      expect(inFinance()).toEqual(["channel:bugs", "channel:general"]),
    );
    await drag(line("general"), line("bugs"), 0.1);
    await waitFor(() => expect(lines()[4]).toBe("general"));
  });

  it("take folders of Stuff, and not the section that they are in themselves", async () => {
    startWith(MARKETING);
    show();
    await drag(line("Files"), line("finance"));
    expect(asked).toEqual([]);
    await drag(line("Marketing"), line("finance"));
    await waitFor(() => expect(inFinance()).toEqual(["folder:mk"]));
  });

  it("get files for real that are let go on a channel in them", async () => {
    startWith(place("channel:bugs", "file:fin"));
    show();
    await drag(line("plan"), line("bugs"));
    expect(moved).toEqual([["plan", { parentId: "fin" }]]);
    expect(asked).toEqual([]);
  });

  it("have a menu with everything that can go in them", async () => {
    const create = vi
      .spyOn(fileActions, "create")
      .mockImplementation(async (input) => {
        const made = fileWith({ ...input, id: "q4" } as { id: string });
        useFiles.setState((s) => ({ files: { ...s.files, q4: made } }));
        return made;
      });
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add to finance" }));
    for (const name of ["Channel", "File", "List", "Website"])
      expect(screen.getByRole("menuitem", { name })).toBeVisible();
    // A folder in it is one of Files too.
    await user.click(screen.getByRole("menuitem", { name: "Folder" }));
    await user.type(
      await screen.findByRole("textbox", { name: /^Name/ }),
      "Q4{Enter}",
    );
    await waitFor(() => expect(lines()).toContain("Q4"));
    expect(create).toHaveBeenCalledWith({
      kind: "folder",
      title: "Q4",
      parentId: "fin",
    });
    expect(asked).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Add to finance" }));
    await user.click(
      screen.getByRole("menuitem", { name: "Something already in HQ" }),
    );
    await user.type(await screen.findByLabelText("Search"), "optim");
    await user.click(screen.getByRole("button", { name: /Ad optimizer/ }));
    await waitFor(() => expect(inFinance()).toEqual(["dashboard:ads"]));
    // A file goes there in Files, and is not in two places.
    await user.clear(screen.getByLabelText("Search"));
    await user.type(screen.getByLabelText("Search"), "plan");
    await choose(user, "plan File");
    await waitFor(() => expect(moved).toEqual([["plan", { parentId: "fin" }]]));
    expect(inFinance()).toEqual(["dashboard:ads"]);
  });

  it("are offered for a channel, found by name", async () => {
    const user = userEvent.setup();
    show();
    await openMenu(user, "bugs");
    await user.click(screen.getByRole("menuitem", { name: "Put in a folder" }));
    await user.type(await screen.findByLabelText("Search folders"), "fin");
    await choose(user, "finance Files › company");
    await waitFor(() => expect(inFinance()).toEqual(["channel:bugs"]));
  });

  it("say what is new in them while they are closed", () => {
    act(() =>
      useBolsterHqStore.setState((s) => ({
        channels: s.channels.map((c) => ({ ...c, unread: 3 })),
      })),
    );
    startWith(place("channel:bugs", "file:fin"));
    setOpen("file:co", false);
    show();
    expect(line("company3")).toBeVisible();
  });

  it("open for a channel in them that someone goes to", async () => {
    startWith(place("channel:bugs", "file:fin"));
    for (const id of ["file:co", "file:fin", "section:files"])
      setOpen(id, false);
    show();
    act(() => hq().openChannel("bugs", "tasks"));
    act(() => setOpen("section:files", true));
    await waitFor(() => expect(lines()).toContain("bugs"));
  });

  it("show what else is in them on their own screen", async () => {
    const user = userEvent.setup();
    startWith(place("channel:bugs", "file:fin"));
    act(() =>
      useBolsterHqStore.setState({ view: "file", activeFileId: "fin" }),
    );
    render(
      <div className="bolster-hq-root">
        <FilesWithStuff />
      </div>,
    );
    const also = await screen.findByRole("list", {
      name: "Also in this folder",
    });
    await user.click(within(also).getByRole("button", { name: "bugs" }));
    expect(hq()).toMatchObject({ view: "channel", activeChannelId: "bugs" });
  });
});

describe("a folder that was made in a private folder of Files", () => {
  const PAY = fileWith({
    id: "pay",
    title: "Pay",
    kind: "folder",
    access: "private",
    everyone: null,
  });
  const ROUNDS = {
    id: "folder:r",
    title: "Rounds",
    parentId: "file:pay",
    position: 1,
  };
  beforeEach(() => {
    act(() => {
      useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" });
      useFiles.setState({
        files: byId(
          PAY,
          fileWith({ id: "offer", title: "Offer", parentId: "pay" }),
          fileWith({ id: "plan", title: "Plan" }),
        ),
      });
    });
    turnOn();
    startWith(ROUNDS, place("file:plan", "folder:r"));
    for (const id of ["file:pay", "folder:r"]) setOpen(id, true);
  });

  it("gets new files that only the same people can open", async () => {
    const create = vi
      .spyOn(fileActions, "create")
      .mockImplementation(async (input) => {
        const made = fileWith({ ...input, id: "new" } as { id: string });
        useFiles.setState((s) => ({ files: { ...s.files, new: made } }));
        return made;
      });
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add to Rounds" }));
    await user.click(screen.getByRole("menuitem", { name: "File" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Page/ }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({ parentId: "pay" });
    await waitFor(() =>
      expect(kept).toContainEqual(
        expect.objectContaining({ id: "file:new", parentId: "folder:r" }),
      ),
    );
  });

  it("says who sees the name of a folder in it", async () => {
    const user = userEvent.setup();
    show();
    await openMenu(user, "Rounds");
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(
      await screen.findByText("Whoever can open “Pay” sees it."),
    ).toBeVisible();
  });

  it("says where files go when it is deleted", async () => {
    const user = userEvent.setup();
    show();
    await openMenu(user, "Rounds");
    await user.click(screen.getByRole("menuitem", { name: "Delete folder" }));
    expect(
      await screen.findByText(/Files go back to where they are in Files\./),
    ).toBeVisible();
    // It is asked outside of what is drawn here, so it would stay for the next test.
    await choose(user, "Cancel");
    expect(asked).toEqual([]);
  });

  it("does not offer what it is in itself", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add to Rounds" }));
    await user.click(
      screen.getByRole("menuitem", { name: "Something already in HQ" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: /Offer/ })).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: /^Pay/ })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /^Files/ })).toBeNull();
  });

  it("is said to be there on the screen of the private one, with its files", async () => {
    const user = userEvent.setup();
    act(() =>
      useBolsterHqStore.setState({ view: "file", activeFileId: "pay" }),
    );
    render(
      <div className="bolster-hq-root">
        <FilesWithStuff />
      </div>,
    );
    await user.click(await screen.findByRole("button", { name: "Plan" }));
    expect(hq()).toMatchObject({ view: "file", activeFileId: "plan" });
  });
});

describe("the screen of Files with Stuff", () => {
  it("is the same list from the top into a folder and back", () => {
    useFiles.setState({
      files: byId(fileWith({ id: "fin", title: "finance", kind: "folder" })),
    });
    turnOn();
    startWith(place("channel:bugs", "file:fin"));
    act(() => useBolsterHqStore.setState({ activeFileId: null }));
    render(<FilesWithStuff />);
    const list = screen.getByRole("region", { name: "Files" });
    act(() => useBolsterHqStore.setState({ activeFileId: "fin" }));
    expect(screen.getByRole("button", { name: "bugs" })).toBeVisible();
    // Whoever uses the keyboard is still in it.
    expect(screen.getByRole("region", { name: "Files" })).toBe(list);
    act(() => useBolsterHqStore.setState({ activeFileId: null }));
    expect(screen.queryByRole("button", { name: "bugs" })).toBeNull();
    expect(screen.getByRole("region", { name: "Files" })).toBe(list);
  });
});

describe("choosing a folder among very many", () => {
  it("always offers those that were made in Stuff", async () => {
    useFiles.setState({
      files: byId(
        ...Array.from({ length: 230 }, (_, i) =>
          fileWith({ id: `f${i}`, title: `Folder ${i}`, kind: "folder" }),
        ),
      ),
    });
    turnOn();
    // After Files, as it is by itself.
    startWith({ ...MARKETING, position: 6000 });
    const user = userEvent.setup();
    show();
    await openMenu(user, "bugs");
    await user.click(screen.getByRole("menuitem", { name: "Put in a folder" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("30 more. Search to find them."),
    ).toBeVisible();
    await choose(user, "Marketing");
    await waitFor(() =>
      expect(kept.find((p) => p.id === "channel:bugs")?.parentId).toBe(
        "folder:mk",
      ),
    );
  });
});

describe("a new folder on Files itself", () => {
  it("is one of Files", async () => {
    const create = vi
      .spyOn(fileActions, "create")
      .mockResolvedValue(fileWith({ id: "q4", kind: "folder" }));
    act(() =>
      useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" }),
    );
    turnOn();
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add to Files" }));
    await user.click(screen.getByRole("menuitem", { name: "Folder" }));
    await user.type(
      await screen.findByRole("textbox", { name: /^Name/ }),
      "Q4{Enter}",
    );
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        kind: "folder",
        title: "Q4",
        parentId: null,
      }),
    );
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
