import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageNeeds } from "../apps/AppNeeds";
import { ConnectionSelect } from "../apps/ConnectionSelect";
import { bestOf, useConnections } from "../apps/useApps";
import { FaIcon } from "../components/FaIcon";
import { callHqServer } from "../platform/bridge";
import { onRealtime } from "../platform/realtime";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Checkbox, Switch } from "../ui";
import { describeWorkflow } from "./definition";
import { ErrorText, errorMessage, INPUT_CLASS, Labelled } from "./fields";
import { AddDialog, ListDialog } from "./ListDialog";
import type { HqList, Workflow, WorkflowRun } from "./types";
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
      <ScheduledRoutinesSection channelId={channelId} />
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

/** The one dialog stays open while GitHub is connected from it, and then goes on with its
    fields. It used to be another dialog then, which came to lie over the window of GitHub:
    it took the keyboard while the secret was showing, and Escape closed it. */
function TrackerDialog({ channelId, onClose, onAdded }: AddDialogProps) {
  const connections = useConnections("github");
  const [picked, setPicked] = useState("");
  const connectionId = picked || (bestOf(connections)?.id ?? "");
  const [repo, setRepo] = useState("");
  return (
    <AddDialog
      title="Add bug tracker"
      onClose={onClose}
      ready={connections.length > 0}
      onAdd={async () =>
        onAdded(
          await workflowApi.addBugTracker({ channelId, connectionId, repo }),
        )
      }
    >
      <PageNeeds page="bugTracker" />
      {connections.length > 0 && (
        <>
          <p className="text-sm">
            Adds a bug form, a tracker list and the workflows that keep GitHub
            issues in step with it. You can edit all of it afterwards.
          </p>
          <ConnectionSelect
            appId="github"
            label="GitHub connection"
            value={connectionId}
            onChange={setPicked}
          />
          <Labelled label="Repository">
            <input
              type="text"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="owner/name"
              className={INPUT_CLASS}
            />
          </Labelled>
        </>
      )}
    </AddDialog>
  );
}

interface RoutineRunRow {
  id: string;
  routineId: string;
  routineName?: string;
  agent?: string;
  status: string;
  summary?: string;
  createdAt: string;
}

/** Unified cron schedules + quiet-run guardrails inside Workflows so event flows
    and scheduled routines live in one place without duplicating a second tab. */
function ScheduledRoutinesSection({ channelId }: { channelId: string }) {
  const routines = useBolsterHqStore((s) => s.routines);
  const channels = useBolsterHqStore((s) => s.channels);
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const toggleRoutine = useBolsterHqStore((s) => s.toggleRoutine);
  const runRoutineNow = useBolsterHqStore((s) => s.runRoutineNow);
  const updateRoutineGuardrails = useBolsterHqStore(
    (s) => s.updateRoutineGuardrails,
  );
  const [runs, setRuns] = useState<RoutineRunRow[]>([]);
  const [hideQuiet, setHideQuiet] = useState(true);

  const channelName = channels.find((c) => c.id === channelId)?.name ?? "";

  const scopedRoutines = useMemo(() => {
    const exact = routines.filter(
      (r) =>
        r.target === `#${channelName}` ||
        r.target === channelId ||
        r.target.toLowerCase().includes(channelName.toLowerCase()),
    );
    return exact.length > 0 ? exact : routines;
  }, [channelId, channelName, routines]);

  const loadRuns = useCallback(async () => {
    try {
      const res = await callHqServer<{ runs?: RoutineRunRow[] }>(
        "GET",
        "/api/v1/routines/runs",
        undefined,
        controlPlaneUrl,
      );
      if (Array.isArray(res?.runs)) setRuns(res.runs);
    } catch {
      // Offline / demo mode without server runs
    }
  }, [controlPlaneUrl]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const visibleRuns = useMemo(
    () => (hideQuiet ? runs.filter((r) => r.status !== "quiet") : runs),
    [hideQuiet, runs],
  );

  return (
    <section className="space-y-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            className="text-base font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            Scheduled routines & quiet-run guardrails
          </h3>
          <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
            Cron checks run silently when nothing changed and never execute
            destructive mutations without approval.
          </p>
        </div>
        <Checkbox
          checked={hideQuiet}
          onChange={setHideQuiet}
          label="Hide quiet runs"
        />
      </div>

      <div className="b-card overflow-hidden">
        <div
          className="grid grid-cols-[minmax(0,1.4fr)_120px_140px_140px_110px] gap-3 px-4 py-2 text-xs font-medium"
          style={{
            background: "var(--b-cement-100)",
            color: "var(--b-pitch-600)",
            borderBottom: "1px solid var(--b-line-card)",
          }}
        >
          <span>Routine</span>
          <span>Schedule</span>
          <span>Skip quiet runs</span>
          <span>Non-destructive</span>
          <span className="text-right">Action</span>
        </div>
        <div className="divide-y divide-(--b-line-card)">
          {scopedRoutines.map((r) => (
            <div
              key={r.id}
              className="grid grid-cols-[minmax(0,1.4fr)_120px_140px_140px_110px] items-center gap-3 px-4 py-3 text-xs"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={r.enabled}
                    onChange={() => toggleRoutine(r.id)}
                    aria-label={`Enable ${r.name}`}
                  />
                  <span
                    className="font-medium truncate"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {r.name}
                  </span>
                </div>
                <div
                  className="mt-0.5 pl-10 truncate"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {r.agent} → {r.target} · {r.status}
                </div>
              </div>
              <div className="tabular-nums">
                <Badge tone="plain">{r.cron}</Badge>
              </div>
              <div>
                <Switch
                  checked={r.skipQuietRuns ?? true}
                  onChange={(next) =>
                    updateRoutineGuardrails(r.id, { skipQuietRuns: next })
                  }
                  label="Quiet"
                />
              </div>
              <div>
                <Switch
                  checked={r.nonDestructive ?? true}
                  onChange={(next) =>
                    updateRoutineGuardrails(r.id, { nonDestructive: next })
                  }
                  label="Safe"
                />
              </div>
              <div className="flex justify-end">
                <Btn
                  size="sm"
                  severity="secondary"
                  action={async () => {
                    try {
                      const res = await callHqServer<{
                        run?: { status?: string; summary?: string };
                      }>(
                        "POST",
                        `/api/v1/routines/${encodeURIComponent(r.id)}/run`,
                        {},
                        controlPlaneUrl,
                      );
                      if (res?.run?.status === "quiet") {
                        toast.message(
                          `${r.name}: no changes since last check (quiet run skipped)`,
                        );
                      } else {
                        toast.success(`Ran ${r.name}`);
                      }
                      await loadRuns();
                    } catch {
                      runRoutineNow(r.id);
                    }
                  }}
                >
                  Run check
                </Btn>
              </div>
            </div>
          ))}
        </div>
      </div>

      {visibleRuns.length > 0 && (
        <div className="b-card p-3 space-y-2">
          <div
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch-600)" }}
          >
            Recent schedule runs
          </div>
          <div className="space-y-1.5">
            {visibleRuns.slice(0, 6).map((run) => (
              <div
                key={run.id}
                className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-(--b-radius-control)"
                style={{ background: "var(--b-cement-100)" }}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <Badge
                    tone={
                      run.status === "quiet"
                        ? "plain"
                        : run.status === "failed"
                          ? "danger"
                          : "success"
                    }
                  >
                    {run.status === "quiet" ? "Quiet" : run.status}
                  </Badge>
                  <span
                    className="font-medium truncate"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {run.routineName ?? run.routineId}
                  </span>
                  {run.summary && (
                    <span
                      className="truncate"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {run.summary}
                    </span>
                  )}
                </div>
                <span
                  className="shrink-0 tabular-nums"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {new Date(run.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
