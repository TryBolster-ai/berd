import type { Viewer } from "@embedpdf/viewer-react";
import type { FieldValue } from "./viewerTypes";

/** Everything someone can do to a PDF, by how it can be passed on. */
export interface PdfChanges {
  /** What is drawn or written on the pages: marks, notes, shapes, pictures. */
  onNotes: () => void;
  /** What is filled in on a form. */
  onValue: (field: string, value: FieldValue) => void;
  /** Pages, the outline, attached files and signatures. These change the file as a
      whole. */
  onRest: () => void;
  /** Text that is still being typed on a page or in a form. The viewer only passes it
      on, as one of the others, once they leave the field. */
  onTyping: () => void;
}

/** Tells about what this person does, and not about what comes from others. */
export function watchChanges(
  viewer: Viewer,
  element: HTMLElement | null,
  { onNotes, onValue, onRest, onTyping }: PdfChanges,
): () => void {
  type Said = { origin?: { kind: string } };
  const mine =
    <T extends Said>(tell: (said: T) => void) =>
    (said: T) => {
      if (said.origin?.kind !== "remote") tell(said);
    };
  const typing = () => {
    if (
      viewer.tryGet("form")?.getFocusedField() ||
      viewer.tryGet("annotation")?.text.getEditing()
    )
      onTyping();
  };
  element?.addEventListener("input", typing);
  const notes = viewer.tryGet("annotation");
  const signature = viewer.tryGet("signature");
  const stops = [
    notes?.onCreated(mine(onNotes)),
    notes?.onUpdated(mine(onNotes)),
    notes?.onDeleted(mine(onNotes)),
    notes?.onReordered(mine(onNotes)),
    viewer.tryGet("form")?.onValueChanged(
      mine(({ field }) => {
        const all = viewer.get("form").exportValues();
        onValue(field.name, all[field.name] ?? null);
      }),
    ),
    viewer.documents.onPagesChanged(onRest),
    viewer.tryGet("outline")?.onChanged(mine(onRest)),
    viewer.tryGet("attachment")?.onChanged(mine(onRest)),
    signature?.onFilled(onRest),
    signature?.onCleared(onRest),
    signature?.onSigned(onRest),
  ];
  return () => {
    element?.removeEventListener("input", typing);
    for (const stop of stops) stop?.();
  };
}
