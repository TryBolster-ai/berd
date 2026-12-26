import { useState } from "react";
import { ErrorText } from "../../workflows/fields";
import { plural, Section, useAction } from "../parts";
import type { Change } from "../types";
import { productApi } from "../useProducts";
import { Patch } from "./Patch";

/** The files a change touches. The lines themselves come from GitHub, so they are only
    fetched when someone asks. */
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
      title="Changed files"
      help={`${plural(files.length, "file")} · +${added} −${removed}`}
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
      <ul className="divide-y divide-(--b-line-card)">
        {files.map((file) => (
          <li key={file.path} className="py-2.5 first:pt-0 last:pb-0 space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span
                className="min-w-0 font-medium break-all"
                style={{ color: "var(--b-pitch)" }}
              >
                {file.path}
              </span>
              <span className="inline-flex items-center gap-2 shrink-0 tabular-nums font-medium">
                <span className="sr-only">{file.added} added, </span>
                <span className="sr-only">{file.removed} removed</span>
                <span aria-hidden style={{ color: "var(--b-blueprint)" }}>
                  +{file.added}
                </span>
                <span aria-hidden style={{ color: "var(--b-danger-ink)" }}>
                  −{file.removed}
                </span>
              </span>
            </div>
            {patches && (
              <Patch
                patch={patches.get(file.path)}
                empty="GitHub does not show the lines of this file"
              />
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
