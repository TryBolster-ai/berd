import { useState } from "react";
import { ErrorText } from "../../workflows/fields";
import { Muted, plural, Section, useAction } from "../parts";
import type { Change } from "../types";
import { productApi } from "../useProducts";
import { Patch } from "./Patch";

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
