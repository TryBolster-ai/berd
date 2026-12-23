import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyPage,
  markdownToPage,
  readPage,
} from "@hq-shared/page/format.mjs";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import { FileScreen } from "../files/screen/FileScreen";
import { type HqFile, isEmptyPage } from "../files/types";
import { useFiles } from "../files/useFiles";
import type { ModPosition } from "../mods/types";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/** The mods that are running, which draw their name and the page they are told of. */
const running = vi.hoisted(() => ({ mods: [] as unknown[] }));
vi.mock("../mods/ModHost", () => ({
  useActiveMods: () => running.mods,
  ModMount: ({
    mod,
    props,
  }: {
    mod: { id: string };
    props: { filePath?: string };
  }) => <p>{`${mod.id} on ${props.filePath}`}</p>,
}));
vi.mock("../files/editors/registry", () => ({
  EDITORS: {
    page: () => <p>The page</p>,
    pdf: () => <p>The PDF</p>,
  },
  EditorNotLoaded: class extends Error {},
}));
vi.mock("../files/screen/presence", () => ({ joinFile: () => () => {} }));
vi.mock("../files/screen/FileHeader", () => ({ FileHeader: () => null }));
vi.mock("../files/panels/agent/useAgentHere", () => ({
  useAgentHere: () => {},
}));

const mod = (id: string, isAuthor: boolean, position: ModPosition) => ({
  id,
  isAuthor,
  isDraft: false,
  manifest: { inject: [{ anchor: "file.page", position, component: "P" }] },
});
const open = (file: Partial<HqFile>) => {
  useFiles.setState({
    loaded: true,
    files: byId(fileWith({ id: "plan", size: 400, ...file })),
  });
  useBolsterHqStore.setState({ view: "file", activeFileId: "plan" });
  return render(<FileScreen fileId="plan" />);
};

describe("mods on an open page", () => {
  beforeEach(() => {
    running.mods = [mod("theirs", false, "before"), mod("own", true, "after")];
  });

  it("draw around a page that is open to everyone", () => {
    open({});
    for (const words of ["theirs on plan", "The page", "own on plan"])
      expect(screen.getByText(words)).toBeInTheDocument();
  });

  it("are told of the page by its path in the company brain", () => {
    open({ brain: { repoId: "r", path: "pages/plan.md" } });
    expect(screen.getByText("own on pages/plan.md")).toBeInTheDocument();
  });

  it("leave a private page to a mod of the person looking", () => {
    open({ everyone: null });
    expect(screen.queryByText(/theirs/)).toBeNull();
    expect(screen.getByText("own on plan")).toBeInTheDocument();
  });

  it("are not on a page someone sees only as an admin, or in the trash", () => {
    for (const file of [
      { everyone: null, onlyAsAdmin: true },
      { trashed: true },
    ]) {
      const { unmount } = open(file);
      expect(screen.getByText("The page")).toBeInTheDocument();
      expect(screen.queryByText(/on plan/)).toBeNull();
      unmount();
    }
  });

  it("leave as soon as someone makes the page private", () => {
    open({});
    act(() =>
      useFiles.setState({
        files: byId(fileWith({ id: "plan", size: 400, everyone: null })),
      }),
    );
    expect(screen.queryByText(/theirs/)).toBeNull();
    expect(screen.getByText("own on plan")).toBeInTheDocument();
  });

  it("can stand in for a page, but not for a new one or another file", () => {
    running.mods = [mod("own", true, "replace")];
    const first = open({});
    expect(screen.queryByText("The page")).toBeNull();
    first.unmount();
    const empty = open({ size: 80 });
    expect(screen.getByText("The page")).toBeInTheDocument();
    // Still the same after the first words.
    act(() =>
      useFiles.setState({ files: byId(fileWith({ id: "plan", size: 400 })) }),
    );
    expect(screen.getByText("The page")).toBeInTheDocument();
    empty.unmount();
    open({ kind: "pdf" });
    expect(screen.getByText("The PDF")).toBeInTheDocument();
  });

  it("know an empty page by how the server writes one", () => {
    const isEmpty = (page: unknown) =>
      isEmptyPage(fileWith({ id: "p", size: JSON.stringify(page).length }));
    expect(isEmpty(emptyPage())).toBe(true);
    expect(isEmpty(readPage(emptyPage()))).toBe(true);
    expect(isEmpty(markdownToPage("a"))).toBe(false);
  });
});
