import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { isComposing } from "@/features/bolster-hq/chat/composing";
import { blockById, blockEl, changeBlock } from "../../inline/common/blocks";
import { Floating } from "../../inline/common/Floating";
import { toAddress } from "../../inline/links/addresses";
import { mediaState } from "../state";

const ASKS = {
  alt: {
    label: "Alt text",
    hint: "What is in the picture, for people who cannot see it",
    attr: "alt",
  },
  link: { label: "Link", hint: "https://", attr: "url" },
} as const;

/** One field about a block: the words for who cannot see a picture, or its address. */
export function AskForm({ editor }: { editor: Editor }) {
  const asking = mediaState.use(editor, (s) => s.asking);
  return asking ? <Form key={asking.id} editor={editor} {...asking} /> : null;
}

function Form({
  editor,
  id,
  what,
}: {
  editor: Editor;
  id: string;
  what: keyof typeof ASKS;
}) {
  const { label, hint, attr } = ASKS[what];
  const [text, setText] = useState(() =>
    String(blockById(editor.state.doc, id)?.node.attrs[attr] ?? ""),
  );
  const [problem, setProblem] = useState(false);
  const close = () => {
    mediaState.set(editor, { asking: null });
    editor.view.focus();
  };
  const save = () => {
    if (what === "alt") changeBlock(editor, id, { alt: text.trim() || null });
    else {
      const url = toAddress(text);
      const now = blockById(editor.state.doc, id);
      if (!url) return setProblem(true);
      const range = now && { from: now.pos, to: now.pos + now.node.nodeSize };
      if (range && url !== now.node.attrs.url) {
        // The bookmark reads the new website's title and picture.
        if (now.node.type.name === "embed")
          editor.commands.putEmbed(url, range);
        else editor.commands.putBookmark(url, range);
      }
    }
    close();
  };
  return (
    <Floating
      editor={editor}
      anchor={() => {
        const el = blockEl(editor, id);
        const rect = el?.getBoundingClientRect();
        return rect ? new DOMRect(rect.left, rect.top, 0, 32) : null;
      }}
      onClose={close}
      label={label}
      className="b-ask-form"
      room={90}
    >
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          // biome-ignore lint/a11y/noAutofocus: opened to type in it
          autoFocus
          className="b-input min-w-0 flex-1 px-2.5 py-1.5"
          aria-label={label}
          aria-invalid={problem}
          placeholder={hint}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && isComposing(e)) e.preventDefault();
          }}
        />
        <button type="submit" className="b-btn b-btn-bolster">
          Save
        </button>
      </form>
      {problem && (
        <p
          role="alert"
          className="px-1 pt-1.5 text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          That is not an address of a website
        </p>
      )}
    </Floating>
  );
}
