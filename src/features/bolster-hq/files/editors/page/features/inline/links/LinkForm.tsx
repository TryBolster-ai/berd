import type { Editor } from "@tiptap/core";
import { useId, useRef, useState } from "react";
import { isComposing } from "@/features/bolster-hq/chat/composing";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { tellProblem } from "@/features/bolster-hq/files/drive/tell";
import { FileIcon } from "@/features/bolster-hq/files/FileIcon";
import { fileLink } from "@/features/bolster-hq/files/links";
import { fileActions, useFiles } from "@/features/bolster-hq/files/useFiles";
import type { OpenPage } from "../../types";
import { Floating, rectOfText } from "../common/Floating";
import { findFiles, whereIs } from "../common/files";
import { heldRange } from "../common/held";
import { isRefusedAddress, shortAddress, toAddress } from "./addresses";
import { closeLinkForm, linkState, setLink } from "./linkState";

interface Choice {
  key: string;
  label: string;
  detail: string;
  icon: React.ReactNode;
  /** The address to link to. Made first when it is a new page. */
  url: () => string | Promise<string>;
}

const ICON = "h-4 w-4 shrink-0";

function choicesFor(typed: string, page: OpenPage): Choice[] {
  const words = typed.trim();
  const address = toAddress(words);
  const files = findFiles(words, { most: 8, from: page.id })
    .filter((f) => f.id !== page.id)
    .map((file) => ({
      key: file.id,
      label: file.title || "Untitled",
      detail: whereIs(file),
      icon: <FileIcon file={file} className={ICON} />,
      url: () => fileLink(file.id),
    }));
  return [
    ...(address
      ? [
          {
            key: "address",
            label: shortAddress(address),
            detail: address.startsWith("mailto:") ? "Email" : "Website",
            icon: <FaIcon name="globe" className={ICON} />,
            url: () => address,
          },
        ]
      : []),
    ...files,
    ...(words && !address && !isRefusedAddress(words)
      ? [
          {
            key: "new",
            label: `New page “${words}”`,
            detail: "Inside this page",
            icon: <FaIcon name="plus" className={ICON} />,
            url: async () =>
              fileLink(
                (
                  await fileActions.create({
                    kind: "page",
                    title: words,
                    parentId: page.id,
                  })
                ).id,
              ),
          },
        ]
      : []),
  ];
}

/** Links the selected text to a page or a website, found or typed in one field. */
export function LinkForm({ editor, page }: { editor: Editor; page: OpenPage }) {
  const editing = linkState.use(editor, (s) => s.editing);
  return editing ? (
    <Form key={editing.url} editor={editor} page={page} url={editing.url} />
  ) : null;
}

function Form({
  editor,
  page,
  url,
}: {
  editor: Editor;
  page: OpenPage;
  url: string;
}) {
  const [typed, setTyped] = useState(url);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  // Again when a file is made or gets another name.
  useFiles((s) => s.files);
  const choices = typed === url && url ? [] : choicesFor(typed, page);

  const finish = (next: string | null) => {
    if (editor.isDestroyed) return;
    const range = heldRange(editor);
    closeLinkForm(editor);
    if (range) {
      setLink(editor, range, next);
      editor.commands.setTextSelection(range.to);
    }
    editor.view.focus();
  };
  /** A new page takes a moment, and a second Enter must not make another one. */
  const isMaking = useRef(false);
  const choose = async (choice: Choice | undefined) => {
    if (isMaking.current) return;
    if (!choice) return typed.trim() ? undefined : finish(null);
    isMaking.current = true;
    try {
      finish(await choice.url());
    } catch (err) {
      tellProblem(err);
    } finally {
      isMaking.current = false;
    }
  };

  return (
    <Floating
      editor={editor}
      anchor={() => {
        const range = heldRange(editor);
        return range && rectOfText(editor, range.from, range.to);
      }}
      onClose={() => closeLinkForm(editor)}
      label="Link"
      className="b-suggest-menu"
      room={340}
    >
      <div className="flex items-center gap-1">
        <input
          ref={input}
          // biome-ignore lint/a11y/noAutofocus: opened to type in it
          autoFocus
          onFocus={(e) => e.target.select()}
          className="b-input min-w-0 flex-1 px-2.5 py-1.5"
          role="combobox"
          aria-label="Link to"
          aria-expanded={choices.length > 0}
          aria-controls={listId}
          aria-activedescendant={
            choices[active] ? `${listId}-${active}` : undefined
          }
          placeholder="Paste a link or find a page"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (isComposing(e)) return;
            if (e.key === "Enter") {
              e.preventDefault();
              if (typed === url && url) finish(url);
              else void choose(choices[active]);
            }
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!step || choices.length === 0) return;
            e.preventDefault();
            setActive((active + step + choices.length) % choices.length);
          }}
        />
        {url && (
          <button
            type="button"
            className="b-tool"
            aria-label="Remove link"
            title="Remove link"
            onClick={() => finish(null)}
          >
            <FaIcon name="trash" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {isRefusedAddress(typed) && (
        <p
          role="status"
          className="px-1 pt-2 pb-0.5 text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          Only web and email addresses can be links
        </p>
      )}
      {choices.length > 0 && (
        <div id={listId} role="listbox" aria-label="Pages" className="mt-1.5">
          {choices.map((choice, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keys
            // biome-ignore lint/a11y/useFocusableInteractive: the field has the focus
            <div
              key={choice.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className="b-suggestion"
              onMouseMove={() => i !== active && setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void choose(choice)}
            >
              {choice.icon}
              <span className="max-w-[65%] shrink-0 truncate font-medium">
                {choice.label}
              </span>
              <span
                className="truncate text-xs"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {choice.detail}
              </span>
            </div>
          ))}
        </div>
      )}
    </Floating>
  );
}
