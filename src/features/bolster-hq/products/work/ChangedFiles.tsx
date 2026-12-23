import { useState } from "react";
import { ErrorText } from "../../workflows/fields";
import { Muted, plural, Section, useAction } from "../parts";
import type { Change } from "../types";
import { productApi } from "../useProducts";

/** Lines of one file that show before it is folded. */
const FIRST = 40;

/** The files a change touches. The lines themselves come from GitHub, so they are only
    fetched when someone asks. They are kept here and not in the store, because nobody
    else needs them and they are gone when the page is left. */
export function ChangedFiles({ change }: { change: Change }) {
  const { files } = change;
  const [patches, setPatches] = useState<Map<string, string> | null>(null);
  const { busy, error, run } = useAction();
  const added = files.reduce((sum, f) => sum + f.added, 0);
  const removed = files.reduce((sum, f) => sum + f.removed, 0);
  const load = () =>
    run(async () => {
      const diff = await productApi.diff(change);
      setPatches(new Map(diff.files.map((f) => [f.path, f.patch])));
    });
  return (
    <Section
      title="Files"
      help={`${plural(files.length, "file")}, ${plural(added, "line")} added and ${removed} removed`}
      end={
        !patches && (
          <button
            type="button"
            disabled={busy}
            onClick={load}
            className="b-btn b-btn-secondary"
          >
            {busy ? "Loading…" : "Show the lines"}
          </button>
        )
      }
    >
      <ErrorText>{error}</ErrorText>
      <ul>
        {files.map((file) => (
          <li
            key={file.path}
            className="py-2.5 border-t border-(--b-line-card) space-y-2"
          >
            <div className="flex items-start justify-between gap-3 text-xs">
              <span className="min-w-0 break-all">{file.path}</span>
              <Muted className="shrink-0">
                <span className="sr-only">{file.added} added, </span>
                <span className="sr-only">{file.removed} removed</span>
                <span aria-hidden>
                  +{file.added} −{file.removed}
                </span>
              </Muted>
            </div>
            {patches && <Patch patch={patches.get(file.path)} />}
          </li>
        ))}
      </ul>
    </Section>
  );
}

const LINES = {
  "+": { background: "var(--b-blueprint-50)", color: "var(--b-blueprint-600)" },
  "-": { background: "var(--b-red-100)", color: "var(--b-danger-ink)" },
} as const;

/** The changed lines as plain text. Each keeps its plus or minus sign, so that colour is
    not the only thing that tells them apart. */
function Patch({ patch }: { patch: string | undefined }) {
  const [all, setAll] = useState(false);
  if (!patch) return <Muted>GitHub does not show the lines of this file</Muted>;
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
