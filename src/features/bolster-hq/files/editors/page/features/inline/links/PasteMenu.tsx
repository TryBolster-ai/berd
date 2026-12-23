import type { Editor } from "@tiptap/core";
import { Floating, rectOfText } from "../common/Floating";
import { heldRange } from "../common/held";
import { linkState } from "./linkState";
import { choicesFor, choose, closeChoices } from "./pasted";

/** Below an address that was just pasted. The caret stays in the text, so typing on
    closes it and changes nothing. */
export function PasteMenu({ editor }: { editor: Editor }) {
  const pasted = linkState.use(editor, (s) => s.pasted);
  if (!pasted) return null;
  return (
    <Floating
      editor={editor}
      anchor={() => {
        const range = heldRange(editor);
        return range && rectOfText(editor, range.from, range.to);
      }}
      onClose={() => closeChoices(editor)}
      className="b-paste-menu"
      room={170}
    >
      <div className="b-eyebrow px-2 pt-1.5 pb-1">Show as</div>
      <div role="listbox" aria-label="Show the link as">
        {choicesFor(pasted.url).map((choice, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the text has the keys
          // biome-ignore lint/a11y/useFocusableInteractive: the text has the focus
          <div
            key={choice.key}
            role="option"
            aria-selected={i === pasted.active}
            className="b-suggestion"
            onMouseMove={() =>
              i !== pasted.active &&
              linkState.set(editor, { pasted: { ...pasted, active: i } })
            }
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(editor, i)}
          >
            {choice.icon}
            <span className="truncate">{choice.label}</span>
          </div>
        ))}
      </div>
    </Floating>
  );
}
