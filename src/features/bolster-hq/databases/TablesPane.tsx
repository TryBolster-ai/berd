import { useEffect, useState } from "react";
import { errorMessage } from "../workflows/fields";
import { ResultTable } from "./ResultTable";
import type { DbResult, DbTableInfo, HqDatabase } from "./types";
import { databaseApi } from "./useDatabases";

/** The tables of a database, and the first rows of one of them. */
export function TablesPane({
  db,
  tables,
  activeTable,
  unread,
}: {
  db: HqDatabase;
  tables: readonly DbTableInfo[];
  activeTable: string | null;
  /** The tables could not be read, which is not the same as there being none. */
  unread: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(
    activeTable ?? tables[0]?.name ?? null,
  );
  const [result, setResult] = useState<DbResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTable) setSelected(activeTable);
  }, [activeTable]);

  useEffect(() => {
    if (!selected) return;
    setError(null);
    setResult(null);
    // Whoever looks at another table meanwhile does not get this one under its name.
    let here = true;
    void databaseApi
      .browseTable(db.id, selected, { limit: 100 })
      .then((it) => here && setResult(it))
      .catch((err) => here && setError(errorMessage(err)));
    return () => {
      here = false;
    };
  }, [db.id, selected]);

  return (
    <div className="h-full flex min-h-0 p-4 gap-3">
      <div className="w-56 shrink-0 b-card overflow-y-auto b-scroll p-2 space-y-0.5">
        {tables.map((t) => (
          <button
            key={t.name}
            type="button"
            onClick={() => setSelected(t.name)}
            className="w-full px-2.5 py-1.5 rounded-(--b-radius-control) text-xs text-left flex items-center justify-between gap-2 b-hover-btn"
            style={
              selected === t.name
                ? {
                    background: "var(--b-nav-active-bg)",
                    color: "var(--b-nav-active-fg)",
                  }
                : { color: "var(--b-pitch)" }
            }
          >
            <span className="truncate font-medium">{t.name}</span>
            {t.rowCount !== null && (
              <span className="text-[11px] opacity-60 tabular-nums">
                {t.rowCount}
              </span>
            )}
          </button>
        ))}
        {tables.length === 0 && !unread && (
          <p className="p-3 text-xs" style={{ color: "var(--b-pitch-500)" }}>
            No tables found.
          </p>
        )}
      </div>
      <div className="flex-1 min-w-0 b-card overflow-hidden flex flex-col">
        {error ? (
          <p className="p-4 text-xs" style={{ color: "var(--b-danger-ink)" }}>
            {error}
          </p>
        ) : result && selected ? (
          <ResultTable result={result} title={selected} />
        ) : (
          <p
            className="flex-1 grid place-items-center p-6 text-xs"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {selected
              ? "Reading the table…"
              : "Select a table to see its rows."}
          </p>
        )}
      </div>
    </div>
  );
}
