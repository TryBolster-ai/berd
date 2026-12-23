import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { afterMove, audienceOf, describeChange, TOP } from "../drive/audience";
import { useFileDialog } from "../drive/dialogs";
import { canMoveTo, moveFiles, placesBetween } from "../drive/moves";
import { moveTargets } from "../drive/moveTargets";
import { forgetUndo, undoLast } from "../drive/undo";
import type { FilePeople, HqFile } from "../types";
import { useFiles } from "../useFiles";
import { byId, fileWith } from "./driveFiles";

const people = [
  { id: "cleo", name: "Cleo" },
  { id: "dev", name: "Dev" },
];
const files = byId(
  fileWith({ id: "open", kind: "folder", position: 1 }),
  fileWith({ id: "inner", kind: "folder", parentId: "open" }),
  fileWith({ id: "closed", kind: "folder", position: 2, everyone: null }),
  fileWith({ id: "looking", kind: "folder", position: 3, role: "viewer" }),
  fileWith({ id: "plan", position: 4, role: "owner" }),
  fileWith({ id: "notes", position: 5, role: "owner" }),
  fileWith({ id: "sheet", kind: "sheet", position: 6, role: "owner" }),
);

describe("where files can go", () => {
  const can = (id: string, to: string | null) =>
    canMoveTo(files, [files[id]], to);
  it("not into themselves, nor where someone may only look", () => {
    expect(can("open", "inner")).toBe(false);
    expect(can("open", "open")).toBe(false);
    expect(can("plan", "looking")).toBe(false);
    expect(can("plan", "gone")).toBe(false);
    expect(can("plan", "inner")).toBe(true);
  });
  it("only pages into a page", () => {
    expect(can("notes", "plan")).toBe(true);
    expect(can("sheet", "plan")).toBe(false);
    expect(can("open", "plan")).toBe(false);
  });
  it("offers pages in the dialog only when pages move", () => {
    const names = (file: HqFile, search = "") =>
      moveTargets(files, [file], new Set(), search).map((t) => t.folder?.id);
    expect(names(files.notes)).toContain("plan");
    expect(names(files.sheet)).not.toContain("plan");
    expect(names(files.sheet, "in")).toEqual(["inner"]);
  });
});

describe("who can open a file after a move", () => {
  const audience = (
    everyone: FilePeople["everyone"],
    some: Record<string, "viewer" | "commenter" | "editor" | "owner">,
  ) =>
    audienceOf({
      access: null,
      everyone,
      from: null,
      people: Object.entries(some).map(([personId, role]) => ({
        personId,
        role,
      })),
    } as FilePeople);

  it("names those who lose it, and those who get it", () => {
    const secret = audience(null, { ana: "owner", cleo: "editor" });
    const now = audience("editor", { ben: "owner" });
    const lost = afterMove({ ownerId: "ben" }, now, TOP, secret);
    expect(describeChange(now, lost, people, "it")).toEqual([
      "Dev will lose access to it.",
    ]);
    expect(describeChange(lost, now, people, "it")).toEqual([
      "Everyone will be able to open it.",
    ]);
  });

  it("lets people who were added to the file itself come along", () => {
    const from = audience(null, { ben: "owner", cleo: "viewer" });
    const now = audience(null, { ben: "owner", cleo: "viewer", dev: "editor" });
    const after = afterMove({ ownerId: "ben" }, now, from, audience(null, {}));
    expect([...after.people.keys()].sort()).toEqual(["ben", "dev"]);
  });

  it("says nothing when nobody gains or loses", () => {
    expect(describeChange(TOP, TOP, people, "it")).toEqual([]);
  });
});

describe("moving", () => {
  const update = vi.fn();
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const now = (id: string) => useFiles.getState().files[id];

  beforeEach(() => {
    forgetUndo();
    useFiles.setState({ files });
    useFileDialog.setState({ dialog: null });
    useBolsterHqStore.setState({
      currentUserId: "ben",
      people: people.map((p) => ({ ...p, permissions: [] })) as never,
    });
    useFileDialog.setState({ dialog: null });
    update.mockReset();
    update.mockImplementation(async (id: string, change: Partial<HqFile>) => ({
      ...now(id),
      ...change,
    }));
    vi.spyOn(fileApi, "update").mockImplementation(update);
    vi.spyOn(fileApi, "people").mockImplementation(async (id) => ({
      access: null,
      everyone: files[id].everyone,
      from: null,
      people: [{ personId: "ben", role: "owner" }],
    }));
  });

  it("shows at once and can be taken back before the server answers", async () => {
    let answer = () => {};
    update.mockImplementationOnce(
      (id: string, change: Partial<HqFile>) =>
        new Promise((resolve) => {
          answer = () => resolve({ ...now(id), ...change });
        }),
    );
    const moving = moveFiles([files.plan], "open");
    await settled();
    expect(now("plan").parentId).toBe("open");
    undoLast();
    answer();
    await moving;
    await settled();
    expect(now("plan")).toMatchObject({ parentId: null, position: 4 });
  });

  it("asks first when people lose access, and stops when they say no", async () => {
    const moving = moveFiles([files.plan], "closed");
    await settled();
    const { dialog } = useFileDialog.getState();
    if (dialog?.kind !== "ask") throw new Error("did not ask");
    expect(dialog.question.text).toEqual([
      "Cleo and Dev will lose access to it.",
    ]);
    dialog.answer(null);
    await moving;
    expect(update).not.toHaveBeenCalled();
    expect(now("plan").parentId).toBeNull();
  });

  it("does not go on when it cannot find out who would lose access", async () => {
    vi.mocked(fileApi.people).mockRejectedValue(new Error("No connection"));
    await moveFiles([files.plan], "closed");
    expect(update).not.toHaveBeenCalled();
    expect(useFileDialog.getState().dialog?.kind).not.toBe("ask");
  });

  it("does not open a file to everyone by taking a move back", async () => {
    // It is in someone's private folder, which this person cannot see.
    const mine = fileWith({ id: "mine", role: "owner", everyone: null });
    useFiles.setState({ files: { ...files, mine } });
    vi.mocked(fileApi.people).mockResolvedValue({
      access: null,
      everyone: null,
      from: null,
      people: [],
    });
    const moving = moveFiles([mine], "closed");
    await settled();
    const { dialog } = useFileDialog.getState();
    if (dialog?.kind === "ask") dialog.answer("yes");
    await moving;
    expect(now("mine").parentId).toBe("closed");
    undoLast();
    await settled();
    expect(now("mine").parentId).toBe("closed");
  });

  it("puts a file between two others", async () => {
    await moveFiles([files.sheet], null, "plan");
    expect(now("sheet").position).toBeGreaterThan(files.looking.position);
    expect(now("sheet").position).toBeLessThan(files.plan.position);
  });

  it("keeps the others moved when the server refuses one", async () => {
    update.mockRejectedValueOnce(new Error("no"));
    await moveFiles([files.plan, files.notes], "open");
    expect(now("plan").parentId).toBeNull();
    expect(now("notes").parentId).toBe("open");
  });
});

describe("places in an order", () => {
  it("finds room between, before and after, until there is none", () => {
    expect(placesBetween(1, 2, 1)).toEqual([1.5]);
    expect(placesBetween(undefined, 1, 1)?.[0]).toBeLessThan(1);
    expect(placesBetween(4, undefined, 2)).toEqual([5, 6]);
    expect(placesBetween(1, 1 + 1e-7, 1)).toBeNull();
  });
});
