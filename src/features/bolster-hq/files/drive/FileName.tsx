import { useEffect, useRef } from "react";
import { FaIcon } from "../../components/FaIcon";
import { type HqFile, titleOf } from "../types";
import { renameFile } from "./actions";
import { useDrive, driveActions } from "./useDrive";
import { markParts } from "./useSearch";

/** The icon says so already for files that HQ itself makes. */
const PLAIN = new Set(["docx", "xlsx", "pptx", ""]);

const NO_WORDS: string[] = [];

/** Text with the words someone searched for marked in it. */
export function Marked({ text, words }: { text: string; words: string[] }) {
  if (words.length === 0) return text;
  return markParts(text, words).map((part) =>
    part.hit ? (
      <mark
        key={part.at}
        style={{
          background: "var(--b-yellow)",
          color: "var(--b-fixed-black)",
          borderRadius: 2,
        }}
      >
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/** A file's name in the list, which turns into a field to change it. */
export function FileName({
  file,
  words = NO_WORDS,
}: {
  file: HqFile;
  words?: string[];
}) {
  const renaming = useDrive((s) => s.renaming?.id === file.id);
  if (renaming) return <RenameField file={file} />;
  return (
    <span className="flex items-center gap-1.5 min-w-0">
      <span className="truncate" style={{ color: "var(--b-pitch)" }}>
        <Marked text={titleOf(file)} words={words} />
        {!PLAIN.has(file.ext) && (
          <span style={{ color: "var(--b-pitch-500)" }}>.{file.ext}</span>
        )}
      </span>
      {file.everyone === null && (
        <FaIcon
          name="lock"
          className="w-3 h-3 shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        />
      )}
      {file.everyone === null && <span className="sr-only">Private</span>}
    </span>
  );
}

function RenameField({ file }: { file: HqFile }) {
  const typed = useDrive((s) => s.renaming?.typed ?? null);
  const name = typed ?? file.title;
  const field = useRef<HTMLInputElement>(null);
  // Taking the field away also takes the focus from it.
  const done = useRef(false);
  useEffect(() => {
    field.current?.focus();
    // Drawn again while someone types, so they go on at the end.
    if (useDrive.getState().renaming?.typed === null) field.current?.select();
  }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    driveActions.rename(null);
    if (save) void renameFile(file, name);
  };
  return (
    <span className="flex items-center gap-1 flex-1 min-w-0">
      <input
        ref={field}
        value={name}
        aria-label={`New name for ${titleOf(file)}`}
        onChange={(e) => driveActions.typeName(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          // None of these are for the list behind it.
          e.stopPropagation();
          if (e.key === "Enter") finish(true);
          if (e.key === "Escape") finish(false);
        }}
        className="b-input flex-1 min-w-0 px-1.5 py-0.5"
      />
      {!PLAIN.has(file.ext) && (
        <span className="shrink-0 pr-1" style={{ color: "var(--b-pitch-500)" }}>
          .{file.ext}
        </span>
      )}
    </span>
  );
}
