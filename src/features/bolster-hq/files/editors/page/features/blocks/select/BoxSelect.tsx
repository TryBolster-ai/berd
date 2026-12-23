import type { Editor } from "@tiptap/core";
import { createPortal } from "react-dom";
import { useBox } from "./box";
import "./select.css";

/** The box someone draws over blocks to select them. */
export function BoxSelect({ editor }: { editor: Editor }) {
  const box = useBox(editor);
  return box
    ? createPortal(
        <div className="b-select-box" style={box} />,
        document.querySelector(".bolster-hq-root") ?? document.body,
      )
    : null;
}
