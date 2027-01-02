import { useEffect, useMemo, useState } from "react";
import { ResizeHandle } from "../../components/ResizeHandle";
import { Btn, Input } from "../../ui";
import { errorMessage } from "../../workflows/fields";
import type { DbScript, DbTableInfo, HqDatabase } from "../types";
import { RunResults } from "./RunResults";
import { RunIcon, RunLine } from "./RunState";
import { ScriptEditor } from "./ScriptEditor";
import {
  closeResults,
  deleteScript,
  isRunning,
  loadScript,
  renameScript,
  runScript,
  saveScript,
  setResultsHeight,
  useScripts,
  writeScript,
} from "./useScripts";

/** One script of a database: its text, how far it is while it runs, and then what it
    found. There are no results before someone runs it. An empty part used to take half of
    the page and look like an answer. */
export function ScriptPane({
  db,
  script,
  tables,
}: {
  db: HqDatabase;
  script: DbScript;
  tables: readonly DbTableInfo[];
}) {
  const { id, lastRun } = script;
  const text = useScripts((s) => s.text[id]);
  const detail = useScripts((s) => s.details[id]);
  const unsaved = useScripts((s) => s.unsaved[id]);
  const showsResults = useScripts((s) => s.showsResults[id]);
  const resultsHeight = useScripts((s) => s.resultsHeight);
  const [problem, setProblem] = useState<string | null>(null);

  const load = () =>
    loadScript(id).then(
      () => setProblem(null),
      (err) => setProblem(errorMessage(err)),
    );
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each script that is opened
  useEffect(() => {
    void load();
    return () => void saveScript(id);
  }, [id]);

  const progress = useMemo(
    () =>
      detail && {
        key: detail.key,
        text: detail.text,
        statements: detail.statements,
      },
    [detail],
  );
  const runs = isRunning(script);
  const run = () => void runScript(id, db.engine);
  const part = lastRun?.total ? lastRun.done / lastRun.total : 0;

  return (
    <div className="h-full min-h-0 flex flex-col p-4">
      <div className="b-card flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="shrink-0 h-12 px-3 flex items-center gap-3">
          <ScriptName key={`${id}:${script.name}`} script={script} />
          <div
            role="status"
            className="min-w-0 flex items-center gap-1.5 text-xs truncate"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {lastRun ? (
              <>
                <RunIcon state={lastRun.status} />
                <RunLine run={withCount(lastRun, detail?.statements)} />
              </>
            ) : (
              "Not run yet"
            )}
          </div>
          <div className="ml-auto shrink-0 flex items-center gap-2">
            {unsaved === "failed" && (
              <Btn
                severity="tertiary-borderless"
                size="xs"
                icon="warning"
                title="HQ could not save this script. Click to try again."
                action={() => saveScript(id)}
              >
                Not saved
              </Btn>
            )}
            <Btn
              severity="tertiary-borderless"
              square
              icon="trash"
              disabled={runs}
              aria-label="Delete this script"
              title="Delete this script"
              onClick={() => void deleteScript(id)}
            />
            <Btn
              severity="bolster"
              icon="play"
              title="Run the script (⌘ Enter)"
              loading={runs}
              disabled={text === undefined}
              onClick={run}
            >
              {runs ? "Running" : "Run script"}
            </Btn>
          </div>
        </div>
        {/* It is always there, so that the script does not jump when a run begins. */}
        <div
          className="shrink-0 h-0.5"
          style={{ background: "var(--b-line-card)" }}
        >
          {runs && (
            <div
              className="h-full transition-[width] duration-200 motion-reduce:transition-none"
              style={{
                width: `${Math.max(2, (countDone(detail?.statements) ?? part) * 100)}%`,
                background: "var(--b-focus)",
              }}
            />
          )}
        </div>
        <div className="flex-1 min-h-0">
          {text === undefined ? (
            <div
              className="h-full grid place-content-center justify-items-center gap-3 text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {problem ?? "Opening the script…"}
              {problem && (
                <Btn size="xs" severity="tertiary" action={load}>
                  Try again
                </Btn>
              )}
            </div>
          ) : (
            <ScriptEditor
              key={id}
              engine={db.engine}
              tables={tables}
              text={text}
              progress={progress ?? null}
              onChange={(next) => writeScript(id, next)}
              onRun={run}
            />
          )}
        </div>
      </div>

      {showsResults && lastRun && detail && (
        <>
          <div className="shrink-0 h-3 grid items-center">
            <ResizeHandle
              direction="up"
              getSize={() => resultsHeight}
              onResize={setResultsHeight}
              onReset={() => setResultsHeight()}
              label="Height of the results"
              title="Drag to make the results larger or smaller (double-click to reset)"
            />
          </div>
          <div
            className="b-card shrink-0 overflow-hidden"
            // The toolbar and a few lines of the script always stay.
            style={{ height: resultsHeight, maxHeight: "calc(100% - 9rem)" }}
          >
            <RunResults
              run={withCount(lastRun, detail.statements)}
              detail={detail}
              onClose={() => closeResults(id)}
            />
          </div>
        </>
      )}
    </div>
  );
}

type Statements = Parameters<typeof RunResults>[0]["detail"]["statements"];

const countDone = (statements: Statements | undefined) =>
  statements?.length
    ? statements.filter((s) => s.status === "done").length / statements.length
    : undefined;

/** While it runs the statements know better than the run how many are done. */
const withCount = (run: NonNullable<DbScript["lastRun"]>, of?: Statements) =>
  run.status === "running" && of
    ? { ...run, done: of.filter((s) => s.status === "done").length }
    : run;

/** The name of a script, which is changed where it stands. */
function ScriptName({ script: { id, name } }: { script: DbScript }) {
  const [typed, setTyped] = useState(name);
  const keep = () => {
    if (typed.trim()) void renameScript(id, typed.trim());
    else setTyped(name);
  };
  return (
    <div className="w-48 shrink">
      <Input
        aria-label="Name of the script"
        value={typed}
        maxLength={80}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "Escape") setTyped(name);
        }}
        className="h-8 font-medium"
      />
    </div>
  );
}
