import type { Viewer } from "@embedpdf/viewer-react";

const LOOK_MS = 25;
/** A form that takes longer than this is not going to come. */
const LONGEST_MS = 10_000;

/**
 * The form, once its fields are known. The viewer reads them a moment after it shows
 * the pages, and an agent that was quicker was told that the PDF has none.
 */
export async function formOf(viewer: Viewer) {
  const form = viewer.tryGet("form");
  const end = Date.now() + LONGEST_MS;
  while (form?.getStatus() === "loading" && Date.now() < end)
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
  return form;
}
