import type { Viewer } from "@embedpdf/viewer-react";
import { formOf } from "./formOf";
import type { FormField } from "./viewerTypes";

/** More than any page has. The viewer stops where the text does. */
const TO_THE_END = 10_000_000;

/**
 * What the PDF says now, for the agent: each page with the notes on it, then the
 * form. The server gives it in the same shape, see server/files/reading/pdf.mjs, for
 * when nobody has it open.
 */
export async function textOf(viewer: Viewer): Promise<string> {
  const selection = viewer.get("selection");
  const notes = viewer.tryGet("annotation")?.list() ?? [];
  const parts: string[] = [];
  for (const [i, { ref: page }] of viewer.documents.listPages().entries()) {
    const text = await selection.readTextInRange({
      start: { page, index: 0 },
      end: { page, index: TO_THE_END },
    });
    const written = notes
      .filter(
        (n) =>
          viewer.documents.getPageIndex(n.page) === i &&
          n.contents?.trim() &&
          n.subtype !== "popup",
      )
      .map((n) => `Note: ${n.contents?.trim()}`);
    const words = [text.trim(), ...written].filter(Boolean).join("\n");
    if (words) parts.push(`# Page ${i + 1}\n${words}`);
  }
  const form = fieldLines((await formOf(viewer))?.list() ?? []);
  if (form.length) parts.push(`# Form\n${form.join("\n")}`);
  return parts.join("\n\n");
}

/** What is filled in, or null for a button, a signature and a password. */
function answerIn(field: FormField): string | null {
  switch (field.kind) {
    case "text":
      return field.password ? null : field.value;
    case "combobox":
      return field.value;
    case "listbox":
      return field.selectedValues.join(", ");
    case "checkbox":
      return field.checked ? "yes" : "";
    case "radio":
      return field.value === "Off" ? "" : field.value;
    default:
      return null;
  }
}

/** The empty fields too: an agent that fills them in has to know their names. */
export function fieldLines(fields: readonly FormField[]): string[] {
  return fields.flatMap((field) => {
    const answer = answerIn(field);
    if (answer === null) return [];
    const options = "options" in field && field.options.map((o) => o.label);
    const choice = options ? ` (${options.join(" / ")})` : "";
    return `${field.name}${choice}: ${answer}`;
  });
}
