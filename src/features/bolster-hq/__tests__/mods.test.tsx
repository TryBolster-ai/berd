import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error The server is plain JavaScript without types.
import * as catalog from "../../../../server/mods/catalog.mjs";
import { FaIcon } from "../components/FaIcon";
import { renderTree } from "../mods/runtime/renderTree";
import { actions, reads } from "../mods/runtime/sdk";
import type { HqMod, ModManifest, ModNode } from "../mods/types";
import { MOD_ANCHORS, MOD_POSITIONS, winner } from "../mods/types";
import { runningMods } from "../mods/useMods";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

const el = (
  type: string,
  props: Record<string, unknown> = {},
  children: ModNode[] = [],
  on: Record<string, number> = {},
): ModNode => ({ type, props, on, children });
const show = (tree: ModNode[], send = vi.fn()) =>
  render(<div>{renderTree(tree, { linkHosts: ["github.com"], send })}</div>);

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
  it("leaves restricted pages alone unless its author is looking", () => {
    const s = useBolsterHqStore.getState();
    const repo = { ...s.connectedRepos[0], id: "r", private: false };
    const doc = {
      ...Object.values(s.brainDocs)[0],
      repoId: "r",
      path: "pages/pay.md",
      restricted: true,
    };
    useBolsterHqStore.setState({
      connectedRepos: [repo],
      brainDocs: { [doc.path]: doc },
    });
    expect(reads.file(mod, { path: doc.path })).toBeNull();
    expect(reads.file({ ...mod, isAuthor: true }, { path: doc.path })).toEqual(
      expect.objectContaining({ path: doc.path }),
    );
    expect(() =>
      actions.saveFile(mod, { path: doc.path, text: "gone" }),
    ).toThrow("not available");
  });
});
