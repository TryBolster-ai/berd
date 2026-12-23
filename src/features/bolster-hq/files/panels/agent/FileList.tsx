import { useEffect, useRef } from "react";
import { FileIcon } from "../../FileIcon";
import { KIND_LOOKS } from "../../kinds";
import { type HqFile, titleOf } from "../../types";

/** The files to choose from while typing after an @. The text box keeps the focus and
    the keys, and points at the chosen line for screen readers. */
export function FileList({
  id,
  files,
  active,
  onHover,
  onPick,
}: {
  id: string;
  files: HqFile[];
  active: number;
  onHover: (index: number) => void;
  onPick: (file: HqFile) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  return (
    <div
      className="absolute left-0 right-0 bottom-full mb-1.5 z-30 b-card p-1.5 max-h-72 overflow-y-auto b-scroll"
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      <div className="b-eyebrow px-2 py-1">Read along</div>
      <div ref={list} id={id} role="listbox" aria-label="Files">
        {files.map((file, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the text box has the keys
          // biome-ignore lint/a11y/useFocusableInteractive: the text box has the focus
          <div
            key={file.id}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            className="b-suggestion"
            onMouseMove={() => i !== active && onHover(i)}
            // Before the click, or the text box would lose the focus.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(file)}
          >
            <FileIcon file={file} />
            <span className="truncate flex-1">{titleOf(file)}</span>
            <span className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              {KIND_LOOKS[file.kind].name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
