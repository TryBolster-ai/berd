import { useState } from "react";
import { Muted } from "../parts";

/** Lines of one file that show before it is folded. */
const FIRST = 40;

const LINES = {
  "+": { background: "var(--b-blueprint-50)", color: "var(--b-blueprint-600)" },
  "-": { background: "var(--b-red-100)", color: "var(--b-danger-ink)" },
} as const;

/** The changed lines of one file as plain text, wherever they come from: GitHub for a
    change that was sent, or the folder it is coded in. Each keeps its plus or minus sign,
    so that colour is not the only thing that tells them apart. */
export function Patch({
  patch,
  empty = "The lines of this file cannot be shown",
}: {
  patch: string | undefined;
  /** Said when there are no lines, such as for a picture or a very large file. */
  empty?: string;
}) {
  const [all, setAll] = useState(false);
  if (!patch) return <Muted>{empty}</Muted>;
  const lines = patch.split("\n");
  const shown = all ? lines : lines.slice(0, FIRST);
  return (
    <>
      <pre
        className="overflow-x-auto b-scroll rounded-(--b-radius-control) py-1.5 text-xs leading-5"
        style={{
          background: "var(--b-page)",
          border: "1px solid var(--b-line-card)",
          fontFamily: "var(--b-font-mono)",
        }}
      >
        <code className="block w-max min-w-full">
          {shown.map((line, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: lines repeat and never move
              key={i}
              className="block px-3"
              style={LINES[line[0] as keyof typeof LINES]}
            >
              {line || " "}
            </span>
          ))}
        </code>
      </pre>
      {lines.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="b-btn b-btn-ghost"
        >
          Show all {lines.length} lines
        </button>
      )}
    </>
  );
}
