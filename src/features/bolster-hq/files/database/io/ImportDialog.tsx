import { useRef, useState } from "react";
import { HqDialog } from "../../../components/HqDialog";
import { tellDone } from "../../drive/tell";
import { isComputed } from "../model";
import { databaseActions } from "../store/actions";
import { today } from "../store/clock";
import { finder } from "../store/find";
import { Choice } from "../ui/Choice";
import { TYPES } from "../ui/icons";
import { useViewHere } from "../ViewContext";
import {
  type ImportPlan,
  LEAVE_OUT,
  NEW_TYPES,
  newTarget,
  readPlan,
  startPlan,
} from "./importPlan";

/** Adds the rows of a CSV file. HQ guesses what each column is, and shows its guess
    before it adds anything. */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { database, databaseId, world } = useViewHere();
  const { columns } = database.props;
  const file = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async (picked: File | undefined) => {
    if (!picked) return;
    const text = decode(await picked.arrayBuffer());
    const next = startPlan(text, columns);
    setProblem(next.body.length ? null : "There are no rows in that file");
    setPlan(next.body.length ? next : null);
  };

  const run = async () => {
    if (!plan) return;
    setBusy(true);
    const { changes, rows, refused } = readPlan(
      plan,
      columns,
      finder(world, today()),
    );
    const { saved } = databaseActions.save(databaseId, { changes, made: rows });
    // Why it could not is on screen then, and the plan is still here.
    if (!(await saved)) return setBusy(false);
    tellDone(
      refused
        ? `${rows.length} rows added. ${refused} cells did not fit their columns.`
        : `${rows.length} rows added`,
    );
    onClose();
  };

  const targets = [
    { id: LEAVE_OUT, name: "Leave out" },
    ...columns
      .filter((c) => !isComputed(c) && c.type !== "files")
      .map((c) => ({ id: c.id, name: c.name, icon: TYPES[c.type].icon })),
    ...NEW_TYPES.map((type) => ({
      id: newTarget(type),
      name: `New: ${TYPES[type].name}`,
      icon: TYPES[type].icon,
    })),
  ];

  return (
    <HqDialog
      title="Import CSV"
      onClose={onClose}
      footer={
        plan && (
          <button
            type="button"
            className="b-btn b-btn-bolster"
            disabled={busy}
            onClick={run}
          >
            {busy ? "Adding" : `Add ${plan.body.length} rows`}
          </button>
        )
      }
    >
      <input
        ref={file}
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        className="sr-only"
        aria-label="CSV file"
        onChange={(e) => void open(e.target.files?.[0])}
      />
      {plan ? (
        <ul className="space-y-1 text-sm">
          {plan.columns.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two columns can have one name, and they never move
            <li key={i} className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="b-db-quiet block truncate text-xs">
                  {c.example || "Empty"}
                </span>
              </span>
              <div className="w-48 shrink-0">
                <Choice
                  label={`${c.name} goes into`}
                  items={targets}
                  value={c.target}
                  onChange={(target) =>
                    setPlan({
                      ...plan,
                      columns: plan.columns.map((other, j) =>
                        j === i
                          ? { ...other, target }
                          : // Two columns cannot go into one.
                            other.target === target &&
                              !target.startsWith("new:")
                            ? { ...other, target: LEAVE_OUT }
                            : other,
                      ),
                    })
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-3 text-sm">
          <p>
            Pick a CSV file, such as one from Excel or Google Sheets. Its first
            line has to name the columns.
          </p>
          {problem && (
            <p role="alert" style={{ color: "var(--b-danger-ink)" }}>
              {problem}
            </p>
          )}
          <button
            type="button"
            className="b-btn b-btn-secondary"
            onClick={() => file.current?.click()}
          >
            Choose a file
          </button>
        </div>
      )}
    </HqDialog>
  );
}

/** Older programs on Windows still save in an old alphabet. */
function decode(bytes: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
