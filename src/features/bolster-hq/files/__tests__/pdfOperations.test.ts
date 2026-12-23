import type { Viewer } from "@embedpdf/viewer-react";
import { expect, test } from "vitest";
import { carryOut } from "../editors/pdf/operations";
import { textOf } from "../editors/pdf/textOf";

interface Note {
  page: string;
  subtype: string;
  contents?: string;
  rect: { x: number; y: number };
}

/** A PDF whose pages are these words, with the parts of the viewer that are used. */
function fakePdf(words: string[], fields: Record<string, string> = {}) {
  // Like the viewer, it knows the fields a moment after it is open.
  let isLoading = true;
  setTimeout(() => {
    isLoading = false;
  }, 20);
  let pages = words.map((text, i) => ({ ref: `p${i}`, text }));
  const notes: Note[] = [];
  const parts = {
    annotation: {
      list: ({ pages: on }: { pages?: string[] } = {}) =>
        notes.filter((n) => !on || on.includes(n.page)),
      create: async (page: string, more: Omit<Note, "page">) => {
        notes.push({ ...more, page });
      },
    },
    selection: {
      readTextInRange: async ({ start }: { start: { page: string } }) =>
        pages.find((p) => p.ref === start.page)?.text ?? "",
    },
    search: {
      findAll: async ({ text }: { text: string }) =>
        pages.flatMap((p, pageIndex) =>
          p.text.includes(text)
            ? [{ page: p.ref, pageIndex, segments: [{ quad: [] }] }]
            : [],
        ),
    },
    form: {
      getStatus: () => (isLoading ? "loading" : "ready"),
      list: () =>
        Object.entries(isLoading ? {} : fields).map(([name, value]) => ({
          kind: "text",
          name,
          value,
        })),
      importValues: async (values: Record<string, string>) => {
        const skipped = [];
        const failed = [];
        for (const [name, value] of Object.entries(values))
          if (!(name in fields)) skipped.push({ ref: name, reason: "unknown" });
          else if (value === "too long")
            failed.push({ ref: name, error: { message: "It is too long" } });
          else fields[name] = value;
        return { applied: [], skipped, failed };
      },
    },
    pageEdit: {
      canEdit: () => true,
      delete: async (gone: string[]) => {
        pages = pages.filter((p) => !gone.includes(p.ref));
      },
      reorder: async (moved: string[], to: "end" | { before: string }) => {
        const rest = pages.filter((p) => !moved.includes(p.ref));
        const at =
          to === "end"
            ? rest.length
            : rest.findIndex((p) => p.ref === to.before);
        const those = moved.map((ref) => pages.find((p) => p.ref === ref));
        rest.splice(at, 0, ...(those as typeof pages));
        pages = rest;
      },
      rotateBy: async () => {},
    },
  };
  const viewer = {
    get: (name: keyof typeof parts) => parts[name],
    tryGet: (name: keyof typeof parts) => parts[name] ?? null,
    documents: {
      listPages: () => pages,
      getPage: () => ({ size: { width: 600 } }),
      getPageIndex: (ref: string) => pages.findIndex((p) => p.ref === ref),
    },
  } as unknown as Viewer;
  return { viewer, notes, fields, order: () => pages.map((p) => p.text) };
}

test("words that are not in the PDF are reported, and the rest is done", async () => {
  const { viewer, notes } = fakePdf(["Rent is due on Monday"]);
  const said = await carryOut(viewer, [
    { do: "highlight", quote: "due on Friday" },
    { do: "highlight", quote: "due on Monday", note: "Check" },
  ]);
  expect(said.split("\n")).toEqual([
    expect.stringContaining("Not found in the PDF"),
    "Highlighted on page 1: “due on Monday”",
  ]);
  expect(notes).toEqual([expect.objectContaining({ contents: "Check" })]);
});

test("words that are there more than once are taken from the page that was meant", async () => {
  const { viewer, notes } = fakePdf(["Total", "Nothing", "Total"]);
  await carryOut(viewer, [{ do: "highlight", quote: "Total", page: 3 }]);
  expect(notes[0].page).toBe("p2");
});

test("page numbers are the ones from before the first step", async () => {
  const { viewer, order } = fakePdf(["one", "two", "three", "four"]);
  await carryOut(viewer, [
    { do: "delete", pages: [1] },
    { do: "move", pages: [4], before: 2 },
  ]);
  expect(order()).toEqual(["four", "two", "three"]);
});

test("a page that is not there stops only its own step", async () => {
  const { viewer, notes, order } = fakePdf(["one"]);
  const said = await carryOut(viewer, [
    { do: "delete", pages: [7] },
    { do: "delete", pages: [1] },
    { do: "comment", page: 1, text: "Fine" },
  ]);
  expect(said).toContain("There is no page 7, the PDF has 1.");
  expect(said).toContain("needs at least one page");
  expect(order()).toEqual(["one"]);
  expect(notes).toHaveLength(1);
});

test("notes on the same page do not hide each other", async () => {
  const { viewer, notes } = fakePdf(["one"]);
  const note = { do: "comment", page: 1, text: "Hello" };
  await carryOut(viewer, [note, note, note]);
  expect(new Set(notes.map((n) => n.rect.y)).size).toBe(3);
});

test("fields that do not exist or refuse the value are named, once each", async () => {
  const { viewer, fields } = fakePdf(["Form"], { name: "", city: "" });
  const said = await carryOut(viewer, [
    { do: "fill", values: { name: "Ada", city: "too long", phone: 5 } },
  ]);
  expect(fields.name).toBe("Ada");
  expect(said).toBe(
    "Filled in name. There is no field “phone”. “city” was not filled in: It is too long. The fields are: name, city",
  );
});

test("an agent reads the pages, the notes on them and the form", async () => {
  const { viewer } = fakePdf(["Rent", "", "End"], { name: "Ada", city: "" });
  await carryOut(viewer, [{ do: "comment", page: 3, text: "Why?" }]);
  expect(await textOf(viewer)).toBe(
    "# Page 1\nRent\n\n# Page 3\nEnd\nNote: Why?\n\n# Form\nname: Ada\ncity: ",
  );
});
