import type { PageFeature } from "../../types";
import { Handle } from "./Handle";
import "./handle.css";

/** Adding, moving and changing whole blocks with the mouse or a finger. */
export const handle: PageFeature = {
  Overlay: ({ editor, page }) =>
    page.readOnly ? null : <Handle editor={editor} page={page} />,
};
