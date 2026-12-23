import type { Editor } from "@tiptap/core";
import { useRef, useState } from "react";
import { isComposing } from "@/features/bolster-hq/chat/composing";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { chooseFiles } from "@/features/bolster-hq/files/drive/dropped";
import { FileIcon } from "@/features/bolster-hq/files/FileIcon";
import type { FileKind } from "@/features/bolster-hq/files/types";
import { putBlock } from "../../inline/common/blocks";
import { embedFor } from "../../inline/common/embeds";
import { Floating, rectOfText } from "../../inline/common/Floating";
import { findFiles, whereIs } from "../../inline/common/files";
import { heldRange, holdText } from "../../inline/common/held";
import { toAddress } from "../../inline/links/addresses";
import type { OpenPage } from "../../types";
import { type AddKind, mediaState } from "../state";

interface Way {
  label: string;
  /** What can be chosen from the computer. Missing when it can only be a link. */
  accept?: string;
  /** What the field takes, said in it. */
  field?: string;
  /** Kinds of file to find in HQ with the same field. */
  kinds?: FileKind[];
  hint?: string;
}

const WAYS: Record<AddKind, Way> = {
  image: { label: "Image", accept: "image/*", field: "Or paste a link to one" },
  video: {
    label: "Video",
    accept: "video/*",
    field: "Or paste a link, such as YouTube, Vimeo or Loom",
  },
  audio: { label: "Audio", accept: "audio/*" },
  file: {
    label: "File",
    accept: "",
    field: "Or find a file in HQ",
    kinds: [
      "document",
      "sheet",
      "slides",
      "pdf",
      "image",
      "video",
      "audio",
      "text",
      "other",
    ],
  },
  bookmark: { label: "Bookmark", field: "Paste a link" },
  embed: {
    label: "Embed",
    field: "Paste a link",
    hint: "Shows YouTube, Vimeo, Loom, Figma, Google Maps, Docs and Drive, Miro, CodePen, GitHub Gist, Spotify, Airtable, Typeform and Calendly in the page. Other links become a bookmark.",
  },
};

export function openAdd(editor: Editor, kind: AddKind) {
  const { from, to } = editor.state.selection;
  holdText(editor, { from, to });
  mediaState.set(editor, { adding: kind });
}

/** Asks for the file or the link of a new block, right where it will be. */
export function AddPanel({ editor, page }: { editor: Editor; page: OpenPage }) {
  const kind = mediaState.use(editor, (s) => s.adding);
  return kind ? (
    <Panel key={kind} editor={editor} page={page} kind={kind} />
  ) : null;
}

function Panel({
  editor,
  page,
  kind,
}: {
  editor: Editor;
  page: OpenPage;
  kind: AddKind;
}) {
  const way = WAYS[kind];
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [problem, setProblem] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const files = way.kinds
    ? findFiles(text, {
        most: 6,
        kinds: way.kinds,
        from: page.id,
      }).filter((f) => f.id !== page.id)
    : [];

  const close = () => {
    mediaState.set(editor, { adding: null });
    holdText(editor, null);
  };
  /** Closes it and gives the place where the block goes. */
  const finish = () => {
    const at = heldRange(editor)?.from ?? editor.state.selection.from;
    close();
    editor.view.focus();
    return at;
  };
  const choose = async () => {
    const chosen = await chooseFiles({ multiple: true, accept: way.accept });
    if (chosen.length > 0) editor.commands.putFiles(chosen, finish());
  };
  const putFile = (id: string) =>
    putBlock(
      editor,
      { type: "fileBlock", attrs: { id, view: "card" } },
      finish(),
    );
  const putLink = () => {
    const url = toAddress(text);
    if (!url || url.startsWith("mailto:")) return setProblem(true);
    const at = finish();
    if (kind === "image") editor.commands.putWebPicture(url, at);
    else if (kind !== "bookmark" && embedFor(url))
      editor.commands.putEmbed(url, { from: at, to: at });
    else editor.commands.putBookmark(url, { from: at, to: at });
  };

  return (
    <Floating
      editor={editor}
      anchor={() => {
        const range = heldRange(editor);
        return range && rectOfText(editor, range.from);
      }}
      onClose={close}
      label={`Add ${way.label.toLowerCase()}`}
      className="b-add-panel"
      room={way.kinds ? 320 : 130}
    >
      {way.accept !== undefined && (
        <button
          type="button"
          // biome-ignore lint/a11y/noAutofocus: opened to choose one
          autoFocus
          className="b-btn b-btn-bolster w-full justify-center"
          onClick={() => void choose()}
          // Who starts typing or pastes means the field below, without going there.
          onKeyDown={(e) => {
            const isPaste = (e.metaKey || e.ctrlKey) && e.key === "v";
            const isLetter = e.key.length === 1 && e.key !== " ";
            if (isPaste || (isLetter && !e.metaKey && !e.ctrlKey))
              field.current?.focus();
          }}
        >
          <FaIcon name="upload" className="h-3.5 w-3.5" />
          Choose from this computer
        </button>
      )}
      {way.field && (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (way.kinds) {
              if (files[active]) putFile(files[active].id);
            } else putLink();
          }}
        >
          <input
            ref={field}
            // biome-ignore lint/a11y/noAutofocus: opened to type in it
            autoFocus={way.accept === undefined}
            className="b-input min-w-0 flex-1 px-2.5 py-1.5"
            aria-label={way.field}
            aria-invalid={problem}
            placeholder={way.field}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setProblem(false);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && isComposing(e)) e.preventDefault();
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (!step || files.length === 0) return;
              e.preventDefault();
              setActive((active + step + files.length) % files.length);
            }}
          />
          {!way.kinds && (
            <button
              type="submit"
              className="b-btn b-btn-secondary"
              disabled={!text.trim()}
            >
              Add
            </button>
          )}
        </form>
      )}
      {problem && (
        <p
          role="alert"
          className="px-1 text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          That is not an address of a website
        </p>
      )}
      {way.hint && (
        <p className="px-1 text-xs" style={{ color: "var(--b-pitch-600)" }}>
          {way.hint}
        </p>
      )}
      {files.length > 0 && (
        <div role="listbox" aria-label="Files in HQ">
          {files.map((file, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keys
            // biome-ignore lint/a11y/useFocusableInteractive: the field has the focus
            <div
              key={file.id}
              role="option"
              aria-selected={i === active}
              className="b-suggestion"
              onMouseMove={() => i !== active && setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => putFile(file.id)}
            >
              <FileIcon file={file} className="h-4 w-4" />
              <span className="max-w-[65%] shrink-0 truncate font-medium">
                {file.title || "Untitled"}
              </span>
              <span
                className="truncate text-xs"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {whereIs(file)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Floating>
  );
}
