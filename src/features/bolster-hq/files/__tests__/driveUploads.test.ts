import { beforeEach, describe, expect, it, vi } from "vitest";
import { fileApi } from "../api";
import {
  type Brought,
  fromFiles,
  nameCopied,
  readDrop,
} from "../drive/dropped";
import { useFileDialog } from "../drive/dialogs";
import { planUploads } from "../drive/uploadPlan";
import { uploadActions, uploadTo, useUploads } from "../drive/uploads";
import { filesInZip } from "../drive/zip";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { byId, fileWith } from "./driveFiles";

const brought = (name: string, ...path: string[]): Brought => ({
  path,
  file: new File(["x"], name),
});
const there = byId(
  fileWith({ id: "project", kind: "folder", title: "Project" }),
  fileWith({ id: "logo", kind: "image", title: "Logo", ext: "png" }),
  fileWith({
    id: "locked",
    kind: "pdf",
    title: "Terms",
    ext: "pdf",
    role: "viewer",
  }),
  fileWith({ id: "readme", title: "Read me" }),
  fileWith({
    id: "inside",
    kind: "pdf",
    title: "A",
    ext: "pdf",
    parentId: "project",
  }),
);

describe("deciding what an upload becomes", () => {
  const plan = (what: Brought[], onSame: "version" | "both" | "skip") =>
    planUploads(what, there, null, onSame).uploads.map((u) => [
      u.name,
      u.over?.id ?? null,
    ]);

  it("saves over a file of the same name, whatever its capitals", () => {
    expect(plan([brought("logo.PNG")], "version")).toEqual([
      ["logo.PNG", "logo"],
    ]);
    expect(plan([brought("logo.png")], "both")).toEqual([
      ["logo (2).png", null],
    ]);
    expect(plan([brought("logo.png")], "skip")).toEqual([]);
  });

  it("never replaces a page or a file they may not change", () => {
    expect(
      plan([brought("Read me.md"), brought("Terms.pdf")], "version"),
    ).toEqual([
      ["Read me (2).md", null],
      ["Terms (2).pdf", null],
    ]);
  });

  it("looks in the folder with the same name", () => {
    expect(plan([brought("A.pdf", "project")], "version")).toEqual([
      ["A.pdf", "inside"],
    ]);
    expect(plan([brought("A.pdf", "New")], "version")).toEqual([
      ["A.pdf", null],
    ]);
  });
});

describe("reading what was dropped", () => {
  const entry = (name: string, inside?: unknown[]) => ({
    name,
    isFile: !inside,
    file: (done: (f: File) => void) => done(new File(["x"], name)),
    createReader: () => {
      const left = [...(inside ?? [])];
      // As Chrome does: a few at a time, then none.
      return {
        readEntries: (done: (some: unknown[]) => void) =>
          done(left.splice(0, 2)),
      };
    },
  });
  const drop = (...entries: unknown[]) =>
    readDrop({
      items: entries.map((e) => ({
        kind: "file",
        webkitGetAsEntry: () => e,
      })),
      files: [],
    } as unknown as DataTransfer);

  it("keeps folders, empty ones too, and leaves out what the computer adds", async () => {
    const found = await drop(
      entry("Trip", [
        entry("a.txt"),
        entry("b.txt"),
        entry("c.txt"),
        entry(".DS_Store"),
        entry("Empty", []),
      ]),
      entry("d.txt"),
    );
    expect(found.map((b) => [...b.path, b.file?.name ?? ""].join("/"))).toEqual(
      ["Trip/a.txt", "Trip/b.txt", "Trip/c.txt", "Trip/Empty/", "d.txt"],
    );
  });

  it("reads the path that a folder button gives", () => {
    const file = new File(["x"], "a.txt");
    Object.defineProperty(file, "webkitRelativePath", { value: "Trip/a.txt" });
    expect(fromFiles([file])[0].path).toEqual(["Trip"]);
  });

  it("names a copied picture by its time and leaves other files alone", () => {
    const at = new Date(2026, 11, 23, 9, 5, 7);
    expect(nameCopied(new File([], "image.png"), at).name).toBe(
      "Pasted image 2026-12-23 at 09.05.07.png",
    );
    expect(nameCopied(new File([], "plan.pdf"), at).name).toBe("plan.pdf");
  });
});

describe("uploading", () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const states = () => useUploads.getState().items.map((i) => i.state);
  let finish: ((file: HqFile) => void)[] = [];

  beforeEach(() => {
    uploadActions.clear();
    useFiles.setState({ files: {} });
    finish = [];
    vi.spyOn(fileApi, "upload").mockImplementation(
      () => new Promise((resolve) => finish.push(resolve)),
    );
  });

  it("sends three at once and the next when one is done", async () => {
    await uploadTo(
      ["1", "2", "3", "4"].map((n) => brought(`${n}.txt`)),
      { parentId: null },
    );
    await settled();
    expect(states()).toEqual(["sending", "sending", "sending", "waiting"]);
    finish[0](fileWith({ id: "one" }));
    await settled();
    expect(states()).toEqual(["done", "sending", "sending", "sending"]);
    expect(useFiles.getState().files.one).toBeDefined();
  });

  it("makes each folder once", async () => {
    let made = 0;
    const create = vi
      .spyOn(fileApi, "create")
      .mockImplementation(async (input) =>
        fileWith({
          id: `folder-${++made}`,
          kind: "folder",
          title: input.title,
          parentId: input.parentId ?? null,
        }),
      );
    await uploadTo(
      [
        brought("a.txt", "Trip"),
        brought("b.txt", "Trip"),
        brought("c.txt", "Trip", "Photos"),
      ],
      { parentId: null },
    );
    await settled();
    expect(create.mock.calls.map(([f]) => f.title)).toEqual(["Trip", "Photos"]);
    expect(vi.mocked(fileApi.upload).mock.calls[2][1].parentId).toBe(
      "folder-2",
    );
  });

  it("says what went wrong and tries again when asked", async () => {
    vi.mocked(fileApi.upload).mockRejectedValueOnce(new Error("No connection"));
    await uploadTo([brought("a.txt")], { parentId: null });
    await settled();
    const [failed] = useUploads.getState().items;
    expect(failed).toMatchObject({ state: "failed", problem: "No connection" });
    uploadActions.retry(failed.id);
    await settled();
    expect(states()).toEqual(["sending"]);
  });

  it("stops one that is cancelled", async () => {
    await uploadTo([brought("a.txt")], { parentId: null });
    await settled();
    const { signal } = vi.mocked(fileApi.upload).mock.calls[0][2] ?? {};
    uploadActions.cancel(useUploads.getState().items[0].id);
    expect(signal?.aborted).toBe(true);
    expect(states()).toEqual([]);
  });

  it("sends none of those that wait when all are cancelled", async () => {
    const names = ["1", "2", "3", "4", "5"];
    const save = vi
      .spyOn(fileApi, "save")
      .mockImplementation(() => new Promise(() => {}));
    useFiles.setState({
      files: byId(
        ...names.map((n) =>
          fileWith({ id: n, kind: "text", title: n, ext: "txt" }),
        ),
      ),
    });
    const uploading = uploadTo(
      names.map((n) => brought(`${n}.txt`)),
      { parentId: null },
    );
    const { dialog } = useFileDialog.getState();
    if (dialog?.kind !== "ask") throw new Error("did not ask");
    dialog.answer("version");
    await uploading;
    await settled();
    expect(save).toHaveBeenCalledTimes(3);
    uploadActions.clear();
    await settled();
    expect(save).toHaveBeenCalledTimes(3);
  });
});

describe("a zip", () => {
  it("keeps folders, numbers equal names and puts pages in a page beside it", () => {
    const files = byId(
      fileWith({ id: "trip", kind: "folder", title: "Trip" }),
      fileWith({
        id: "a",
        kind: "pdf",
        title: "A",
        ext: "pdf",
        parentId: "trip",
      }),
      fileWith({
        id: "b",
        kind: "pdf",
        title: "A",
        ext: "pdf",
        parentId: "trip",
        position: 2,
      }),
      fileWith({
        id: "empty",
        kind: "folder",
        title: "Empty",
        parentId: "trip",
        position: 3,
      }),
      fileWith({ id: "page", title: "Plan" }),
      fileWith({ id: "sub", title: "Part", parentId: "page" }),
      fileWith({ id: "gone", title: "Gone", parentId: "trip", trashed: true }),
    );
    expect(
      filesInZip(files, [files.trip, files.page]).map((e) => e.path),
    ).toEqual([
      "Trip/A.pdf",
      "Trip/A (2).pdf",
      "Trip/Empty",
      "Plan.md",
      "Plan/Part.md",
    ]);
    // Chosen together with its folder, as with "select all" in search results.
    expect(
      filesInZip(files, [files.a, files.trip]).map((e) => e.path),
    ).not.toContain("A.pdf");
  });

  it("puts nothing outside the folder it is opened in", () => {
    const files = byId(
      fileWith({ id: "up", kind: "folder", title: ".." }),
      fileWith({ id: "in", title: "Notes", parentId: "up" }),
    );
    expect(filesInZip(files, [files.up]).map((e) => e.path)).toEqual([
      "__/Notes.md",
    ]);
  });
});
