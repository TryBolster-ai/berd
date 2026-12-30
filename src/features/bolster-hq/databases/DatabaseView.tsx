import { sql } from "@codemirror/lang-sql";
import { oneDark } from "@codemirror/theme-one-dark";
import { basicSetup, EditorView } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Choose, Switch } from "../ui";
import { DatabaseDialog } from "./DatabaseDialog";
import {
  DB_ENGINE_LABELS,
  type DbMember,
  type DbQueryResult,
  type HqDatabase,
} from "./types";
import { databaseApi, useDatabases } from "./useDatabases";

/** Native Bolster HQ Database Studio: browse tables, run SQL/Redis/DynamoDB scripts with
    live schema autocomplete, and manage per-person private access. */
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

  const tables = tablesById[db.id] ?? [];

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

        <div className="w-full flex items-center gap-1 pt-1">
          {(
            [
              ["query", "Query & scripts"],
              ["tables", `Tables (${tables.length})`],
              ["settings", "Access & sharing"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => useDatabases.setState({ activeTab: id })}
              className="px-2.5 py-1 rounded-(--b-radius-control) text-xs font-medium transition"
              style={
                activeTab === id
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
          {testMsg && (
            <span
              className="ml-auto text-xs tabular-nums"
              style={{ color: "var(--b-pitch-600)" }}
            >
              {testMsg}
            </span>
          )}
        </div>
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
        {activeTab === "query" && <QueryPane db={db} tables={tables} />}
        {activeTab === "tables" && (
          <TablesPane
            db={db}
            tables={tables}
            activeTable={activeTable}
            unread={Boolean(connectionError)}
          />
        )}
        {activeTab === "settings" && <AccessPane db={db} />}
      </div>

      {editing && (
        <DatabaseDialog existing={db} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function QueryPane({
  db,
  tables,
}: {
  db: HqDatabase;
  tables: { name: string }[];
}) {
  const defaultScript =
    db.engine === "redis"
      ? "INFO keyspace\nDBSIZE"
      : db.engine === "dynamodb"
        ? JSON.stringify(
            { action: "scan", table: tables[0]?.name ?? "my_table", limit: 25 },
            null,
            2,
          )
        : `SELECT * FROM ${tables[0]?.name ?? "users"} LIMIT 50;`;

  const [script, setScript] = useState(defaultScript);
  const [result, setResult] = useState<DbQueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const editorHostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const runRef = useRef<(confirmed?: boolean) => Promise<void>>(async () => {});

  const run = async (confirmed = false) => {
    setError(null);
    setNeedsConfirm(false);
    try {
      const res = await databaseApi.runQuery(db.id, script, confirmed);
      setResult(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/destructive statement/i.test(msg)) setNeedsConfirm(true);
      setError(msg);
    }
  };
  runRef.current = run;

  // biome-ignore lint/correctness/useExhaustiveDependencies: recreate CodeMirror only when switching databases
  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;
    const schema: Record<string, string[]> = {};
    for (const t of tables) schema[t.name] = [];
    const view = new EditorView({
      doc: script,
      extensions: [
        basicSetup,
        oneDark,
        sql({ schema }),
        EditorView.updateListener.of(
          (u: {
            docChanged: boolean;
            state: { doc: { toString(): string } };
          }) => {
            if (u.docChanged) setScript(u.state.doc.toString());
          },
        ),
      ],
      parent: host,
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void runRef.current(false);
      }
    };
    host.addEventListener("keydown", onKeyDown);
    viewRef.current = view;
    return () => {
      host.removeEventListener("keydown", onKeyDown);
      view.destroy();
      viewRef.current = null;
    };
  }, [db.id]);

  return (
    <div className="h-full flex flex-col min-h-0 p-4 gap-3">
      <div className="b-card overflow-hidden flex flex-col shrink-0">
        <div
          className="h-10 px-3 flex items-center justify-between gap-2"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {db.engine === "redis"
              ? "Redis commands (one per line)"
              : db.engine === "dynamodb"
                ? "DynamoDB JSON command or PartiQL"
                : "SQL script (⌘+Enter to run)"}
          </span>
          <Btn
            severity="bolster"
            size="xs"
            icon="play"
            action={() => run(false)}
          >
            Run script
          </Btn>
        </div>
        <div ref={editorHostRef} className="max-h-56 overflow-y-auto text-sm" />
      </div>

      {error && (
        <div
          className="rounded-(--b-radius-card) px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
          style={{
            background:
              "color-mix(in srgb, var(--b-danger-ink) 12%, transparent)",
            color: "var(--b-danger-ink)",
          }}
        >
          <span>{error}</span>
          {needsConfirm && (
            <Btn severity="danger" size="xs" action={() => run(true)}>
              Confirm & run anyway
            </Btn>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 b-card overflow-hidden flex flex-col">
        <ResultTable result={result} />
      </div>
    </div>
  );
}

function TablesPane({
  db,
  tables,
  activeTable,
  unread,
}: {
  db: HqDatabase;
  tables: { name: string; kind: string; rowCount: number | null }[];
  activeTable: string | null;
  /** The tables could not be read, which is not the same as there being none. */
  unread: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(
    activeTable ?? tables[0]?.name ?? null,
  );
  const [result, setResult] = useState<DbQueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTable) setSelected(activeTable);
  }, [activeTable]);

  useEffect(() => {
    if (!selected) return;
    setError(null);
    void databaseApi
      .browseTable(db.id, selected, { limit: 100 })
      .then(setResult)
      .catch((err) =>
        setError(err instanceof Error ? err.message : String(err)),
      );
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
        ) : (
          <ResultTable result={result} title={selected ?? undefined} />
        )}
      </div>
    </div>
  );
}

function ResultTable({
  result,
  title,
}: {
  result: DbQueryResult | null;
  title?: string;
}) {
  if (!result) {
    return (
      <div
        className="flex-1 grid place-items-center text-xs p-6"
        style={{ color: "var(--b-pitch-500)" }}
      >
        Run a script or select a table to see rows here.
      </div>
    );
  }
  return (
    <>
      <div
        className="shrink-0 h-10 px-3 flex items-center justify-between text-xs tabular-nums"
        style={{
          background: "var(--b-cement-100)",
          borderBottom: "1px solid var(--b-line-card)",
          color: "var(--b-pitch-600)",
        }}
      >
        <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
          {title ? `${title} · ` : ""}
          {result.rowCount} rows
          {result.affectedRows ? ` · ${result.affectedRows} affected` : ""}
        </span>
        <span>{result.durationMs}ms</span>
      </div>
      <div className="flex-1 overflow-auto b-scroll">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr
              style={{
                background: "var(--b-cement-100)",
                borderBottom: "1px solid var(--b-line-card)",
              }}
            >
              {result.columns.map((col) => (
                <th
                  key={col}
                  className="text-left font-medium px-3 py-2 whitespace-nowrap"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row, idx) => (
              <tr
                // biome-ignore lint/suspicious/noArrayIndexKey: query result rows have no stable key
                key={idx}
                className="b-hover-btn"
                style={{ borderBottom: "1px solid var(--b-line-card)" }}
              >
                {result.columns.map((col) => {
                  const val = row[col];
                  const text =
                    val === null || val === undefined
                      ? "NULL"
                      : typeof val === "object"
                        ? JSON.stringify(val)
                        : String(val);
                  return (
                    <td
                      key={col}
                      className="px-3 py-2 max-w-xs truncate tabular-nums"
                      style={{
                        color:
                          val === null || val === undefined
                            ? "var(--b-pitch-400)"
                            : "var(--b-pitch)",
                      }}
                      title={text}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function AccessPane({ db }: { db: HqDatabase }) {
  const people = useBolsterHqStore((s) => s.people);
  const [pickedPerson, setPickedPerson] = useState<string | null>(null);
  const [pickedRole, setPickedRole] = useState<"viewer" | "editor">("viewer");
  const isOwner = db.role === "owner";

  const available = people
    .filter(
      (p) =>
        p.id !== db.ownerId && !db.members.some((m) => m.personId === p.id),
    )
    .map((p) => ({ value: p.id, label: p.name }));

  const addMember = async () => {
    if (!pickedPerson) return;
    const next: DbMember[] = [
      ...db.members,
      { personId: pickedPerson, role: pickedRole },
    ];
    await databaseApi.update(db.id, { members: next });
    setPickedPerson(null);
  };

  const removeMember = async (personId: string) => {
    await databaseApi.update(db.id, {
      members: db.members.filter((m) => m.personId !== personId),
    });
  };

  return (
    <div className="p-5 max-w-2xl space-y-5 overflow-y-auto h-full">
      <div className="b-card p-4 space-y-3">
        <Switch
          checked={db.visibility === "private"}
          disabled={!isOwner}
          onChange={(priv) =>
            void databaseApi.update(db.id, {
              visibility: priv ? "private" : "company",
            })
          }
          label="Private database (invite only)"
          description="Only the owner and people listed below can see this database in Stuff or run queries."
        />
      </div>

      {isOwner && (
        <div className="b-card p-4 space-y-3">
          <h2
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            People with access
          </h2>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-44">
              <Choose
                label="Person"
                placeholder="Add someone…"
                value={pickedPerson}
                options={available}
                onChange={setPickedPerson}
              />
            </div>
            <div className="w-36">
              <Choose
                label="Access"
                searchable={false}
                value={pickedRole}
                options={[
                  { value: "viewer", label: "Viewer (read-only)" },
                  { value: "editor", label: "Editor (scripts)" },
                ]}
                onChange={(v) => v && setPickedRole(v)}
              />
            </div>
            <Btn severity="bolster" disabled={!pickedPerson} action={addMember}>
              Add
            </Btn>
          </div>

          <ul className="divide-y divide-(--b-line-card) pt-2">
            {db.members.map((m) => {
              const person = people.find((p) => p.id === m.personId);
              return (
                <li
                  key={m.personId}
                  className="py-2 flex items-center justify-between gap-2 text-sm"
                >
                  <span style={{ color: "var(--b-pitch)" }}>
                    {person?.name ?? m.personId}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge tone={m.role === "editor" ? "info" : "plain"}>
                      {m.role === "editor" ? "Editor" : "Viewer"}
                    </Badge>
                    <Btn
                      severity="tertiary-borderless"
                      size="xs"
                      icon="trash"
                      aria-label={`Remove ${person?.name ?? m.personId}`}
                      action={() => removeMember(m.personId)}
                    />
                  </div>
                </li>
              );
            })}
            {db.members.length === 0 && (
              <li
                className="py-2 text-xs"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Only you have access right now.
              </li>
            )}
          </ul>
        </div>
      )}

      {isOwner && (
        <div className="b-card p-4 flex items-center justify-between">
          <div>
            <p
              className="text-sm font-medium"
              style={{ color: "var(--b-pitch)" }}
            >
              Remove connection
            </p>
            <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
              Removes this connection from Bolster HQ. Your actual database is
              untouched.
            </p>
          </div>
          <Btn
            severity="danger"
            icon="trash"
            action={() => databaseApi.remove(db.id)}
          >
            Remove
          </Btn>
        </div>
      )}
    </div>
  );
}
