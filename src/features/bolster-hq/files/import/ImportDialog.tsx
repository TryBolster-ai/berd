import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { type Brought, chooseFiles, fromFiles } from "../drive/dropped";
import type { FileAccess } from "../types";
import { Bar } from "../ui/Bar";
import { useFiles } from "../useFiles";
import type { Item, Plan } from "./plan";
import { nameOfExport, readExport } from "./read";
import { type Outcome, type Progress, runImport } from "./run";

type Step =
  | { is: "choose"; problem?: string }
  | { is: "reading" }
  | { is: "ready"; name: string; plan: Plan }
  | { is: "running"; progress: Progress | null }
  | { is: "done"; outcome: Outcome };

/** Brings a whole export into HQ: Notion's, Google Drive's, or any zip or folder. */
export function ImportDialog({
  parentId,
  onClose,
}: {
  parentId: string | null;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>({ is: "choose" });
  // In a folder it is for the same people as the folder.
  const [access, setAccess] = useState<FileAccess>("private");
  /** Stops the import that is running. */
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const read = async (brought: Brought[]) => {
    if (brought.length === 0) return;
    setStep({ is: "reading" });
    try {
      const plan = await readExport(brought);
      setStep(
        plan.items.length
          ? { is: "ready", name: nameOfExport(brought, plan), plan }
          : { is: "choose", problem: "There is nothing in it." },
      );
    } catch (err) {
      setStep({ is: "choose", problem: (err as Error).message });
    }
  };
  const run = async (name: string, plan: Plan) => {
    setStep({ is: "running", progress: null });
    const stop = new AbortController();
    running.current = stop;
    try {
      const outcome = await runImport(plan, {
        name,
        parentId,
        access: parentId ? null : access,
        signal: stop.signal,
        onProgress: (progress) => setStep({ is: "running", progress }),
      });
      setStep({ is: "done", outcome });
    } catch (err) {
      setStep({ is: "choose", problem: (err as Error).message });
    }
  };

  return (
    <HqDialog title="Import" onClose={onClose}>
      {step.is === "choose" && <Choose problem={step.problem} onRead={read} />}
      {step.is === "reading" && <p role="status">Reading what is in it</p>}
      {step.is === "ready" && (
        <Ready
          plan={step.plan}
          access={parentId ? null : access}
          onAccess={setAccess}
          onRun={() => void run(step.name, step.plan)}
        />
      )}
      {step.is === "running" && (
        <Running
          progress={step.progress}
          onStop={() => running.current?.abort()}
        />
      )}
      {step.is === "done" && <Done outcome={step.outcome} onClose={onClose} />}
    </HqDialog>
  );
}

const HOW = [
  {
    from: "Notion",
    how: "In Settings, choose Export all workspace content, with Markdown & CSV as the format.",
  },
  {
    from: "Google Drive",
    how: "Select everything and choose Download. Docs, Sheets and Slides come as Word, Excel and PowerPoint files, which HQ edits.",
  },
  { from: "Obsidian", how: "Choose the folder of your vault." },
];

function Choose({
  problem,
  onRead,
}: {
  problem?: string;
  onRead: (brought: Brought[]) => void;
}) {
  const choose = async (folder: boolean) =>
    onRead(
      fromFiles(
        await chooseFiles(folder ? { folder } : { accept: ".zip,.md,.csv" }),
      ),
    );
  return (
    <div className="space-y-4 text-sm">
      {problem && (
        <p role="alert" style={{ color: "var(--b-danger-ink)" }}>
          {problem}
        </p>
      )}
      <dl className="space-y-3">
        {HOW.map(({ from, how }) => (
          <div key={from}>
            <dt className="font-medium" style={{ color: "var(--b-pitch)" }}>
              {from}
            </dt>
            <dd style={{ color: "var(--b-pitch-600)" }}>{how}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-start-here
          className="b-btn b-btn-bolster"
          onClick={() => void choose(false)}
        >
          Choose a zip
        </button>
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => void choose(true)}
        >
          Choose a folder
        </button>
      </div>
    </div>
  );
}

const NAMES: [Item["kind"], string, string][] = [
  ["page", "page", "pages"],
  ["database", "database", "databases"],
  ["file", "file", "files"],
  ["folder", "folder", "folders"],
];
const WHO: { id: FileAccess; label: string; help: string }[] = [
  { id: "private", label: "Only you", help: "You can share it later." },
  { id: "public", label: "Everyone", help: "Everyone can see and edit it." },
];

function Ready({
  plan,
  access,
  onAccess,
  onRun,
}: {
  plan: Plan;
  /** Null when the folder it goes in decides. */
  access: FileAccess | null;
  onAccess: (access: FileAccess) => void;
  onRun: () => void;
}) {
  const parts = NAMES.map(([kind, one, many]) => {
    const n = plan.items.filter((i) => i.kind === kind).length;
    return n ? `${n.toLocaleString()} ${n === 1 ? one : many}` : "";
  }).filter(Boolean);
  return (
    <div className="space-y-4 text-sm">
      <p>
        {plan.from === "notion" ? "This is a Notion export with " : "Found "}
        {new Intl.ListFormat("en").format(parts)}.
      </p>
      {access && (
        <fieldset className="space-y-1">
          <legend
            className="font-medium pb-1"
            style={{ color: "var(--b-pitch)" }}
          >
            Who can open it
          </legend>
          {WHO.map(({ id, label, help }) => (
            <label key={id} className="flex items-baseline gap-2 py-1">
              <input
                type="radio"
                name="access"
                checked={access === id}
                onChange={() => onAccess(id)}
              />
              <span>
                {label}{" "}
                <span style={{ color: "var(--b-pitch-500)" }}>{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <button
        type="button"
        data-start-here
        className="b-btn b-btn-bolster"
        onClick={onRun}
      >
        Import
      </button>
    </div>
  );
}

function Running({
  progress,
  onStop,
}: {
  progress: Progress | null;
  onStop: () => void;
}) {
  const { done, all, title } = progress ?? { done: 0, all: 1, title: "" };
  return (
    <div className="space-y-3 text-sm">
      <Bar name="Import" part={done / Math.max(1, all)} />
      <p className="flex gap-3" style={{ color: "var(--b-pitch-600)" }}>
        <span className="flex-1 truncate">{title}</span>
        <span className="tabular-nums">
          {done.toLocaleString()} of {all.toLocaleString()}
        </span>
      </p>
      <p>Keep this window open until it is done.</p>
      <button type="button" className="b-btn b-btn-secondary" onClick={onStop}>
        Stop
      </button>
    </div>
  );
}

function Done({
  outcome: { into, made, failed, stopped },
  onClose,
}: {
  outcome: Outcome;
  onClose: () => void;
}) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  const isThere = useFiles((s) => into.id in s.files);
  return (
    <div className="space-y-3 text-sm">
      <p role="status" className="flex items-center gap-2">
        <FaIcon name={failed.length || stopped ? "warning" : "check"} />
        {stopped ? "Stopped. " : ""}
        {made.toLocaleString()} imported into {into.title}.
      </p>
      {failed.length > 0 && (
        <details>
          <summary className="cursor-pointer">
            {failed.length.toLocaleString()} could not be imported
          </summary>
          <ul className="max-h-48 overflow-y-auto b-scroll pt-2 space-y-1">
            {failed.map(({ title, why }) => (
              <li key={title}>
                {title}{" "}
                <span style={{ color: "var(--b-pitch-500)" }}>{why}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <button
        type="button"
        data-start-here
        className="b-btn b-btn-bolster"
        disabled={!isThere}
        onClick={() => {
          onClose();
          openFile(into.id);
        }}
      >
        Open it
      </button>
    </div>
  );
}
