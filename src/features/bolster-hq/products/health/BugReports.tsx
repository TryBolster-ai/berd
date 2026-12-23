import { useEffect, useState } from "react";
import { ErrorText } from "../../workflows/fields";
import { day, Muted, useAction } from "../parts";
import type { Bug } from "../types";
import { productApi } from "../useProducts";

/** The other reports that were joined into a bug, read when someone asks for them. HQ
    joins them by how alike they sound, so anyone can take one out again. */
export function BugReports({ bug }: { bug: Bug }) {
  const [reports, setReports] = useState<Bug[] | null>(null);
  const loading = useAction();
  const separating = useAction();
  // Again when their number changes, because one was added or taken out.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run is new each time
  useEffect(() => {
    let left = false;
    void loading.run(async () => {
      const read = await productApi.bugReports(bug.id);
      if (!left) setReports(read.reports.filter((r) => r.id !== bug.id));
    });
    return () => {
      left = true;
    };
  }, [bug.id, bug.reports]);

  return (
    <div className="space-y-2">
      <ErrorText>{loading.error || separating.error}</ErrorText>
      {!reports && loading.busy && <Muted>Loading…</Muted>}
      <ul className="divide-y divide-(--b-line-card)">
        {reports?.map((report) => (
          <li key={report.id} className="py-2.5 space-y-1">
            <p
              className="text-sm font-medium break-words"
              style={{ color: "var(--b-pitch)" }}
            >
              {report.title}
            </p>
            {report.body && (
              <p
                className="text-xs whitespace-pre-wrap break-words max-h-40 overflow-y-auto b-scroll"
                style={{ color: "var(--b-body)" }}
              >
                {report.body}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Muted className="flex-1 min-w-32">
                {[
                  report.reportedBy,
                  ...report.companies,
                  day(report.reportedAt),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Muted>
              {bug.productId && (
                <button
                  type="button"
                  disabled={separating.busy}
                  onClick={() =>
                    separating.run(() =>
                      productApi.separateBug(bug.productId ?? "", report.id),
                    )
                  }
                  className="b-btn b-btn-ghost"
                >
                  Not the same bug
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
