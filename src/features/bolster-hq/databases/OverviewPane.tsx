import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { agoOf, exactly } from "../files/panels/when";
import { Btn } from "../ui";
import { RunIcon, RunLine } from "./scripts/RunState";
import { addScript, deleteScript, isRunning } from "./scripts/useScripts";
import { countOf } from "./scripts/words";
import {
  DB_ENGINE_LABELS,
  type DbRun,
  type DbScript,
  type DbTableInfo,
  type HqDatabase,
} from "./types";
import { callDatabases, openDatabase, useDatabases } from "./useDatabases";

const QUIET = { color: "var(--b-pitch-500)" };
const STRONG = { color: "var(--b-pitch)" };

/** What a database opens with: someone's scripts for it, their latest runs, and where it
    is. It used to open with a script that nobody had asked for. */
export function OverviewPane({
  db,
  scripts,
  tables,
}: {
  db: HqDatabase;
  scripts: readonly DbScript[];
  /** Null while HQ could not read them. */
  tables: readonly DbTableInfo[] | null;
}) {
  return (
    <div className="h-full overflow-y-auto b-scroll p-4">
      <div className="max-w-4xl space-y-4">
        <section className="b-card overflow-hidden" aria-label="Scripts">
          <div className="h-12 pl-4 pr-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium" style={STRONG}>
              Scripts
            </h2>
            <Btn severity="bolster" icon="plus" action={() => addScript(db.id)}>
              Script
            </Btn>
          </div>
          {scripts.length === 0 ? (
            <p className="px-4 pb-4 text-xs" style={QUIET}>
              A script stays here until you delete it, and several can run at
              once. Only you see yours.
            </p>
          ) : (
            <ul>
              {scripts.map((script) => (
                <ScriptLine key={script.id} script={script} />
              ))}
            </ul>
          )}
        </section>
        <LatestRuns db={db} scripts={scripts} />
        <Connection db={db} tables={tables} />
      </div>
    </div>
  );
}

const LINE = { borderTop: "1px solid var(--b-line-card)" };

function ScriptLine({ script }: { script: DbScript }) {
  const { id, databaseId, name, lastRun } = script;
  return (
    <li className="h-12 pr-3 flex items-center gap-2 b-hover-btn" style={LINE}>
      <button
        type="button"
        onClick={() => openDatabase(databaseId, { scriptId: id })}
        className="flex-1 min-w-0 h-full pl-4 flex items-center gap-3 text-left"
      >
        <FaIcon name="code" className="w-4 h-4 shrink-0" style={QUIET} />
        <span
          className="flex-1 min-w-0 truncate text-sm font-medium"
          style={STRONG}
        >
          {name}
        </span>
        <span
          className="min-w-0 flex items-center gap-1.5 text-xs"
          style={{ color: "var(--b-pitch-600)" }}
        >
          {lastRun ? (
            <>
              <RunIcon state={lastRun.status} />
              <span className="truncate">
                <RunLine run={lastRun} />
              </span>
            </>
          ) : (
            "Not run yet"
          )}
        </span>
      </button>
      <Btn
        severity="tertiary-borderless"
        size="xs"
        square
        icon="trash"
        disabled={isRunning(script)}
        aria-label={`Delete ${name}`}
        title="Delete this script"
        onClick={() => void deleteScript(id)}
      />
    </li>
  );
}

/** The last ten, also of scripts that are deleted, for who wonders whether they already ran
    something. */
function LatestRuns({
  db,
  scripts,
}: {
  db: HqDatabase;
  scripts: readonly DbScript[];
}) {
  const [runs, setRuns] = useState<readonly DbRun[]>([]);
  /* Another one whenever a script begins or ends. */
  const change = scripts
    .map((s) => `${s.lastRun?.id}:${s.lastRun?.status}`)
    .join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `change` says when to read them again
  useEffect(() => {
    let here = true;
    callDatabases<{ runs: DbRun[] }>(
      "GET",
      `/${encodeURIComponent(db.id)}/runs`,
    ).then(
      (got) => here && setRuns(got.runs),
      // The scripts above already say how each of them went last.
      () => {},
    );
    return () => {
      here = false;
    };
  }, [db.id, change]);

  if (runs.length === 0) return null;
  const known = new Map(scripts.map((s) => [s.id, s]));
  return (
    <section className="b-card overflow-hidden" aria-label="Latest runs">
      <h2
        className="h-12 px-4 flex items-center text-sm font-medium"
        style={STRONG}
      >
        Latest runs
      </h2>
      <ul>
        {runs.map((run) => {
          const script = known.get(run.scriptId);
          // What the page hears about one that runs is newer than this list.
          const now = script?.lastRun?.id === run.id ? script.lastRun : run;
          return (
            <li
              key={run.id}
              className="h-10 px-4 flex items-center gap-3 text-xs"
              style={{ ...LINE, color: "var(--b-pitch-600)" }}
            >
              <RunIcon state={now.status} />
              <span className="w-40 truncate font-medium" style={STRONG}>
                {script?.name ?? run.scriptName}
              </span>
              <span className="flex-1 min-w-0 truncate" title={now.error ?? ""}>
                <RunLine run={now} />
                {now.error && ` · ${now.error}`}
              </span>
              <time
                dateTime={run.startedAt}
                title={exactly(run.startedAt)}
                className="shrink-0 tabular-nums"
              >
                {agoOf(run.startedAt)}
              </time>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Connection({
  db,
  tables,
}: {
  db: HqDatabase;
  tables: readonly DbTableInfo[] | null;
}) {
  const { config } = db;
  const facts: [string, string | undefined][] = [
    ["Kind", DB_ENGINE_LABELS[db.engine]],
    [
      "Host",
      config.host && `${config.host}${config.port ? `:${config.port}` : ""}`,
    ],
    ["File", config.filePath],
    ["Region", config.region],
    ["Database", config.database],
    ["User", config.username],
    [
      "SSH tunnel",
      config.sshTunnel?.enabled ? config.sshTunnel.host : undefined,
    ],
    [
      "Your access",
      config.readOnly || db.role === "viewer"
        ? "Only reading"
        : "Reading and changing",
    ],
  ];
  return (
    <section className="b-card overflow-hidden" aria-label="Connection">
      <div className="h-12 pl-4 pr-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium" style={STRONG}>
          Connection
        </h2>
        {tables && (
          <Btn
            severity="tertiary"
            icon="table"
            onClick={() => useDatabases.setState({ activeTab: "tables" })}
          >
            {countOf(tables.length, "table")}
          </Btn>
        )}
      </div>
      <dl
        className="px-4 py-3 grid grid-cols-[8rem_1fr] gap-y-2 text-xs"
        style={LINE}
      >
        {facts.map(
          ([name, value]) =>
            value && (
              <div key={name} className="contents">
                <dt style={QUIET}>{name}</dt>
                <dd className="truncate" title={value} style={STRONG}>
                  {value}
                </dd>
              </div>
            ),
        )}
      </dl>
    </section>
  );
}
