import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error The server is plain JavaScript without types.
import * as catalog from "../../../../server/mods/catalog.mjs";
import { FaIcon } from "../components/FaIcon";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import { useOpenFile } from "../files/screen/useOpenFile";
import { useFiles } from "../files/useFiles";
import { renderTree } from "../mods/runtime/renderTree";
import { ModMount } from "../mods/ModHost";
import { ModProcess } from "../mods/runtime/ModProcess";
import {
  actions,
  maySee,
  onDataChange,
  reads,
  seesScreen,
} from "../mods/runtime/sdk";
import workerSource from "../mods/runtime/worker.js?raw";
import type { HqMod, ModManifest, ModNode } from "../mods/types";
import { isBroken, MOD_ANCHORS, MOD_POSITIONS, winner } from "../mods/types";
import { ALL_BROKEN, modServer, runningMods, useMods } from "../mods/useMods";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

const el = (
  type: string,
  props: Record<string, unknown> = {},
  children: ModNode[] = [],
  on: Record<string, number> = {},
): ModNode => ({ type, props, on, children });
const show = (tree: ModNode[], send = vi.fn(), mayType = true) =>
  render(
    <div>{renderTree(tree, { linkHosts: ["github.com"], send, mayType })}</div>,
  );

const manifest = (name: string) =>
  ({
    name,
    permissions: [],
    inject: [],
    pages: [],
    linkHosts: [],
  }) as unknown as ModManifest;

describe("what the agent is told and what the app does", () => {
  it("are the same", () => {
    expect(Object.keys(catalog.ANCHORS)).toEqual([...MOD_ANCHORS]);
    expect(catalog.POSITIONS).toEqual([...MOD_POSITIONS]);
    expect(Object.keys(catalog.READS)).toEqual(Object.keys(reads));
    expect(Object.keys(catalog.ACTIONS)).toEqual(Object.keys(actions));
  });
  it("name only icons that exist", () => {
    for (const name of catalog.ICONS) {
      const { container } = render(<FaIcon name={name} />);
      expect(container.innerHTML, name).not.toBe("");
    }
  });
});

describe("what a mod draws", () => {
  it("drops anything that could load, run or leave", () => {
    const { container } = show([
      el("script", {}, ["alert(1)"]),
      el("iframe", { src: "https://evil.test" }),
      el("style", {}, ["body{}"]),
      el("img", { src: "https://evil.test/x.png" }),
      el("a", { href: "https://evil.test" }, ["bad"]),
      el("a", { href: "javascript:alert(1)" }, ["worse"]),
      el("a", { href: "https://github.com/x" }, ["good"]),
      el("p", {
        style: { background: "url(https://evil.test)", color: "red" },
        dangerouslySetInnerHTML: { __html: "<b>x</b>" },
        id: "root",
      }),
      el("input", { type: "password", "aria-label": "secret" }),
      el("rect", { fill: "url(https://evil.test)" }),
    ]);
    expect(container.innerHTML).not.toContain("evil.test");
    expect(
      container.querySelector("script, iframe, style, #root, b"),
    ).toBeNull();
    expect(container.querySelectorAll("a[href]")).toHaveLength(1);
    expect(screen.getByLabelText("secret")).toHaveAttribute("type", "text");
    expect(container.querySelector("p")?.style.color).toBe("red");
  });

  it("keeps typing smooth and reports it to the mod", () => {
    const send = vi.fn();
    show(
      [el("input", { "aria-label": "name", value: "" }, [], { onInput: 3 })],
      send,
    );
    const input = screen.getByLabelText("name");
    fireEvent.change(input, { target: { value: "ab" } });
    expect(input).toHaveValue("ab");
    expect(send).toHaveBeenCalledWith(
      "input",
      3,
      expect.objectContaining({ value: "ab" }),
    );
  });
});

describe("what a mod gets from the person", () => {
  it("is no text while it may not see what is open", () => {
    const send = vi.fn();
    show(
      [
        el("input", { "aria-label": "text" }, [], { onInput: 1 }),
        el("textarea", { "aria-label": "more" }, [], { onInput: 1 }),
        el("input", { type: "checkbox", "aria-label": "tick" }, [], {
          onChange: 2,
        }),
        // A list jumps to what is typed.
        el("select", { "aria-label": "list" }, [el("option", {}, ["a"])]),
        el("div", { tabIndex: 0, title: "keys" }, [], {
          onKeyDown: 3,
          onMouseEnter: 4,
          onPointerMove: 5,
        }),
      ],
      send,
      false,
    );
    for (const field of ["text", "more", "list"])
      expect(screen.getByLabelText(field), field).toBeDisabled();
    const keys = screen.getByTitle("keys");
    fireEvent.keyDown(keys, { key: "a" });
    fireEvent.mouseEnter(keys);
    fireEvent.pointerMove(keys);
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("tick"));
    expect(send).toHaveBeenCalledWith("change", 2, expect.anything());
  });

  it("follows the screen: open, private or direct", () => {
    const s = useBolsterHqStore.getState();
    const base = s.channels[0];
    useBolsterHqStore.setState({
      channels: [
        { ...base, id: "open", private: false },
        { ...base, id: "secret", private: true, memberIds: [s.currentUserId] },
      ],
    });
    useFiles.setState({
      files: byId(
        fileWith({ id: "plan" }),
        fileWith({ id: "pay", everyone: null }),
      ),
    });
    const sees = (isAuthor: boolean) =>
      seesScreen({
        id: "m",
        manifest: manifest("x"),
        isAuthor,
        isDraft: false,
      });
    for (const [state, others] of [
      [{ view: "myday", activeChannelId: "secret" }, true],
      [{ view: "channel", activeChannelId: "open" }, true],
      [{ view: "channel", activeChannelId: "secret" }, false],
      [{ view: "dm" }, false],
      [{ view: "file", activeFileId: null }, true],
      [{ view: "file", activeFileId: "gone" }, false],
      [{ view: "file", activeFileId: "plan" }, true],
      [{ view: "file", activeFileId: "pay" }, false],
    ] as const) {
      useBolsterHqStore.setState(state);
      expect(sees(false), JSON.stringify(state)).toBe(others);
      expect(sees(true), JSON.stringify(state)).toBe(
        !("activeFileId" in state) || state.activeFileId !== "gone",
      );
    }
    // A row of a database, opened beside it.
    useBolsterHqStore.setState({ view: "file", activeFileId: "plan" });
    useOpenFile.setState({ fileId: "pay" });
    expect(sees(false)).toBe(false);
    // Their own chat with an agent, beside a file that everyone can open.
    useOpenFile.setState({ fileId: "plan", panel: "agent" });
    expect(sees(false)).toBe(false);
    expect(sees(true)).toBe(true);
    useOpenFile.setState({ panel: "comments" });
    expect(sees(false)).toBe(true);
    // The panel is remembered for the next file, and shows nothing until then.
    useOpenFile.setState({ fileId: null, panel: "agent" });
    expect(sees(false)).toBe(true);
    useOpenFile.setState({ panel: null });
    useBolsterHqStore.setState({ view: "channel", activeFileId: null });
  });
});

describe("a drawing that is no drawing", () => {
  it("leaves only its own place empty, until the next one", () => {
    let draw: (tree: ModNode[]) => void = () => {};
    const mod = {
      id: "wild",
      manifest: manifest("Wild"),
      isAuthor: true,
      isDraft: false,
      process: {
        mount: ({ onTree }: { onTree: typeof draw }) => {
          draw = onTree;
          return { update() {}, event() {}, unmount() {} };
        },
      } as unknown as ModProcess,
    };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <>
        <p>HQ</p>
        <ModMount mod={mod} component="Bar" props={{}} />
      </>,
    );
    let endless = el("b");
    for (let i = 0; i < 40; i++) endless = el("b", {}, [endless, endless]);
    for (const wild of [{ type: "div" } as unknown as ModNode, endless]) {
      useMods.getState().clearProblem("wild");
      act(() => draw([wild]));
      expect(screen.getByText("HQ")).toBeInTheDocument();
      expect(isBroken(useMods.getState().problems.wild, "Bar")).toBe(true);
      act(() => draw([el("b", {}, ["fine"])]));
      expect(screen.getByText("fine")).toBeInTheDocument();
    }
    quiet.mockRestore();
  });
});

describe("which mods run", () => {
  const mod = (over: Partial<HqMod>): HqMod => ({
    id: "m",
    enabled: true,
    live: { manifest: manifest("live"), author: "ana" },
    canUndo: false,
    draft: null,
    chat: [],
    writing: false,
    clashes: [],
    paused: null,
    ...over,
  });
  it("prefers the person's draft, and skips mods that are off", () => {
    const names = (m: HqMod) =>
      runningMods([m], "ben").map((r) => [r.manifest.name, r.isAuthor]);
    expect(names(mod({}))).toEqual([["live", false]]);
    expect(names(mod({ enabled: false }))).toEqual([]);
    expect(names(mod({ enabled: false, draft: manifest("draft") }))).toEqual([
      ["draft", true],
    ]);
  });
  it("gives a spot to the person's draft, else to the newest mod", () => {
    const run = (id: string, isDraft = false) => ({
      mod: { id, manifest: manifest(id), isAuthor: true, isDraft },
    });
    expect(winner([])).toBeUndefined();
    expect(winner([run("a"), run("b")])?.mod.id).toBe("b");
    expect(winner([run("a", true), run("b")])?.mod.id).toBe("a");
  });
  it("shows private channels only to a mod its viewer wrote", () => {
    const s = useBolsterHqStore.getState();
    const base = s.channels[0];
    useBolsterHqStore.setState({
      channels: [
        { ...base, id: "open", private: false },
        { ...base, id: "secret", private: true, memberIds: [s.currentUserId] },
      ],
    });
    const seen = (isAuthor: boolean) =>
      (
        reads.channels(
          { id: "m", manifest: manifest("x"), isAuthor, isDraft: false },
          {},
        ) as { id: string }[]
      ).map((c) => c.id);
    expect(seen(true)).toEqual(["open", "secret"]);
    expect(seen(false)).toEqual(["open"]);
    expect(() =>
      reads.messages(
        { id: "m", manifest: manifest("x"), isAuthor: false, isDraft: false },
        { channelId: "secret" },
      ),
    ).toThrow("not available");
  });
  it("draws in a private channel, or hears of it, only by the same rule", () => {
    const run = (isAuthor: boolean) => ({
      id: "m",
      manifest: manifest("x"),
      isAuthor,
      isDraft: false,
    });
    useBolsterHqStore.setState({ view: "channel", activeChannelId: "secret" });
    expect(maySee(run(true), { channelId: "secret" })).toBe(true);
    expect(maySee(run(false), { channelId: "secret" })).toBe(false);
    expect(maySee(run(false), { channelId: "open" })).toBe(true);
    expect(maySee(run(false), { channelId: "dm:person:a:b" })).toBe(false);
    expect(maySee(run(false), {})).toBe(true);
    expect(reads.where(run(true), {})).toMatchObject({ channelId: "secret" });
    expect(reads.where(run(false), {})).toEqual({
      view: "channel",
      channelId: null,
    });
  });
});

describe("what a mod changes in tasks and files", () => {
  const mod = {
    id: "m",
    manifest: manifest("x"),
    isAuthor: false,
    isDraft: false,
  };
  it("is held to what it can see and what makes sense", () => {
    const s = useBolsterHqStore.getState();
    const task = {
      title: "T",
      assigneeId: s.currentUserId,
      due: "Today",
      status: "todo" as const,
      source: "channel" as const,
    };
    useBolsterHqStore.setState({
      channels: [
        { ...s.channels[0], id: "open", private: false },
        {
          ...s.channels[0],
          id: "secret",
          private: true,
          memberIds: [s.currentUserId],
        },
      ],
      tasks: [
        { ...task, id: "t1", channelId: "open" },
        { ...task, id: "t2", channelId: "secret" },
      ],
    });
    actions.updateTask(mod, { taskId: "t1", status: "review", title: "New" });
    expect(useBolsterHqStore.getState().tasks[0]).toMatchObject({
      title: "New",
      status: "review",
      due: "Today",
    });
    for (const args of [
      { taskId: "t2", title: "x" },
      { taskId: "t1", status: "gone" },
      { taskId: "t1", assigneeId: "nobody" },
      { taskId: "t1", channelId: "secret" },
      { taskId: "t1", title: " " },
    ])
      expect(() => actions.updateTask(mod, args)).toThrow();
  });
});

describe("files a mod may use", () => {
  const theirs = {
    id: "m",
    manifest: manifest("x"),
    isAuthor: false,
    isDraft: false,
  };
  const own = { ...theirs, isAuthor: true };
  const inBrain = (repoId: string) => ({ repoId, path: "pages/pay.md" });
  const show = (...files: Parameters<typeof fileWith>[0][]) =>
    useFiles.setState({ files: byId(...files.map(fileWith)) });
  const listed = (mod: typeof own) =>
    (reads.files(mod, {}) as { path: string }[]).map((f) => f.path);

  it("are those everyone can open, and its author's own while they look", () => {
    show(
      { id: "old", updatedAt: "2026-01-01T10:00:00.000Z" },
      { id: "plan" },
      { id: "pay", everyone: null },
      // An admin sees it, but was never given it.
      { id: "theirs", everyone: null, onlyAsAdmin: true, role: "owner" },
      { id: "gone", trashed: true },
      { id: "bin", kind: "folder", trashed: true },
      { id: "in-bin", parentId: "bin" },
      { id: "table", kind: "database" },
      { id: "row", parentId: "table" },
    );
    expect(listed(theirs)).toEqual(["plan", "table", "old"]);
    expect(listed(own)).toEqual(["plan", "pay", "table", "old"]);
    for (const [id, others, author] of [
      ["plan", true, true],
      ["pay", false, true],
      ["theirs", false, false],
      ["gone", false, false],
      ["in-bin", false, false],
      ["row", true, true],
      ["nothing", false, false],
    ] as const) {
      expect(maySee(theirs, { filePath: id }), id).toBe(others);
      expect(maySee(own, { filePath: id }), id).toBe(author);
    }
  });

  it("are named by their place in the company brain, as they were before", () => {
    const { brainDocs } = useBolsterHqStore.getState();
    const doc = {
      ...Object.values(brainDocs)[0],
      ...inBrain("r"),
      summary: "What we pay",
    };
    useBolsterHqStore.setState({ brainDocs: { [doc.path]: doc } });
    show({ id: "pay", title: "Pay", brain: inBrain("r") });
    expect(reads.files(theirs, {})).toEqual([
      {
        path: "pages/pay.md",
        title: "Pay",
        kind: "page",
        summary: "What we pay",
        updated: "2026-12-01",
      },
    ]);
    actions.open(theirs, { filePath: "pages/pay.md" });
    expect(useBolsterHqStore.getState()).toMatchObject({
      view: "file",
      activeFileId: "pay",
    });
    show({ id: "pay", brain: inBrain("r"), everyone: null });
    // On every object in JavaScript, and still not a file.
    expect(() => actions.open(theirs, { filePath: "constructor" })).toThrow(
      "That page is not available",
    );
    expect(() => actions.open(theirs, { filePath: "pages/pay.md" })).toThrow(
      "not available",
    );
  });

  it("are not heard of when another one of the same path is private", () => {
    show(
      { id: "a", brain: inBrain("a") },
      { id: "b", brain: inBrain("b"), everyone: null },
    );
    expect(maySee(theirs, { filePath: "pages/pay.md" })).toBe(false);
    expect(maySee(own, { filePath: "pages/pay.md" })).toBe(true);
  });

  it("are read from the server, and again only after they changed", async () => {
    const read = vi
      .spyOn(modServer.files, "read")
      .mockImplementation(async (_mod, path) => ({
        path,
        title: path,
        kind: "page",
        text: `${read.mock.calls.length}`,
        updated: "2026-12-01",
      }));
    show({ id: "plan" }, { id: "pay", everyone: null });
    expect(await reads.file(theirs, { path: "pay" })).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(await reads.file(theirs, { path: "plan" })).toMatchObject({
      text: "1",
    });
    await reads.file(theirs, { path: "plan" });
    expect(read).toHaveBeenCalledTimes(1);
    show({ id: "plan", rev: 2 });
    expect(await reads.file(theirs, { path: "plan" })).toMatchObject({
      text: "2",
    });
    show({ id: "plan", kind: "database" }, { id: "row", parentId: "plan" });
    await reads.file(theirs, { path: "plan" });
    show(
      { id: "plan", kind: "database" },
      { id: "row", parentId: "plan", rev: 2 },
    );
    await reads.file(theirs, { path: "plan" });
    expect(read).toHaveBeenCalledTimes(4);
    read.mockRestore();
  });

  it("can be opened as soon as the mod has made one", async () => {
    const save = vi
      .spyOn(modServer.files, "save")
      .mockResolvedValue(fileWith({ id: "new" }));
    show();
    expect(
      await actions.saveFile(theirs, { title: "New", text: "Hi" }),
    ).toEqual({ path: "new" });
    expect(save).toHaveBeenCalledWith(theirs, {
      path: undefined,
      title: "New",
      text: "Hi",
    });
    actions.open(theirs, { filePath: "new" });
    expect(useBolsterHqStore.getState().activeFileId).toBe("new");
    save.mockRestore();
  });

  it("reach a mod that watches one in the order they were asked for", async () => {
    const answers: ((text: string) => void)[] = [];
    const read = vi.spyOn(modServer.files, "read").mockImplementation(
      (_mod, path) =>
        new Promise((answer) => {
          answers.push((text) =>
            answer({ path, title: path, kind: "page", text, updated: "" }),
          );
        }),
    );
    show({ id: "plan" });
    const process = new ModProcess(
      {
        ...theirs,
        manifest: { ...theirs.manifest, permissions: ["read:file"] },
      },
      vi.fn(),
    );
    const frame = document.querySelector("iframe");
    const send = vi.spyOn(frame?.contentWindow as Window, "postMessage");
    const pushed = () =>
      send.mock.calls
        .map(([m]) => m as { kind: string; value?: { text: string } })
        .filter((m) => m.kind === "push")
        .map((m) => m.value?.text);
    const call = { kind: "call", id: 1, op: "watch" };
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame?.contentWindow,
        data: {
          kind: "said",
          text: JSON.stringify({
            ...call,
            args: ["file", { path: "plan" }, 7],
          }),
        },
      }),
    );
    answers[0]("first");
    await vi.waitFor(() => expect(pushed()).toEqual(["first"]));
    show({ id: "plan", rev: 2 });
    show({ id: "plan", rev: 3 });
    answers[2]("third");
    await vi.waitFor(() => expect(pushed()).toEqual(["first", "third"]));
    answers[1]("second");
    await new Promise((r) => setTimeout(r));
    expect(pushed()).toEqual(["first", "third"]);
    process.stop();
    read.mockRestore();
  });

  it("tell a mod when they change", () => {
    const heard = vi.fn();
    const stop = onDataChange(heard);
    show({ id: "plan", rev: 5 });
    useOpenFile.setState({ fileId: "plan" });
    // Who else is there is no business of a mod.
    useOpenFile.setState({ visitors: [] });
    expect(heard).toHaveBeenCalledTimes(2);
    useOpenFile.setState({ panel: "agent" });
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    useOpenFile.setState({ fileId: null, panel: null });
    expect(heard).toHaveBeenCalledTimes(3);
  });
});

describe("when a mod goes wrong", () => {
  /** Runs a mod's code the way its sandbox does, and returns what it says. */
  const sandbox = (code: string) => {
    const said: Record<string, unknown>[] = [];
    let hear = (_: { data: unknown }) => {};
    const scope = {
      postMessage: (message: string) => said.push(JSON.parse(message)),
      addEventListener: (type: string, fn: typeof hear) => {
        if (type === "message") hear = fn;
      },
    };
    new Function(
      "self",
      workerSource.replace("/* MOD CODE */", () => code),
    )(scope);
    return {
      send: (data: unknown) => hear({ data }),
      errors: async () => {
        await new Promise((r) => setTimeout(r));
        return said.filter((m) => m.kind === "error");
      },
      said,
    };
  };
  const mount = (component: string) => ({
    kind: "mount",
    mountId: 7,
    component,
    props: {},
  });

  it("says which part cannot be shown, and only then", async () => {
    const code = `
      mod.component("Setup", () => { throw new Error("setup"); });
      mod.component("Draw", () => () => { throw new Error("draw"); });
      mod.component("Fine", () => () => h("button", {
        onClick: () => { throw new Error("click"); },
      }));
      mod.component("Late", () => {
        hq.read("tasks").then(() => { throw new Error("late"); });
        return () => "ok";
      });`;
    for (const name of ["Setup", "Draw", "Missing"]) {
      const { send, errors } = sandbox(code);
      send(mount(name));
      expect(await errors(), name).toMatchObject([{ mountId: 7 }]);
    }
    const { send, errors } = sandbox(code);
    send(mount("Fine"));
    send({ kind: "event", mountId: 7, handler: 0, detail: {} });
    const [clicked, ...more] = await errors();
    expect(more).toEqual([]);
    expect(clicked).toMatchObject({ message: "click" });
    expect(clicked).not.toHaveProperty("mountId");
    expect(await sandbox('throw new Error("top");').errors()).toMatchObject([
      { message: "top" },
    ]);
  });

  it("takes nothing from a mod but text of a sane length", () => {
    const mod = {
      id: "loud",
      manifest: manifest("Loud"),
      isAuthor: true,
      isDraft: false,
    };
    const tree = { kind: "tree", mountId: 1, tree: ["hi"] };
    for (const [text, reason] of [
      [JSON.stringify(tree), null],
      [tree, /cannot read/],
      ["{", /cannot read/],
      [" ".repeat(5_000_001), /too much/],
    ] as const) {
      const problem = vi.fn();
      const drawn = vi.fn();
      const process = new ModProcess(mod, problem);
      process.mount({ component: "Bar", props: {}, onTree: drawn });
      const frame = document.querySelector("iframe");
      window.dispatchEvent(
        new MessageEvent("message", {
          source: frame?.contentWindow,
          data: { kind: "said", text },
        }),
      );
      if (reason)
        expect(problem).toHaveBeenCalledWith(
          expect.stringMatching(reason),
          ALL_BROKEN,
        );
      else expect(drawn).toHaveBeenCalledWith(["hi"]);
      process.stop();
    }
  });

  it("gives back only what broke, and keeps saying why", () => {
    const { addProblem, clearProblem } = useMods.getState();
    const now = () => useMods.getState().problems.m;
    const broken = () =>
      ["A", "B"].filter((component) => isBroken(now(), component));
    addProblem("m", "a request failed");
    expect(now().message).toBe("a request failed");
    expect(broken()).toEqual([]);
    addProblem("m", "A cannot draw", "A");
    addProblem("m", "another request failed");
    expect(now().message).toBe("A cannot draw");
    expect(broken()).toEqual(["A"]);
    addProblem("m", "It stopped responding", ALL_BROKEN);
    expect(broken()).toEqual(["A", "B"]);
    clearProblem("m");
    expect(broken()).toEqual([]);
  });
});
