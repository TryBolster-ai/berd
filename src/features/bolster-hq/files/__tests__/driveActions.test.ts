import { beforeEach, describe, expect, it, vi } from "vitest";
import { fileApi } from "../api";
import {
  copyFiles,
  deleteForever,
  restoreFiles,
  trashFiles,
} from "../drive/actions";
import { useFileDialog } from "../drive/dialogs";
import { NO_FILTERS } from "../drive/filters";
import { forgetUndo, undoLast } from "../drive/undo";
import { driveActions, useDrive } from "../drive/useDrive";
import { useFiles } from "../useFiles";
import { byId, fileWith } from "./driveFiles";

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const trash = byId(
  fileWith({
    id: "folder",
    kind: "folder",
    role: "owner",
    trashed: true,
    trashedAt: "2026-12-05",
  }),
  fileWith({
    id: "earlier",
    parentId: "folder",
    role: "owner",
    trashed: true,
    trashedAt: "2026-12-04",
  }),
);

/** What the server is asked, in order. */
let asked: string[] = [];
const listen = (name: "trash" | "untrash" | "remove") =>
  vi.spyOn(fileApi, name).mockImplementation(async (id: string) => {
    asked.push(`${name} ${id}`);
    await settled();
  });

beforeEach(() => {
  asked = [];
  forgetUndo();
  useFiles.setState({ files: trash });
  listen("trash");
  listen("untrash");
  listen("remove");
});

describe("the trash", () => {
  it("restores a folder before what was in it, and undoes it the other way", async () => {
    await restoreFiles([trash.earlier, trash.folder]);
    expect(asked).toEqual(["untrash folder", "untrash earlier"]);
    asked = [];
    undoLast();
    await settled();
    await settled();
    await settled();
    expect(asked).toEqual(["trash earlier", "trash folder"]);
  });

  it("deletes a folder once, with what is in it", async () => {
    const deleting = deleteForever([trash.earlier, trash.folder]);
    const { dialog } = useFileDialog.getState();
    if (dialog?.kind !== "ask") throw new Error("did not ask");
    dialog.answer("yes");
    await deleting;
    expect(asked).toEqual(["remove folder"]);
  });

  it("does not send thousands of requests at once", async () => {
    const many = Array.from({ length: 450 }, (_, i) =>
      fileWith({ id: `f${i}` }),
    );
    useFiles.setState({ files: byId(...many) });
    let waiting = 0;
    let most = 0;
    vi.mocked(fileApi.trash).mockImplementation(async () => {
      waiting += 1;
      most = Math.max(most, waiting);
      await settled();
      waiting -= 1;
    });
    await trashFiles(many);
    expect(fileApi.trash).toHaveBeenCalledTimes(many.length);
    expect(most).toBeLessThanOrEqual(100);
  });
});

describe("copies", () => {
  const copyInto = async (onlyMine: boolean) => {
    const share = vi.spyOn(fileApi, "share").mockResolvedValue(null);
    share.mockClear();
    vi.spyOn(fileApi, "copy").mockImplementation(async (_id, to) =>
      fileWith({ id: "copy", parentId: to?.parentId ?? null }),
    );
    const plan = fileWith({ id: "plan" });
    useFiles.setState({ files: byId(plan) });
    await copyFiles([plan], { parentId: null, onlyMine });
    return share.mock.calls;
  };

  it("are private when pasted among the private files", async () => {
    expect(await copyInto(true)).toEqual([["copy", { access: "private" }]]);
    expect(useFiles.getState().files.copy.everyone).toBeNull();
  });

  it("are as open as their place anywhere else", async () => {
    expect(await copyInto(false)).toEqual([]);
  });
});

describe("a new folder", () => {
  it("shows where it was made, with its name ready to change", () => {
    useDrive.setState({
      place: "recent",
      query: "budget",
      filters: { ...NO_FILTERS, type: "pdf" },
    });
    driveActions.nameNew("new", { parentId: null });
    expect(useDrive.getState()).toMatchObject({
      place: "all",
      query: "",
      filters: NO_FILTERS,
      renaming: { id: "new", typed: null },
    });
    driveActions.nameNew("new", { parentId: null, onlyMine: true });
    expect(useDrive.getState().place).toBe("private");
  });
});
