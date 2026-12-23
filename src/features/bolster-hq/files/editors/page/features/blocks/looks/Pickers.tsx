import type { Editor } from "@tiptap/core";
import { useStore } from "zustand";
import { EmojiPicker } from "../../../../../../chat/EmojiPicker";
import { LanguagePicker } from "../code/LanguagePicker";
import { newUndoStep } from "../keys/step";
import { setAttrs } from "../model/changes";
import { unitById } from "../model/units";
import type { OpenPage } from "../../types";
import { Popup } from "../Popup";
import { elementOf, uiOf, usePressed } from "../ui";

/** Choosing the icon of a callout and the language of code. One of them is open at a
    time, below the button in its block. */
export function Pickers({ editor, page }: { editor: Editor; page: OpenPage }) {
  const ui = uiOf(page);
  const picking = useStore(ui, (s) => s.picking);
  usePressed(ui, picking?.id ?? null);
  if (!picking) return null;
  const { what, id } = picking;
  const close = () => ui.setState({ picking: null });

  const set = (setting: Record<string, string | null>) => {
    close();
    const { state, view } = editor;
    // Others may have moved it, or deleted it.
    const unit = unitById(state.doc, id);
    if (unit) {
      newUndoStep(state);
      const { tr } = state;
      setAttrs(tr, unit.pos, setting);
      view.dispatch(tr);
    }
    view.focus();
  };
  const anchor = () =>
    elementOf(editor, id)
      ?.querySelector(what === "icon" ? ".b-callout-icon" : ".b-code-language")
      ?.getBoundingClientRect() ?? null;

  if (what === "language")
    return (
      <Popup
        editor={editor}
        anchor={anchor}
        onClose={close}
        label="Language"
        className="b-card b-scroll b-handle-panel"
        room={320}
      >
        <LanguagePicker
          now={unitById(editor.state.doc, id)?.node.attrs.language ?? ""}
          onPick={(language) => set({ language: language || null })}
        />
      </Popup>
    );
  return (
    <Popup
      editor={editor}
      anchor={anchor}
      onClose={close}
      label="Icon"
      room={320}
    >
      <EmojiPicker
        onPick={(icon) => set({ icon })}
        onClose={(escaped) => {
          close();
          if (escaped) editor.view.focus();
        }}
      />
    </Popup>
  );
}
