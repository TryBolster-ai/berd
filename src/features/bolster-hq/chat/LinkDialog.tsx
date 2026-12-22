import { isComposing } from "./composing";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../workflows/fields";

/** Adds "https://" to a bare address. Null when it is not a web or email one. */
export function toWebAddress(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^[^@/:]+@[^@/]+\.[^@/]+$/.test(text)) return `mailto:${text}`;
  const address = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)
    ? text
    : `https://${text}`;
  return /^(https?:\/\/[^/]+|mailto:.+)/i.test(address) ? address : null;
}

/** Adds, changes or removes the link at the cursor or on the selected text. */
export function LinkDialog({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) {
  const [initial] = useState(() => {
    // The whole link counts, wherever in it the cursor is.
    editor.commands.extendMarkRange("link");
    const { from, to } = editor.state.selection;
    return {
      from,
      to,
      text: editor.state.doc.textBetween(
        from,
        to,
        " ",
        (node) => node.attrs.token ?? "",
      ),
      href: (editor.getAttributes("link").href as string) ?? "",
    };
  });
  const [text, setText] = useState(initial.text);
  const [href, setHref] = useState(initial.href);
  const [error, setError] = useState("");
  const range = { from: initial.from, to: initial.to };

  const save = () => {
    const address = toWebAddress(href);
    if (!address) {
      setError("Enter a web address, such as example.com/page");
      return;
    }
    const chain = editor.chain().setTextSelection(range);
    // Unchanged text keeps its other formatting.
    if (text.trim() && text === initial.text) chain.setLink({ href: address });
    else
      chain.insertContentAt(range, {
        type: "text",
        text: text.trim() || href.trim(),
        marks: [{ type: "link", attrs: { href: address } }],
      });
    chain.run();
    onClose();
  };

  return (
    <HqDialog
      title={initial.href ? "Edit link" : "Add link"}
      onClose={onClose}
      footer={
        <>
          {initial.href && (
            <button
              type="button"
              onClick={() => {
                editor.chain().setTextSelection(range).unsetLink().run();
                onClose();
              }}
              className="b-btn b-btn-ghost mr-auto"
            >
              Remove link
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button type="button" onClick={save} className="b-btn b-btn-bolster">
            Save
          </button>
        </>
      }
    >
      {/* Not a form: the message box can sit inside one. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Enter saves */}
      <div
        className="space-y-4"
        onKeyDown={(e) => {
          // Enter also confirms a word in Japanese or Chinese input.
          if (e.key !== "Enter" || isComposing(e)) return;
          e.preventDefault();
          save();
        }}
      >
        <Labelled label="Text">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="Link">
          <input
            type="url"
            // With text selected, only the address is missing.
            data-start-here={initial.text ? true : undefined}
            value={href}
            onChange={(e) => setHref(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
