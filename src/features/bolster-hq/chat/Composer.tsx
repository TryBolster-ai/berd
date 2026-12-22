import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { EmojiPicker } from "./EmojiPicker";
import {
  type EditorEvents,
  messageExtensions,
  type SuggestionList,
} from "./editor";
import {
  addFiles,
  removeFile,
  removeUpload,
  retryUpload,
  type Upload,
  useUploads,
  writeDraftBody,
} from "./drafts";
import { FormatBar, ToolButton } from "./FormatBar";
import { type MessageFile, sizeLabel, splitFiles } from "./files";
import { LinkDialog } from "./LinkDialog";
import { readMarkdown, writeMarkdown } from "./markdown";
import { mentionTargets } from "./mentions";
import { SuggestionMenu } from "./SuggestionMenu";

const FORMAT_BAR_KEY = "bolster-hq:format-bar";
/** Room the list above the box needs. With less, it opens below. */
const MENU_HEIGHT = 300;
const NO_UPLOADS: Upload[] = [];

export interface ComposerHandle {
  focus: () => void;
}

interface ComposerProps {
  /** The conversation it writes to, which limits who may open its files. */
  threadKey: string;
  /** Where its text and files are kept: Markdown, with the files at the end. */
  draftKey: string;
  /** Called while someone types. */
  onType?: (text: string) => void;
  onSubmit: (text: string) => void;
  placeholder: string;
  /** Up arrow in an empty box. False leaves the key alone. */
  onArrowUp?: () => boolean;
  /** Shows Cancel and Save in place of Send, for changing a sent message. */
  onCancel?: () => void;
  /** The message as it was sent, when changing one. */
  sentText?: string;
  /** More buttons, left and right. */
  tools?: ReactNode;
  voice?: ReactNode;
  listening?: boolean;
  autoFocus?: boolean;
  ref?: Ref<ComposerHandle>;
}

const tokenSet = () =>
  new Set(mentionTargets().map((t) => t.token.toLowerCase()));

/* The message box for channels, direct messages, threads and edits.

   People see formatting as they write it. It used to be a one-line field that put
   Markdown signs around the whole draft, so nobody could format one word, start a
   new line, or see the result before sending.

   Not here: scheduled sending, slash commands, and recorded clips. */
export function Composer({
  threadKey,
  draftKey,
  onType,
  onSubmit,
  placeholder,
  onArrowUp,
  onCancel,
  sentText,
  tools,
  voice,
  listening,
  autoFocus,
  ref,
}: ComposerProps) {
  const value = useBolsterHqStore((s) => s.chatDrafts[draftKey] ?? "");
  const uploads = useUploads((s) => s[draftKey]) ?? NO_UPLOADS;
  const { body, files } = splitFiles(value);
  const add = (added: File[]) => addFiles(draftKey, threadKey, added);
  const [menu, setMenu] = useState<SuggestionList | null>(null);
  const [active, setActive] = useState(0);
  const [below, setBelow] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [formatBar, setFormatBar] = useState(
    () => localStorage.getItem(FORMAT_BAR_KEY) !== "off",
  );
  const root = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const menuId = useId();
  /** The text the box holds now, to tell its own changes from others'. */
  const shown = useRef(body);

  const canSend = Boolean(body.trim() || files.length) && uploads.length === 0;
  const submit = () => {
    if (canSend) onSubmit(value);
  };

  const openBelow = () =>
    setBelow((root.current?.getBoundingClientRect().top ?? 0) < MENU_HEIGHT);

  const events = useRef<EditorEvents>(null as unknown as EditorEvents);
  events.current = {
    onSuggest: (list) => {
      openBelow();
      setMenu(list);
      setActive(0);
    },
    onSuggestKey: (event) => {
      if (!menu) return false;
      const count = menu.items.length;
      if (event.key === "ArrowDown") setActive((active + 1) % count);
      else if (event.key === "ArrowUp") setActive((active + count - 1) % count);
      else if (event.key === "Enter" || event.key === "Tab")
        menu.pick(menu.items[active]);
      else return false;
      return true;
    },
    onSubmit: submit,
    onLink: () => setLinkOpen(true),
    onArrowUp: () => onArrowUp?.() ?? false,
    onEscape: () => {
      onCancel?.();
      return Boolean(onCancel);
    },
    onFiles: add,
  };
  const label = useRef(placeholder);
  label.current = placeholder;

  const editor = useEditor({
    extensions: messageExtensions(
      () => events.current,
      () => label.current,
    ),
    content: readMarkdown(body, tokenSet()),
    // A phone would open its keyboard over the conversation.
    autofocus:
      autoFocus && window.matchMedia?.("(pointer: fine)").matches
        ? "end"
        : false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        class: "b-message b-message-input b-scroll",
      },
    },
    onUpdate: ({ editor: e }) => {
      const next = writeMarkdown(e.state.doc, e.schema, tokenSet());
      shown.current = next;
      writeDraftBody(draftKey, next);
      onType?.(next);
    },
  });
  const empty = useEditorState({ editor, selector: (s) => s.editor.isEmpty });

  const isEdit = Boolean(onCancel);
  useEffect(() => {
    // A sent message grows when its box opens, often past the end of the list.
    if (isEdit) root.current?.scrollIntoView?.({ block: "nearest" });
  }, [isEdit]);

  // Dictation, sending and other changes from outside.
  useEffect(() => {
    if (body === shown.current) return;
    shown.current = body;
    editor.commands.setContent(readMarkdown(body, tokenSet()), {
      emitUpdate: false,
    });
    if (editor.isFocused) editor.commands.focus("end");
  }, [body, editor]);

  useEffect(() => {
    const el = editor.view.dom;
    el.setAttribute("aria-label", placeholder);
    if (menu) {
      el.setAttribute("aria-controls", menuId);
      el.setAttribute("aria-activedescendant", `${menuId}-${active}`);
    } else {
      el.removeAttribute("aria-controls");
      el.removeAttribute("aria-activedescendant");
    }
    // Redraws the placeholder, which changes while dictating.
    editor.view.dispatch(editor.state.tr);
  }, [editor, placeholder, menu, menuId, active]);

  useImperativeHandle(
    ref,
    () => ({ focus: () => void editor.commands.focus() }),
    [editor],
  );

  const insert = (text: string) => {
    const { from } = editor.state.selection;
    const before = editor.state.doc.textBetween(Math.max(0, from - 1), from);
    editor
      .chain()
      .focus()
      .insertContent(/\S/.test(before) ? ` ${text}` : text)
      .run();
  };
  const toggleFormatBar = () => {
    localStorage.setItem(FORMAT_BAR_KEY, formatBar ? "off" : "on");
    setFormatBar(!formatBar);
  };

  return (
    <div ref={root} className="relative">
      {menu && (
        <SuggestionMenu
          id={menuId}
          list={menu}
          active={active}
          onHover={setActive}
          below={below}
        />
      )}
      {emojiOpen && (
        <div
          className={cn(
            "absolute left-0 z-30",
            below ? "top-full mt-1.5" : "bottom-full mb-1.5",
          )}
        >
          <EmojiPicker
            onClose={(escaped) => {
              setEmojiOpen(false);
              if (escaped) editor.commands.focus();
            }}
            onPick={(char) => {
              setEmojiOpen(false);
              editor.chain().focus().insertContent(`${char} `).run();
            }}
          />
        </div>
      )}
      {linkOpen && (
        <LinkDialog
          editor={editor}
          onClose={() => {
            setLinkOpen(false);
            // After the dialog has handed the focus back.
            setTimeout(() => editor.commands.focus());
          }}
        />
      )}

      <div className={cn("b-composer", listening && "b-composer-listening")}>
        {formatBar && (
          <FormatBar editor={editor} onLink={() => setLinkOpen(true)} />
        )}
        <EditorContent editor={editor} />
        {(files.length > 0 || uploads.length > 0) && (
          <ul className="flex flex-wrap gap-2 px-3 pb-2" aria-label="Files">
            {files.map((file) => (
              <FileChip
                key={file.id}
                file={file}
                onRemove={() => {
                  removeFile(draftKey, file.id, sentText);
                  editor.commands.focus();
                }}
              />
            ))}
            {uploads.map((u) => (
              <FileChip
                key={`upload-${u.key}`}
                file={u.file}
                uploading={!u.error}
                error={u.error}
                onRetry={
                  u.canRetry ? () => retryUpload(draftKey, u) : undefined
                }
                onRemove={() => {
                  removeUpload(draftKey, u.key);
                  editor.commands.focus();
                }}
              />
            ))}
          </ul>
        )}
        <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              // So the same file can be chosen again.
              e.target.value = "";
              editor.commands.focus();
            }}
          />
          <ToolButton
            icon="plus"
            label="Attach files"
            onClick={() => fileInput.current?.click()}
          />
          <ToolButton
            icon="textFormat"
            label={formatBar ? "Hide formatting" : "Show formatting"}
            active={formatBar}
            onClick={toggleFormatBar}
          />
          <ToolButton
            icon="smile"
            label="Emoji"
            aria-expanded={emojiOpen}
            data-opens-emoji
            onClick={() => {
              openBelow();
              setEmojiOpen(!emojiOpen);
            }}
          />
          <ToolButton
            icon="at"
            label="Mention someone"
            onClick={() => insert("@")}
          />
          {tools}
          <span className="flex-1" />
          {voice}
          {onCancel ? (
            <>
              <button
                type="button"
                onClick={onCancel}
                className="b-btn b-btn-ghost"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                className="b-btn b-btn-bolster disabled:opacity-50"
              >
                Save
              </button>
            </>
          ) : (
            <button
              type="button"
              // Keeps the keyboard open on a phone between messages.
              onMouseDown={(e) => e.preventDefault()}
              onClick={submit}
              disabled={!canSend}
              title="Send"
              aria-label="Send"
              className={cn("b-send", canSend && "b-btn-bolster")}
            >
              <FaIcon name="send" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      {!onCancel && (
        <p
          aria-hidden="true"
          className={cn("b-composer-hint", empty && "opacity-0")}
        >
          <strong>Shift + Enter</strong> for a new line
        </p>
      )}
    </div>
  );
}

function FileChip({
  file,
  uploading,
  error,
  onRetry,
  onRemove,
}: {
  file: Pick<MessageFile, "name" | "size">;
  uploading?: boolean;
  error?: string;
  onRetry?: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="b-file-chip">
      <FaIcon
        name={uploading ? "refresh" : "file"}
        spin={uploading}
        className="w-4 h-4 shrink-0"
      />
      <span className="min-w-0">
        <span className="block truncate text-xs font-medium">{file.name}</span>
        <span
          role={error ? "alert" : undefined}
          className="block text-xs"
          style={{
            color: error ? "var(--b-danger-ink)" : "var(--b-pitch-600)",
          }}
        >
          {error || (uploading ? "Uploading" : sizeLabel(file.size))}
        </span>
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="b-btn b-btn-ghost shrink-0 whitespace-nowrap"
        >
          Try again
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
        className="b-tool"
      >
        <FaIcon name="x" className="w-3 h-3" />
      </button>
    </li>
  );
}
