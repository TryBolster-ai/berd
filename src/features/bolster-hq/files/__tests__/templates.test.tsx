import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { DateValue } from "../database/model";
import { DateEditor } from "../database/cells/DateEditor";
import { PeopleEditor } from "../database/cells/PeopleEditor";
import type { CellEditorProps } from "../database/cells/types";
import { useFileDialog } from "../drive/dialogs";
import { fileEntries } from "../drive/fileEntries";
import { NewMenu } from "../drive/NewMenu";
import { filesAt, placeOf } from "../drive/places";
import { isListed } from "../drive/tree";
import { useModes } from "../editors/page/features/together/suggesting/mode";
import type { OpenPage } from "../editors/page/features/types";
import { mentionSources } from "../editors/page/features/inline/mentions/sources";
import { StartLine } from "../templates/StartLine";
import { TemplateNote } from "../templates/TemplateNote";
import { TemplatesDialog } from "../templates/TemplatesDialog";
import type { ReadyTemplate } from "../templates/types";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { byId, fileWith, ids } from "./driveFiles";
import { openWith } from "./inlinePage";

const api = vi.hoisted(() => ({
  ready: vi.fn(),
  use: vi.fn(),
  save: vi.fn(),
  start: vi.fn(),
  undoStart: vi.fn(),
}));
vi.mock("../templates/api", () => ({ templateApi: api }));

const ready = (id: string, more: Partial<ReadyTemplate> = {}) =>
  ({
    id: `ready-${id}`,
    kind: "page",
    title: id,
    icon: "📝",
    cover: null,
    props: {},
    about: "",
    lines: [],
    ...more,
  }) as ReadyTemplate;
// Asked for once by the whole app, so it is the same for every test.
api.ready.mockResolvedValue([
  ready("Meeting notes", { about: "What was said" }),
  ready("Project brief"),
  ready("Bug triage", { kind: "database", props: { columns: [] } }),
  ready("Weekly update"),
]);

const template = { template: true };
const files = byId(
  fileWith({ id: "handbook" }),
  fileWith({ id: "visit", props: template, title: "Site visit" }),
  fileWith({ id: "photo", kind: "image", parentId: "visit" }),
  fileWith({ id: "jobs", kind: "database" }),
  fileWith({ id: "job", parentId: "jobs", props: template }),
  fileWith({ id: "review", props: template, ownerId: "ana", everyone: null }),
  fileWith({ id: "hidden", props: template, onlyAsAdmin: true }),
  fileWith({ id: "old", props: template, trashed: true, trashedAt: "2026" }),
);
const at = (place: Parameters<typeof filesAt>[0]) =>
  ids(filesAt(place, files, { me: "ana", shared: new Set() })).sort();

beforeEach(() => {
  for (const f of [api.use, api.save, api.start, api.undoStart]) f.mockReset();
  useModes.setState({}, true);
  useFiles.setState({ loaded: true, files, inPage: {}, refresh: vi.fn() });
  useBolsterHqStore.setState({ view: "file", activeFileId: null });
});

describe("where templates are", () => {
  it("has them in a place of their own and in no other list", () => {
    expect(at("templates")).toEqual(["review", "visit"]);
    expect(at("all")).toEqual(["handbook", "jobs"]);
    expect(at("private")).toEqual([]);
    expect(at("everyone")).toEqual([]);
    expect(at("trash")).toEqual(["old"]);
    expect(placeOf(files, files.visit)).toBe("templates");
  });

  it("offers what is in a template only to whoever is writing in it", () => {
    expect(isListed(files, files.photo)).toBe(false);
    expect(isListed(files, files.photo, "handbook")).toBe(false);
    expect(isListed(files, files.photo, "visit")).toBe(true);
  });

  it("has what fits a template in its menu", () => {
    const labels = (file: HqFile) =>
      fileEntries([file]).flatMap((e) => (e === "line" ? [] : [e.label]));
    expect(labels(files.handbook)).toContain("Save as template");
    expect(labels(files.jobs)).toContain("Save as template");
    expect(labels(files.visit)).toContain("New from this template");
    for (const label of ["Save as template", "Move to", "Star"])
      expect(labels(files.visit)).not.toContain(label);
  });
});

// One that stays takes the focus a moment later, and that closes the menu of another test.
const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

/** Draws what the editor of a page draws under its first line. */
const pageOf = (file: HqFile, markdown = "") => {
  const editor = openWith(markdown);
  editors.push(editor);
  const page: OpenPage = { id: file.id, file: () => file, readOnly: false };
  render(<StartLine file={file} editor={editor} page={page} />);
  return editor;
};
const line = () =>
  screen.queryByRole("region", { name: "Start from a template" });
const settled = () => act(async () => {});

describe("an empty page", () => {
  const empty = fileWith({ id: "handbook", title: "" });

  it("offers a few pages, the company's own first", async () => {
    pageOf(empty);
    await settled();
    const names = within(line() as HTMLElement)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual([
      "review",
      "Site visit",
      "📝Meeting notes",
      "All templates",
    ]);
  });

  it("stops with the first letter and comes back when that is gone", async () => {
    const editor = pageOf(empty);
    await settled();
    act(() => void editor.commands.insertContent("a"));
    expect(line()).toBeNull();
    act(() => void editor.commands.clearContent());
    expect(line()).not.toBeNull();
  });

  it("is one Tab away from the empty line, and Tab stays in a page with text", async () => {
    const user = userEvent.setup();
    const editor = pageOf(files.handbook);
    document.body.append(editor.view.dom);
    await settled();
    act(() => editor.view.dom.focus());
    await user.tab();
    expect(document.activeElement).toBe(
      within(line() as HTMLElement).getAllByRole("button")[0],
    );
    act(() => {
      editor.commands.insertContent("Plan");
      editor.view.dom.focus();
    });
    await user.tab();
    expect(document.activeElement).toBe(editor.view.dom);
  });

  it("offers nothing in a page with text, a template, a row or to one who suggests", async () => {
    pageOf(empty, "Hello");
    pageOf(files.visit);
    pageOf(fileWith({ id: "row", parentId: "jobs" }));
    useModes.setState({ handbook: "suggesting" });
    pageOf(empty);
    pageOf(fileWith({ id: "theirs", role: "commenter" }));
    await settled();
    expect(line()).toBeNull();
  });

  it("is filled in place", async () => {
    const user = userEvent.setup();
    const done = {
      before: null,
      after: "v2",
      started: { made: [], looks: {} },
    };
    api.start.mockResolvedValue({ file: { ...empty, title: "Brief" }, done });
    pageOf(empty);
    await user.click(await screen.findByRole("button", { name: /Meeting/ }));
    expect(api.start).toHaveBeenCalledWith("handbook", {
      template: "ready-Meeting notes",
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    await waitFor(() =>
      expect(useFiles.getState().files.handbook.title).toBe("Brief"),
    );
  });
});

describe("choosing a template", () => {
  it("is in the menu of everything new, for the folder it is opened in", async () => {
    const user = userEvent.setup();
    render(
      <NewMenu to={{ parentId: "folder" }}>
        <button type="button">New</button>
      </NewMenu>,
    );
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(screen.getByRole("menuitem", { name: "From a template" }));
    await waitFor(() =>
      expect(useFileDialog.getState().dialog).toEqual({
        kind: "templates",
        to: { parentId: "folder" },
      }),
    );
  });

  it("finds one by name or by what it is for, and Enter makes the file there", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    api.use.mockResolvedValue(fileWith({ id: "new" }));
    render(
      <TemplatesDialog
        dialog={{ kind: "templates", to: { parentId: "folder" } }}
        onClose={onClose}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "Bug triage" }),
    ).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), "was said{Enter}");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.use).toHaveBeenCalledWith(
      expect.objectContaining({
        template: "ready-Meeting notes",
        parentId: "folder",
      }),
    );
    await waitFor(() =>
      expect(useBolsterHqStore.getState().activeFileId).toBe("new"),
    );
  });

  it("makes one file of a double click, and shows that it is on its way", async () => {
    const user = userEvent.setup();
    let arrive = (_: HqFile) => {};
    api.use.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    render(
      <TemplatesDialog
        dialog={{ kind: "templates", to: { parentId: null } }}
        onClose={() => {}}
      />,
    );
    const brief = await screen.findByRole("button", { name: "Project brief" });
    const card = brief.closest("li");
    await user.dblClick(brief);
    await user.click(screen.getByRole("button", { name: "Weekly update" }));
    expect(api.use).toHaveBeenCalledTimes(1);
    expect(card).toHaveAttribute("aria-busy", "true");
    await act(async () => arrive(fileWith({ id: "new" })));
    expect(card).toHaveAttribute("aria-busy", "false");
  });

  it("offers no database to fill a page with", async () => {
    render(
      <TemplatesDialog
        dialog={{ kind: "templates", fills: files.handbook }}
        onClose={() => {}}
      />,
    );
    await screen.findByRole("button", { name: "Project brief" });
    expect(screen.queryByRole("button", { name: "Bug triage" })).toBeNull();
  });
});

describe("an open template", () => {
  it("says that it is one and makes a copy to fill in", async () => {
    const user = userEvent.setup();
    api.use.mockResolvedValue(fileWith({ id: "copy" }));
    render(<TemplateNote file={files.visit} />);
    expect(screen.getByRole("note")).toHaveTextContent("This is a template.");
    await user.click(screen.getByRole("button", { name: "Use template" }));
    expect(api.use).toHaveBeenCalledWith(
      expect.objectContaining({ template: "visit", parentId: null }),
    );
  });

  it("offers whoever uses it and the day they do after an @", async () => {
    const [mentions] = mentionSources;
    const find = async (file: HqFile, query = "") =>
      (
        await mentions.find(query, {
          id: file.id,
          file: () => file,
          readOnly: false,
        })
      ).map((s) => `${s.label}: ${s.detail}`);
    const inTemplate = await find(files.visit);
    expect(inTemplate.slice(0, 2)).toEqual([
      "Today: The day the template is used",
      "Me: Whoever uses the template",
    ]);
    // Only one of them says "Today".
    expect(inTemplate.filter((s) => s.startsWith("Today"))).toHaveLength(1);
    expect((await find(files.visit, "me"))[0]).toMatch(/^Me:/);
    expect((await find(files.handbook)).join()).not.toContain("template");
  });
});

describe("the cells of a template", () => {
  const cell = (row: HqFile, value: CellEditorProps["value"] = null) => ({
    databaseId: "jobs",
    column: {
      id: "c",
      name: "Cell",
      type: "date",
    } as CellEditorProps["column"],
    row,
    value,
    isOver: { current: false },
    onSave: vi.fn(),
    onClose: vi.fn(),
  });

  it("can be the day it is used, without a time or an end", async () => {
    const user = userEvent.setup();
    const props = cell(files.job);
    const { rerender } = render(<DateEditor {...props} />);
    const use = () => screen.getByRole("switch", { name: /template is used/ });
    await user.click(use());
    expect(props.onSave).toHaveBeenLastCalledWith({ start: "today" });
    const value: DateValue = { start: "today" };
    rerender(<DateEditor {...props} value={value} />);
    expect(use()).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "End date" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Time" })).toBeDisabled();
    await user.click(use());
    expect(props.onSave).toHaveBeenLastCalledWith(null);
  });

  it("can be whoever uses it", async () => {
    const user = userEvent.setup();
    const props = cell(files.job);
    render(<PeopleEditor {...props} />);
    await user.click(screen.getByText("Whoever uses the template"));
    expect(props.onSave).toHaveBeenCalledWith(["me"]);
  });

  it("offers neither in an ordinary row", () => {
    const row = fileWith({ id: "row", parentId: "jobs" });
    render(<DateEditor {...cell(row)} />);
    render(<PeopleEditor {...cell(row)} />);
    expect(screen.queryByText(/template/)).toBeNull();
  });
});
