import type { Viewer } from "@embedpdf/viewer-react";
import { formOf } from "./formOf";
import { findQuote } from "./quotes";
import type { FieldValue, PageRef } from "./viewerTypes";

/* What the agent can do in a PDF. It fills in these steps, the server checks their
   shape (server/files/pdf/steps.mjs), and here they are carried out by the same
   viewer the person uses, so each can be undone. Words that are not in the PDF and
   fields that do not exist are told back in plain words, never guessed. */

export type PdfStep =
  | { do: "highlight"; quote: string; note?: string; page?: number }
  | { do: "comment"; page: number; text: string }
  | { do: "fill"; values: Record<string, unknown> }
  | { do: "rotate"; pages: unknown[]; by: number }
  | { do: "move"; pages: unknown[]; before?: number }
  | { do: "delete"; pages: unknown[] };

/** Pale, so that the words under it stay easy to read. */
const MARKER = "#fde68a";
/** Where a note about a whole page goes, in points from its top right corner. */
const CORNER = 36;
const NOTE = 20;

/**
 * Carries the steps out in order and says how each went, one line each.
 *
 * All page numbers are those of the PDF as it was before the first step, because
 * that is what the agent has seen.
 */
export async function carryOut(
  viewer: Viewer,
  steps: unknown[],
): Promise<string> {
  const pages = viewer.documents.listPages().map((p) => p.ref);
  const said: string[] = [];
  for (const step of steps) {
    try {
      said.push(await carryOutOne(viewer, pages, step as PdfStep));
    } catch (err) {
      said.push(
        `Not done (${(step as PdfStep).do}): ${(err as Error).message}`,
      );
    }
  }
  return said.join("\n");
}

async function carryOutOne(
  viewer: Viewer,
  pages: PageRef[],
  step: PdfStep,
): Promise<string> {
  const pageOf = (n: unknown) => {
    const page = pages[Number(n) - 1];
    if (!page || !Number.isInteger(Number(n)))
      throw new Error(`There is no page ${n}, the PDF has ${pages.length}.`);
    return page;
  };
  const edit = () => {
    const pageEdit = viewer.get("pageEdit");
    if (!pageEdit.canEdit())
      throw new Error("The pages of this PDF may not be changed.");
    return pageEdit;
  };
  const names = (list: unknown[]) =>
    `${list.length === 1 ? "page" : "pages"} ${list.join(", ")}`;

  switch (step.do) {
    case "highlight": {
      const [hit] = await findQuote(viewer, step.quote, step.page);
      if (!hit)
        return `Not found in the PDF, so not highlighted: “${step.quote}”`;
      await viewer.get("annotation").create(hit.page, {
        subtype: "highlight",
        quadPoints: hit.segments.map((s) => s.quad),
        color: MARKER,
        ...(step.note ? { contents: step.note } : {}),
      });
      return `Highlighted on page ${hit.pageIndex + 1}: “${step.quote}”`;
    }
    case "comment": {
      const page = pageOf(step.page);
      const { width } = viewer.documents.getPage(page)?.size ?? { width: 612 };
      const notes = viewer.get("annotation");
      const x = width - CORNER - NOTE;
      // Below the ones that are there, so that none hides another.
      const above = notes
        .list({ pages: [page] })
        .filter((n) => n.subtype === "text" && Math.abs(n.rect.x - x) < NOTE);
      const y = Math.max(CORNER, ...above.map((n) => n.rect.y + NOTE * 1.4));
      await notes.create(page, {
        subtype: "text",
        rect: { x, y, width: NOTE, height: NOTE },
        contents: step.text,
        color: MARKER,
      });
      return `Put a note on page ${step.page}`;
    }
    case "fill":
      return fill(viewer, step.values);
    case "rotate": {
      const by = ((step.by % 360) + 360) % 360;
      if (by !== 90 && by !== 180 && by !== 270)
        throw new Error("Pages turn by 90, 180 or 270 degrees.");
      await edit().rotateBy(step.pages.map(pageOf), by === 270 ? -90 : by);
      return `Turned ${names(step.pages)}`;
    }
    case "move": {
      const to =
        step.before === undefined ? "end" : { before: pageOf(step.before) };
      await edit().reorder(step.pages.map(pageOf), to);
      return `Moved ${names(step.pages)} ${
        step.before === undefined ? "to the end" : `before page ${step.before}`
      }`;
    }
    case "delete": {
      const gone = step.pages.map(pageOf);
      if (new Set(gone).size >= viewer.documents.listPages().length)
        throw new Error("A PDF needs at least one page.");
      await edit().delete(gone);
      return `Deleted ${names(step.pages)}`;
    }
  }
}

async function fill(viewer: Viewer, values: Record<string, unknown>) {
  const form = await formOf(viewer);
  const fields = form?.list() ?? [];
  if (!form || fields.length === 0)
    return "Nothing was filled in: this PDF has no form fields.";
  const { skipped, failed } = await form.importValues(
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [name, plain(value)]),
    ),
  );
  const known = new Set(fields.map((f) => f.name));
  const wrong = new Set<string>();
  const problems = skipped.map(({ ref: name, reason }) => {
    wrong.add(name);
    return known.has(name)
      ? `“${name}” was not filled in: ${reason}`
      : `There is no field “${name}”`;
  });
  for (const { ref: name, error } of failed) {
    wrong.add(name);
    problems.push(`“${name}” was not filled in: ${error.message}`);
  }
  const done = Object.keys(values).filter((name) => !wrong.has(name));
  if (problems.some((p) => p.startsWith("There is no")))
    problems.push(`The fields are: ${[...known].join(", ")}`);
  return [done.length ? `Filled in ${done.join(", ")}` : "", ...problems]
    .filter(Boolean)
    .join(". ");
}

/** Models write numbers where a form has text. */
const plain = (value: unknown): FieldValue =>
  Array.isArray(value)
    ? value.map(String)
    : typeof value === "boolean" || value === null
      ? value
      : String(value);
