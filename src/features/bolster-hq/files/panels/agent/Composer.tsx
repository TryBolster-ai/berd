import {
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";
import { isComposing } from "../../../chat/composing";
import { FaIcon } from "../../../components/FaIcon";
import { FileIcon } from "../../FileIcon";
import { useOpenFile } from "../../screen/useOpenFile";
import { canDo, type HqFile, titleOf } from "../../types";
import { useFile } from "../../useFiles";
import { AgentPicker } from "./AgentPicker";
import type { AgentChat } from "./agentChat";
import { askedBefore, MAX_FILES, useDrafts } from "./drafts";
import { FileList } from "./FileList";
import { type Naming, namingAt, useFilesNamed } from "./namingFiles";
import { uncoverFile } from "./uncoverFile";
import { BOX } from "./useAgentHere";
import type { Ask } from "./useAsk";

/** Where people write to the agent. Enter sends, because these are short questions,
    and Shift and Enter starts a new line. */
export function Composer({
  ref,
  file,
  chat,
  ask,
  selected,
  onLeaveOut,
}: {
  ref: RefObject<HTMLTextAreaElement | null>;
  file: HqFile;
  chat: AgentChat;
  ask: Ask;
  selected: string;
  onLeaveOut: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLTextAreaElement);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [active, setActive] = useState(0);
  const caret = useRef<number | null>(null);
  const listId = useId();
  const files = useFilesNamed(naming, [file.id, ...ask.files]);
  const open = files.length > 0;
  const maySuggest = file.kind === "page" && canDo(file, "editor");

  // It opened because they want to write. On a phone the keyboard would cover it all.
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, []);
  // After the new text is there, or the caret would jump to its end.
  useLayoutEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const look = () => {
    const el = box.current;
    if (!el) return;
    const now = namingAt(el.value, el.selectionStart);
    if (now?.query !== naming?.query) setActive(0);
    setNaming(now);
  };
  const pick = (picked: HqFile) => {
    if (!naming) return;
    // The name stays in the sentence, as in "compare this with Budget".
    const name = titleOf(picked);
    const end = naming.from + 1 + naming.query.length;
    caret.current = naming.from + name.length;
    ask.write(ask.text.slice(0, naming.from) + name + ask.text.slice(end));
    ask.addFile(picked.id);
    setNaming(null);
  };
  const beginNaming = () => {
    const el = box.current;
    if (!el) return;
    const at = el.selectionStart;
    const gap = at > 0 && !/\s/.test(ask.text[at - 1]) ? " " : "";
    caret.current = at + gap.length + 1;
    ask.write(`${ask.text.slice(0, at)}${gap}@${ask.text.slice(at)}`);
    setNaming({ from: at + gap.length, query: "" });
    el.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isComposing(e)) return;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      handled();
      const by = e.key === "ArrowDown" ? 1 : files.length - 1;
      setActive((active + by) % files.length);
    } else if (open && (e.key === "Enter" || e.key === "Tab")) {
      handled();
      pick(files[active]);
    } else if (open && e.key === "Escape") {
      handled();
      setNaming(null);
    } else if (e.key === "Escape" && chat.working) {
      handled();
      void ask.stop();
    } else if (e.key === "Enter" && !e.shiftKey) {
      handled();
      void ask.send();
    } else if (e.key === "ArrowUp" && ask.text === "") {
      const [last] = askedBefore(chat.messages);
      if (!last) return;
      handled();
      ask.write(last);
    }
  };

  return (
    <div className="shrink-0 px-3 pb-3 pt-1 space-y-1.5">
      {ask.problem && (
        <p
          role="alert"
          className="px-1 text-xs"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {ask.problem}
        </p>
      )}
      <div className="b-composer relative">
        {open && (
          <FileList
            id={listId}
            files={files}
            active={active}
            onHover={setActive}
            onPick={pick}
          />
        )}
        {(selected || ask.files.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-2 pt-2">
            {selected && (
              <Chip onRemove={onLeaveOut} label="Leave the selected text out">
                <FaIcon name="quote" className="w-2.5 h-2.5 shrink-0" />
                <button
                  type="button"
                  className="truncate max-w-56"
                  title="Show it in the file"
                  onClick={showSelected}
                >
                  {selected}
                </button>
              </Chip>
            )}
            {ask.files.map((id) => (
              <FileChip key={id} id={id} onRemove={() => ask.removeFile(id)} />
            ))}
          </div>
        )}
        <textarea
          ref={box}
          {...{ [BOX]: "" }}
          rows={1}
          value={ask.text}
          maxLength={8_000}
          placeholder={
            selected
              ? "Ask about what you selected"
              : canDo(file, "editor")
                ? "Ask or change anything"
                : "Ask anything about it"
          }
          aria-label="Message to the agent"
          aria-autocomplete="list"
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          onChange={(e) => {
            ask.write(e.target.value);
            look();
          }}
          onClick={look}
          onBlur={() => setNaming(null)}
          onKeyDown={onKeyDown}
          className="b-agent-input b-scroll"
        />
        <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
          <AgentPicker />
          <button
            type="button"
            className="b-tool"
            aria-label="Read another file along"
            title="Read another file along"
            disabled={ask.files.length >= MAX_FILES}
            onMouseDown={(e) => e.preventDefault()}
            onClick={beginNaming}
          >
            <FaIcon name="at" className="w-3.5 h-3.5" />
          </button>
          {maySuggest && (
            <button
              type="button"
              aria-pressed={ask.suggest}
              className={cn("b-agent-toggle", ask.suggest && "is-on")}
              title={
                ask.mustSuggest
                  ? "You are suggesting in this page, and so does the agent"
                  : "Changes come as suggestions, to accept or reject one by one"
              }
              disabled={ask.mustSuggest}
              onClick={() => useDrafts.setState({ suggest: !ask.suggest })}
            >
              <FaIcon name="pencil" className="w-3 h-3" />
              Suggest
            </button>
          )}
          <span className="flex-1" />
          {chat.working ? (
            <button
              type="button"
              className="b-send b-btn-secondary"
              aria-label="Stop"
              title="Stop (Esc)"
              onClick={() => void ask.stop()}
            >
              <FaIcon name="stop" className="w-3 h-3" />
            </button>
          ) : (
            <button
              type="button"
              className={cn("b-send", ask.text.trim() && "b-btn-bolster")}
              aria-label="Send"
              title="Send"
              disabled={!ask.text.trim()}
              onClick={() => void ask.send()}
            >
              <FaIcon name="arrowUp" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function showSelected() {
  const { selection, goTo } = useOpenFile.getState().editor;
  const now = selection?.();
  if (!now) return;
  uncoverFile();
  goTo?.(now.anchor);
}

function Chip({
  children,
  label,
  onRemove,
}: {
  children: React.ReactNode;
  label: string;
  onRemove: () => void;
}) {
  return (
    <span className="b-agent-chip">
      {children}
      <button
        type="button"
        aria-label={label}
        title={label}
        className="p-1 rounded-(--b-radius-control) b-hover-btn"
        onClick={onRemove}
      >
        <FaIcon name="x" className="w-2.5 h-2.5" />
      </button>
    </span>
  );
}

function FileChip({ id, onRemove }: { id: string; onRemove: () => void }) {
  const file = useFile(id);
  if (!file) return null;
  return (
    <Chip onRemove={onRemove} label={`Leave out ${titleOf(file)}`}>
      <FileIcon file={file} className="w-3 h-3" />
      <span className="truncate max-w-44">{titleOf(file)}</span>
    </Chip>
  );
}
