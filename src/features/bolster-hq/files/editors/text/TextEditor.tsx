import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { openFileActions } from "../../screen/useOpenFile";
import { canDo, titleOf } from "../../types";
import { ConflictDialog } from "../ConflictDialog";
import { copyPlaceLink } from "../copyPlaceLink";
import { EditorNotice } from "../EditorNotice";
import type { EditorProps } from "../registry";
import { useFileBytes } from "../useFileBytes";
import { useIsOpenFile } from "../useIsOpenFile";
import { useShortcuts } from "../useShortcuts";
import { CodeField } from "./CodeField";
import { lineAndColumn } from "./editing";
import { readText, type TextFormat, writeText } from "./encoding";
import { FindBar } from "./FindBar";
import type { Mark } from "./marks";
import { TextBar } from "./TextBar";
import { useFind } from "./useFind";
import { useReveal } from "./useReveal";
import { useTextField } from "./useTextField";
import { spotOf, useTextHandle } from "./useTextHandle";

/** Typing in a longer text would be slow. */
const LONGEST_TO_EDIT = 5_000_000;
/** The browser needs seconds to show more than this. */
const LONGEST_TO_SHOW = 20_000_000;

/** Prose and logs have long lines that people read. Code has lines that end where
    they should. */
const wrapsAtFirst = (ext: string) => ["txt", "log", ""].includes(ext);

function noteFor(size: number, readOnly: boolean): string | null {
  if (size > LONGEST_TO_SHOW)
    return "Only the first 20 MB are shown. Download it to see the rest";
  if (size > LONGEST_TO_EDIT && !readOnly) return "Too long to change here";
  return null;
}

/** Text and code. The browser's own text field does the typing, with colours and
    line numbers drawn behind it. */
export default function TextEditor(props: EditorProps) {
  const { file, version } = props;
  const isOpenFile = useIsOpenFile(file.id);
  /** Of what was loaded. Someone who types or pastes past the limit can go on, and
      take it back. */
  const [size, setSize] = useState(version?.size ?? file.size);
  const readOnly = props.readOnly || size > LONGEST_TO_EDIT;
  const dark = useBolsterHqStore((s) => s.theme === "dark");
  const [wrap, setWrap] = useState(wrapsAtFirst(file.ext));
  const format = useRef<TextFormat>({ crlf: false, mark: false });
  const onChange = useRef(() => {});
  const field = useTextField(useCallback(() => onChange.current(), []));
  const { latest, text, show, focus, selection } = field;
  const { problem, retry, changed, flush, conflict, endConflict } =
    useFileBytes({
      ...props,
      readOnly,
      open: async (blob) => {
        const start = blob.slice(0, LONGEST_TO_SHOW);
        const bytes = new Uint8Array(await start.arrayBuffer());
        return { ...readText(bytes), size: blob.size };
      },
      show(content) {
        format.current = content.format;
        setSize(content.size);
        show(content.text);
      },
      read: () => writeText(latest.current, format.current),
    });
  onChange.current = changed;
  const view = useReveal(latest);
  const find = useFind(field, view.goTo);
  const ready = text !== null;

  const { selected } = useTextHandle({
    fileId: file.id,
    ready: ready && isOpenFile,
    text: latest,
    selection,
    light: view.light,
    flush,
  });

  // So that they can type at once. Not on a phone, where the keyboard would cover it.
  useLayoutEffect(() => {
    if (ready && !readOnly && matchMedia("(pointer: fine)").matches) focus();
  }, [ready, readOnly, focus]);

  const place = useMemo(
    () => lineAndColumn(text ?? "", selection[0]),
    [text, selection],
  );

  const box = useRef<HTMLDivElement>(null);
  useShortcuts(box, (key, mod, shift) => {
    if (!mod) return false;
    if (key === "f") find.open();
    else if (key === "g" && find.words) find.step(shift ? -1 : 1);
    // It saves by itself. Without this the browser offers to save HQ's page.
    else if (key === "s") void flush().catch(() => {});
    else return false;
    return true;
  });

  if (!ready) return <EditorNotice problem={problem} onRetry={retry} />;

  const marks: Mark[] = [
    ...(view.lit ? [view.lit] : []),
    ...find.found.map((f, i) => ({
      ...f,
      kind: i === find.index ? ("here" as const) : ("found" as const),
    })),
  ];
  return (
    <div
      ref={box}
      className="h-full flex flex-col min-h-0"
      style={{ background: "var(--b-white)" }}
    >
      <TextBar
        finding={find.words !== null}
        wrap={wrap}
        place={place}
        note={noteFor(size, props.readOnly)}
        onFind={find.words === null ? find.open : find.close}
        onWrap={() => setWrap(!wrap)}
        onLink={() => void copyPlaceLink(file.id, spotOf(place.line))}
        onComment={
          selection[0] !== selection[1] &&
          isOpenFile &&
          !version &&
          canDo(file, "commenter")
            ? () => openFileActions.startComment(selected())
            : null
        }
      />
      {find.words !== null && <FindBar find={find} readOnly={readOnly} />}
      <CodeField
        field={field}
        text={text}
        label={titleOf(file)}
        ext={file.ext}
        dark={dark}
        wrap={wrap}
        readOnly={readOnly}
        marks={marks}
        view={view}
      />
      {conflict && (
        <ConflictDialog file={file} saver={conflict} onClose={endConflict} />
      )}
    </div>
  );
}
