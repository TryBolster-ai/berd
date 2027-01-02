import { useEffect, useRef } from "react";
import { FaIcon } from "../../components/FaIcon";
import type { DbScript } from "../types";
import { openDatabase } from "../useDatabases";
import { RunIcon } from "./RunState";
import { deleteScript, isRunning } from "./useScripts";

/** A tab for each script of a database. What runs says so here too, for who is at another
    one. The cross deletes the script, and a message then offers to bring it back. */
export function ScriptTabs({
  scripts,
  activeId,
}: {
  scripts: readonly DbScript[];
  activeId: string | null;
}) {
  return scripts.map((script) => (
    <ScriptTab
      key={script.id}
      script={script}
      active={script.id === activeId}
    />
  ));
}

function ScriptTab({ script, active }: { script: DbScript; active: boolean }) {
  const { id, databaseId, name, lastRun } = script;
  const tab = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (active)
      tab.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <span
      ref={tab}
      className="group shrink-0 h-7 inline-flex items-center rounded-(--b-radius-control) text-xs font-medium b-hover-btn"
      style={
        active
          ? { background: "var(--b-cement-200)", color: "var(--b-pitch)" }
          : { color: "var(--b-pitch-600)" }
      }
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={() => openDatabase(databaseId, { scriptId: id })}
        className="h-full pl-2.5 pr-1 inline-flex items-center gap-1.5"
      >
        {lastRun ? (
          <RunIcon state={lastRun.status} className="w-3 h-3" />
        ) : (
          <FaIcon name="code" className="w-3 h-3" />
        )}
        <span className="max-w-40 truncate">{name}</span>
      </button>
      <button
        type="button"
        aria-label={`Delete ${name}`}
        title={
          isRunning(script)
            ? "It is running. Delete it when it is done."
            : "Delete this script"
        }
        disabled={isRunning(script)}
        onClick={() => void deleteScript(id)}
        className="w-5 h-5 mr-1 grid place-items-center rounded-(--b-radius-control) b-hover-btn disabled:opacity-40"
      >
        <FaIcon name="x" className="w-2.5 h-2.5" />
      </button>
    </span>
  );
}
