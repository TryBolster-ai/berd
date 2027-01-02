import { memo, useEffect, useRef, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { Btn } from "../../ui";
import { CopyCsv } from "../CopyCsv";
import { ResultTable } from "../ResultTable";
import type { DbRun, DbStatement } from "../types";
import { RunIcon } from "./RunState";
import type { RunDetail } from "./useScripts";
import { howItWent, whatIsLeft } from "./words";

const OUTPUT = "output";

const firstLineOf = (text: string) => text.split("\n", 1)[0].trim();

/** What a run said and found: every statement with how it went, and each table in a tab of
    its own. */
export function RunResults({
  run,
  detail: { key, text, statements },
  onClose,
}: {
  run: DbRun;
  detail: RunDetail;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<{ key: string; tab: string } | null>(
    null,
  );
  const tables = statements.flatMap((s, i) =>
    s.columns && s.rows ? [{ i, s, columns: s.columns, rows: s.rows }] : [],
  );
  // Who asks one thing wants its answer, and not that it was answered.
  const first = statements.length === 1 && tables.length === 1 ? "0" : OUTPUT;
  const chosen = picked?.key === key ? picked.tab : first;
  const table = tables.find((t) => String(t.i) === chosen);
  const open = (tab: string) => setPicked({ key, tab });

  return (
    <section
      aria-label="Results"
      className="h-full min-h-0 flex flex-col overflow-hidden"
    >
      <div
        className="shrink-0 h-10 pl-2 pr-1.5 flex items-center gap-1"
        style={{
          background: "var(--b-cement-100)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div
          role="tablist"
          aria-label="Results"
          className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto b-no-scrollbar"
        >
          <Tab on={!table} onPick={() => open(OUTPUT)}>
            Output
          </Tab>
          {tables.map(({ i, s }) => (
            <Tab
              key={i}
              on={chosen === String(i)}
              onPick={() => open(String(i))}
            >
              <FaIcon name="table" className="w-3 h-3" />
              Line {s.line}
            </Tab>
          ))}
        </div>
        <Btn
          severity="tertiary-borderless"
          size="xs"
          square
          icon="x"
          aria-label="Close the results"
          title="Close the results"
          onClick={onClose}
        />
      </div>
      {table ? (
        <ResultTable
          key={`${key}:${table.i}`}
          title={firstLineOf(text.slice(table.s.from, table.s.to))}
          result={{
            columns: table.columns,
            rows: table.rows,
            rowCount: table.s.rowCount ?? table.rows.length,
          }}
        />
      ) : (
        <Output
          run={run}
          text={text}
          statements={statements}
          onOpen={(i) => open(String(i))}
        />
      )}
    </section>
  );
}

function Tab({
  on,
  onPick,
  children,
}: {
  on: boolean;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onPick}
      className="shrink-0 h-7 px-2.5 inline-flex items-center gap-1.5 rounded-(--b-radius-control) text-xs font-medium tabular-nums b-hover-btn"
      style={
        on
          ? { background: "var(--b-cement-200)", color: "var(--b-pitch)" }
          : { color: "var(--b-pitch-600)" }
      }
    >
      {children}
    </button>
  );
}

/** The columns of the output when it is copied. */
const COLUMNS = [
  "line",
  "statement",
  "status",
  "rows",
  "changed",
  "ms",
  "message",
];

function Output({
  run,
  text,
  statements,
  onOpen,
}: {
  run: DbRun;
  text: string;
  statements: readonly DbStatement[];
  onOpen: (i: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  /** The one that runs or failed, or the last when all are done. */
  const at = statements.findLastIndex((s) => s.status !== "waiting");
  /* It goes along with the run, as long as the line it was at is on the screen. */
  const before = useRef(-1);
  useEffect(() => {
    const box = list.current;
    const line = (i: number) => box?.children[i] as HTMLElement | undefined;
    const was = line(before.current);
    before.current = at;
    const seen =
      !box ||
      !was ||
      (was.offsetTop >= box.scrollTop - was.offsetHeight &&
        was.offsetTop <= box.scrollTop + box.clientHeight);
    if (seen) line(at)?.scrollIntoView?.({ block: "nearest" });
  }, [at]);

  const left = whatIsLeft(run);
  return (
    <>
      <div
        className="shrink-0 min-h-10 pl-3 pr-1.5 py-1 flex items-center gap-3 text-xs"
        style={{ borderBottom: "1px solid var(--b-line-card)" }}
      >
        <div role="status" className="flex-1 min-w-0 space-y-0.5">
          {run.error && (
            <p
              className="whitespace-pre-wrap"
              style={{
                color:
                  run.status === "stopped"
                    ? "var(--b-orange-900)"
                    : "var(--b-danger-ink)",
              }}
            >
              {at >= 0 && run.status === "failed"
                ? `Line ${statements[at].line}: ${run.error}`
                : run.error}
            </p>
          )}
          {left && <p style={{ color: "var(--b-pitch-600)" }}>{left}</p>}
          {!run.error && !left && (
            <p style={{ color: "var(--b-pitch-600)" }}>
              {run.status === "running"
                ? "One statement after the other. It goes on when you leave this page."
                : "Every statement ran."}
            </p>
          )}
        </div>
        <CopyCsv
          columns={COLUMNS}
          rows={statements.map((s) => ({
            line: s.line,
            statement: text.slice(s.from, s.to),
            status: s.status,
            rows: s.rowCount,
            changed: s.affectedRows,
            ms: s.ms,
            message: s.error ?? s.note,
          }))}
        />
      </div>
      <ol
        ref={list}
        className="relative flex-1 min-h-0 overflow-y-auto b-scroll py-1"
      >
        {statements.map((statement, i) => (
          <OutputLine
            // biome-ignore lint/suspicious/noArrayIndexKey: the statements of a run never move
            key={i}
            i={i}
            statement={statement}
            text={firstLineOf(text.slice(statement.from, statement.to))}
            onOpen={onOpen}
          />
        ))}
      </ol>
    </>
  );
}

/* Only the lines that changed are drawn again. There can be thousands. */
const OutputLine = memo(
  function OutputLine({
    i,
    statement,
    text,
    onOpen,
  }: {
    i: number;
    statement: DbStatement;
    text: string;
    onOpen: (i: number) => void;
  }) {
    const { status, line, error, note, rows } = statement;
    const face = (
      <>
        <RunIcon state={status} className="w-3 h-3" />
        <span
          className="w-10 shrink-0 text-right tabular-nums"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {line}
        </span>
        <span
          className="flex-1 min-w-0 truncate"
          style={{
            fontFamily: "var(--b-font-mono)",
            color:
              status === "waiting" ? "var(--b-pitch-500)" : "var(--b-pitch)",
          }}
        >
          {text}
        </span>
        {(error || note) && (
          <span
            className="max-w-[45%] truncate"
            title={error ?? note}
            style={{
              color: error ? "var(--b-danger-ink)" : "var(--b-pitch-500)",
            }}
          >
            {error ?? note}
          </span>
        )}
        <span
          className="shrink-0 text-right tabular-nums"
          style={{ color: "var(--b-pitch-600)" }}
        >
          {howItWent([statement])}
        </span>
      </>
    );
    const shape = "w-full h-7 px-3 flex items-center gap-2.5 text-left text-xs";
    return (
      <li
        className="[content-visibility:auto] [contain-intrinsic-height:28px]"
        style={
          status === "running"
            ? { background: "var(--b-selected-bg)" }
            : undefined
        }
      >
        {rows ? (
          <button
            type="button"
            title="Show the rows"
            onClick={() => onOpen(i)}
            className={`${shape} b-hover-btn`}
          >
            {face}
          </button>
        ) : (
          <div className={shape}>{face}</div>
        )}
      </li>
    );
  },
  (a, b) => a.statement === b.statement && a.text === b.text,
);
