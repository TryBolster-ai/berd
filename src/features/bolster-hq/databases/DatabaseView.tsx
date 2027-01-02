import { useEffect, useMemo, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { Badge, Btn } from "../ui";
import { AccessPane } from "./AccessPane";
import { DatabaseDialog } from "./DatabaseDialog";
import { OverviewPane } from "./OverviewPane";
import { ScriptPane } from "./scripts/ScriptPane";
import { ScriptTabs } from "./scripts/ScriptTabs";
import { addScript, useScripts } from "./scripts/useScripts";
import { TablesPane } from "./TablesPane";
import { DB_ENGINE_LABELS, type DbTableInfo } from "./types";
import { databaseApi, useDatabases } from "./useDatabases";

const NO_TABLES: readonly DbTableInfo[] = [];

/** The page of a database: what there is, its tables, who may see it, and a tab for each
    script that this person has for it. */
export function DatabaseView() {
  const databases = useDatabases((s) => s.databases);
  const activeId = useDatabases((s) => s.activeId);
  const activeTable = useDatabases((s) => s.activeTable);
  const activeTab = useDatabases((s) => s.activeTab);
  const tablesById = useDatabases((s) => s.tablesById);
  const loadTables = useDatabases((s) => s.loadTables);
  const connectionError = useDatabases((s) =>
    s.activeId ? s.tablesErrorById[s.activeId] : undefined,
  );

  const activeScriptId = useDatabases((s) => s.activeScriptId);
  const allScripts = useScripts((s) => s.scripts);
  const scripts = useMemo(
    () => allScripts.filter((s) => s.databaseId === activeId),
    [allScripts, activeId],
  );

  const db = databases.find((d) => d.id === activeId) ?? null;
  const [editing, setEditing] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);

  const dbId = db?.id;
  useEffect(() => {
    if (dbId) void loadTables(dbId);
  }, [dbId, loadTables]);

  if (!db) {
    return (
      <div className="h-full grid place-items-center p-8 text-center">
        <div className="space-y-3 max-w-sm">
          <FaIcon
            name="database"
            className="w-8 h-8 mx-auto"
            style={{ color: "var(--b-pitch-500)" }}
          />
          <p
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Select a database from Stuff or add a new connection
          </p>
          <Btn
            severity="bolster"
            icon="plus"
            onClick={() => useDatabases.getState().setAddDialogOpen(true)}
          >
            Add a database
          </Btn>
        </div>
      </div>
    );
  }

  const tables = tablesById[db.id] ?? NO_TABLES;
  const script =
    activeTab === "script"
      ? scripts.find((s) => s.id === activeScriptId)
      : undefined;
  // It was deleted on another computer.
  const tab = activeTab === "script" && !script ? "overview" : activeTab;

  const testConnection = async () => {
    setTestMsg(null);
    const res = await databaseApi.test(db.id);
    setTestMsg(
      res.ok
        ? `Connected (${res.version ?? db.engine}) · ${res.durationMs ?? 0}ms`
        : `Failed: ${res.error ?? "Could not connect"}`,
    );
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      <header
        className="shrink-0 px-5 pt-4 pb-3 flex flex-wrap items-center gap-3"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0 mr-auto">
          <FaIcon
            name="database"
            className="w-4 h-4 shrink-0"
            style={{ color: "var(--b-pitch-600)" }}
          />
          <h1 className="b-h text-lg truncate">{db.name}</h1>
          <Badge tone="info">{DB_ENGINE_LABELS[db.engine]}</Badge>
          {db.visibility === "private" && (
            <Badge tone="plain" icon="lock">
              Private
            </Badge>
          )}
          {db.config.readOnly && <Badge tone="warn">Read-only</Badge>}
          {db.config.sshTunnel?.enabled && (
            <Badge tone="plain" icon="shield">
              SSH tunnel
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {testMsg && (
            <span
              role="status"
              className="max-w-80 truncate text-xs tabular-nums"
              title={testMsg}
              style={{ color: "var(--b-pitch-600)" }}
            >
              {testMsg}
            </span>
          )}
          <Btn severity="tertiary" icon="plug" action={testConnection}>
            Test
          </Btn>
          {db.role === "owner" && (
            <Btn
              severity="secondary"
              icon="settings"
              onClick={() => setEditing(true)}
            >
              Connection
            </Btn>
          )}
        </div>

        <nav
          aria-label={db.name}
          className="w-full flex items-center gap-1 pt-1 overflow-x-auto b-no-scrollbar"
        >
          {(
            [
              ["overview", "Overview"],
              ["tables", `Tables (${tables.length})`],
              ["settings", "Access & sharing"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => useDatabases.setState({ activeTab: id })}
              className="shrink-0 h-7 px-2.5 rounded-(--b-radius-control) text-xs font-medium b-hover-btn"
              style={
                tab === id
                  ? {
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch)",
                    }
                  : { color: "var(--b-pitch-600)" }
              }
            >
              {label}
            </button>
          ))}
          <span
            aria-hidden
            className="shrink-0 w-px h-4 mx-1"
            style={{ background: "var(--b-line-card)" }}
          />
          <ScriptTabs scripts={scripts} activeId={script?.id ?? null} />
          <Btn
            severity="tertiary-borderless"
            size="xs"
            icon="plus"
            title="New script for this database"
            action={() => addScript(db.id)}
          >
            Script
          </Btn>
        </nav>
      </header>

      {connectionError && (
        <div
          role="alert"
          className="shrink-0 mx-4 mt-4 rounded-(--b-radius-card) px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
          style={{
            background:
              "color-mix(in srgb, var(--b-danger-ink) 12%, transparent)",
            color: "var(--b-danger-ink)",
          }}
        >
          <span>HQ could not connect to this database: {connectionError}</span>
          <Btn
            severity="tertiary"
            size="xs"
            action={() => loadTables(db.id, true)}
          >
            Try again
          </Btn>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-hidden">
        {script && <ScriptPane db={db} script={script} tables={tables} />}
        {tab === "overview" && (
          <OverviewPane
            db={db}
            scripts={scripts}
            tables={connectionError ? null : tables}
          />
        )}
        {tab === "tables" && (
          <TablesPane
            db={db}
            tables={tables}
            activeTable={activeTable}
            unread={Boolean(connectionError)}
          />
        )}
        {tab === "settings" && <AccessPane db={db} />}
      </div>

      {editing && (
        <DatabaseDialog existing={db} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}
