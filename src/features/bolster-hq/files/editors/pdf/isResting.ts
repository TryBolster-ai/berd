import type { Viewer } from "@embedpdf/viewer-react";

/** Whether other bytes can be shown without interrupting a line someone is drawing or
    words they are typing. */
export function isResting(viewer: Viewer | null): boolean {
  if (!viewer) return true;
  const notes = viewer.tryGet("annotation");
  return (
    !notes?.draft.get() &&
    !notes?.text.getEditing() &&
    !viewer.tryGet("form")?.getFocusedField() &&
    !viewer.tryGet("selection")?.isSelecting()
  );
}
