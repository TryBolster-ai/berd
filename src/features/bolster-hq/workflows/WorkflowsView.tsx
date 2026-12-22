import { useCallback, useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { describeWorkflow } from "./definition";
import { ErrorText, errorMessage, INPUT_CLASS, Labelled } from "./fields";
import { FieldsEditor } from "./InputFields";
import type { HqList, ListField, Workflow, WorkflowRun } from "./types";
import { useWorkflows, workflowApi } from "./useWorkflows";
import { WorkflowEditor } from "./WorkflowEditor";

/* A channel's workflows: turn them on and off, edit them, and see what each run
   did. It is also where lists and the bug tracker are added. */
export function WorkflowsView({ channelId }: { channelId: string }) {
  const { loaded, workflows, connectors, refresh } = useWorkflows();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Workflow | "new" | null>(null);
  const [adding, setAdding] = useState<"tracker" | "list" | null>(null);
  const openTab = useBolsterHqStore((s) => s.setActiveChannelTab);

  useEffect(() => {
    refresh().catch((err) => setError(errorMessage(err)));
  }, [refresh]);

  const mine = workflows.filter((w) => w.channelId === channelId);
  const run = (work: Promise<unknown>) => {
    setError("");
    work.catch((err) => setError(errorMessage(err)));
  };
  const showList = (list: HqList) => openTab(`list:${list.id}`);

  return (
    <div className="flex-1 overflow-y-auto b-scroll p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="b-h text-2xl mr-auto">Workflows</h2>
        <button
          type="button"
          onClick={() => setAdding("list")}
          className="b-btn b-btn-secondary"
        >
          New list
        </button>
        <button
          type="button"
          onClick={() => setAdding("tracker")}
          className="b-btn b-btn-secondary"
        >
          Add bug tracker
        </button>
        <button
          type="button"
          onClick={() => setEditing("new")}
          disabled={!loaded}
          className="b-btn b-btn-bolster"
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          New workflow
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
      {loaded && mine.length === 0 && (
        <div
          className="b-card p-8 text-center text-sm"
          style={{ color: "var(--b-pitch-500)" }}
        >
          No workflows in this channel yet.
        </div>
      )}
      {mine.map((w) => (
        <WorkflowCard
          key={w.id}
          workflow={w}
          summary={describeWorkflow(w, connectors)}
          onEdit={() => setEditing(w)}
          onToggle={() =>
            run(
              workflowApi.save({
                id: w.id,
                name: w.name,
                channelId: w.channelId,
                enabled: !w.enabled,
                definition: w.definition,
              }),
            )
          }
          onDelete={() => run(workflowApi.remove(w.id))}
        />
      ))}
      {editing && (
        <WorkflowEditor
          workflow={editing === "new" ? null : editing}
          channelId={channelId}
          onClose={() => setEditing(null)}
        />
      )}
      {adding === "tracker" && (
        <TrackerDialog
          channelId={channelId}
          onClose={() => setAdding(null)}
          onAdded={showList}
        />
      )}
      {adding === "list" && (
        <ListDialog
          channelId={channelId}
          onClose={() => setAdding(null)}
          onAdded={showList}
        />
      )}
    </div>
  );
}

const RUN_STATUS: Record<WorkflowRun["status"], string> = {
  running: "Running",
  done: "Done",
  failed: "Failed",
  interrupted: "Stopped by a restart",
};

function WorkflowCard({
  workflow,
  summary,
  onEdit,
  onToggle,
  onDelete,
}: {
  workflow: Workflow;
  summary: string;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="b-card p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 mr-auto">
          <h3 className="b-h text-base">{workflow.name}</h3>
          <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            {summary}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={workflow.enabled}
          onClick={onToggle}
          className={`b-btn ${workflow.enabled ? "b-btn-selected" : "b-btn-secondary"}`}
        >
          {workflow.enabled ? "On" : "Off"}
        </button>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="b-btn b-btn-secondary"
        >
          History
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="b-btn b-btn-secondary"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => (confirming ? onDelete() : setConfirming(true))}
          onBlur={() => setConfirming(false)}
          className="b-btn b-btn-ghost"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {confirming ? "Delete for good?" : "Delete"}
        </button>
      </div>
      {open && <RunHistory workflow={workflow} />}
    </section>
  );
}

function RunHistory({ workflow }: { workflow: Workflow }) {
  const [runs, setRuns] = useState<WorkflowRun[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      workflowApi
        .runs(workflow.id)
        .then(setRuns)
        .catch((err) => setError(errorMessage(err))),
    [workflow.id],
  );
  useEffect(() => {
    void load();
    return onRealtime("workflow_changed", ({ workflowId }) => {
      if (workflowId === workflow.id) void load();
    });
  }, [load, workflow.id]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!runs) return null;
  if (runs.length === 0)
    return (
      <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
        It has not run yet.
      </p>
    );
  return (
    <ul className="space-y-2">
      {runs.map((run) => (
        <li
          key={run.id}
          className="p-3 rounded-(--b-radius) text-xs space-y-1.5"
          style={{ background: "var(--b-page)" }}
        >
          <div className="flex items-center gap-2">
            <span
              className="font-medium"
              style={{
                color:
                  run.status === "done" || run.status === "running"
                    ? "var(--b-pitch)"
                    : "var(--b-danger-ink)",
              }}
            >
              {RUN_STATUS[run.status]}
            </span>
            <span style={{ color: "var(--b-pitch-500)" }}>
              {new Date(run.startedAt).toLocaleString()}
            </span>
            {(run.status === "failed" || run.status === "interrupted") && (
              <button
                type="button"
                title="Finished steps are not repeated"
                onClick={() =>
                  workflowApi
                    .resume(run.id)
                    .then(load)
                    .catch((err) => setError(errorMessage(err)))
                }
                className="b-btn b-btn-secondary ml-auto"
              >
                Run the rest again
              </button>
            )}
          </div>
          {run.error && <p>{run.error}</p>}
          <div style={{ color: "var(--b-pitch-600)" }}>
            {workflow.definition.steps.map((step) => {
              const result = run.steps[step.id];
              if (!result) return null;
              return (
                <div key={step.id}>
                  {step.id}: {result.status}
                  {result.error ? ` (${result.error})` : ""}
                </div>
              );
            })}
          </div>
        </li>
      ))}
    </ul>
  );
}

interface AddDialogProps {
  channelId: string;
  onClose: () => void;
  onAdded: (list: HqList) => void;
}

function AddDialog({
  title,
  onClose,
  onAdd,
  children,
}: {
  title: string;
  onClose: () => void;
  onAdd: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <HqDialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              onAdd().catch((err) => {
                setError(errorMessage(err));
                setBusy(false);
              });
            }}
            className="b-btn b-btn-bolster"
          >
            Add
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {children}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}

function TrackerDialog({ channelId, onClose, onAdded }: AddDialogProps) {
  const connections = useWorkflows((s) => s.connections).filter(
    (c) => c.connectorId === "github",
  );
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const [connectionId, setConnectionId] = useState(connections[0]?.id ?? "");
  const [repo, setRepo] = useState("");
  if (connections.length === 0) {
    return (
      <HqDialog title="Add bug tracker" onClose={onClose}>
        <p className="text-sm mb-4">
          Connect GitHub first, so bugs can become issues.
        </p>
        <button
          type="button"
          onClick={() => openSettings("integrations")}
          className="b-btn b-btn-bolster"
        >
          Open integrations
        </button>
      </HqDialog>
    );
  }
  return (
    <AddDialog
      title="Add bug tracker"
      onClose={onClose}
      onAdd={async () =>
        onAdded(
          await workflowApi.addBugTracker({ channelId, connectionId, repo }),
        )
      }
    >
      <p className="text-sm">
        Adds a bug form, a tracker list and the workflows that keep GitHub
        issues in step with it. You can edit all of it afterwards.
      </p>
      <Labelled label="GitHub connection">
        <select
          value={connectionId}
          onChange={(e) => setConnectionId(e.target.value)}
          className={INPUT_CLASS}
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Labelled>
      <Labelled label="Repository">
        <input
          type="text"
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="owner/name"
          className={INPUT_CLASS}
        />
      </Labelled>
    </AddDialog>
  );
}

function ListDialog({ channelId, onClose, onAdded }: AddDialogProps) {
  const [name, setName] = useState("");
  const [fields, setFields] = useState<ListField[]>([
    { key: "name", label: "Name", type: "text" },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: ["To do", "In progress", "Done"],
    },
  ]);
  return (
    <AddDialog
      title="New list"
      onClose={onClose}
      onAdd={async () =>
        onAdded(await workflowApi.createList({ name, channelId, fields }))
      }
    >
      <Labelled label="Name">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT_CLASS}
        />
      </Labelled>
      <FieldsEditor label="Columns" fields={fields} onChange={setFields} />
    </AddDialog>
  );
}
