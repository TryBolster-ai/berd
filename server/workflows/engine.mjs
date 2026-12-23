import crypto from "node:crypto";
import { matchesCron } from "../services/cron.mjs";
import { checkDefinition } from "./definition.mjs";
import { WorkflowError } from "./errors.mjs";
import { conditionsMet, render } from "./expressions.mjs";
import { cleanValues } from "./lists.mjs";

/** How many workflows may set each other off in a row before HQ stops them. */
const MAX_DEPTH = 4;
const STEP_TIMEOUT_MS = 30_000;
const SLOW_STEP_TIMEOUT_MS = 180_000;
const CLAIM_DAYS = 30;

const toWorkflow = (row) => ({
  id: row.id,
  name: row.name,
  channelId: row.channel_id,
  enabled: Boolean(row.enabled),
  definition: JSON.parse(row.definition_json),
  ownerId: row.owner_id,
  updatedAt: row.updated_at,
});

const toRun = (row) => ({
  id: row.id,
  workflowId: row.workflow_id,
  status: row.status,
  trigger: JSON.parse(row.trigger_json),
  steps: JSON.parse(row.steps_json),
  error: row.error,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
});

function withTimeout(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new WorkflowError("This step took too long")),
      ms,
    );
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * Runs workflows: an event starts every enabled workflow whose trigger matches,
 * and its steps run in order, each able to use the results before it.
 *
 * Every step's result is saved as it finishes. Failed steps are never retried on
 * their own, since a step may have worked before its answer was lost and a repeat
 * would open a second issue. A person can run the rest again from the history.
 */
export function createEngine({ db, access, broadcast, getServices }) {
  const active = new Set();

  const changed = (workflow) =>
    broadcast(
      "workflow_changed",
      { workflowId: workflow.id, channelId: workflow.channelId },
      (userId) => access.sees(userId, workflow.channelId),
    );

  const getWorkflow = async (userId, id) => {
    const row = await db.queryOne("SELECT * FROM wf_workflows WHERE id = ?", [
      String(id ?? ""),
    ]);
    if (!row || !(await access.canUse(userId, row.channel_id)))
      throw new WorkflowError("That workflow is not available", 404);
    await access.refresh(row.channel_id);
    return toWorkflow(row);
  };

  const saveRun = (run) =>
    db.exec(
      "UPDATE wf_runs SET status = ?, steps_json = ?, error = ?, finished_at = ? WHERE id = ?",
      [
        run.status,
        JSON.stringify(run.steps),
        run.error,
        run.finishedAt,
        run.id,
      ],
    );

  const runStep = async (step, { workflow, context, depth }) => {
    const { registry, connections } = getServices();
    const action = registry.action(step.connectorId, step.action);
    const connection = step.connectionId
      ? await connections.get(step.connectionId)
      : null;
    const input = render(step.input, context);
    for (const field of action.input) {
      if (field.required && (input[field.key] ?? "") === "")
        throw new WorkflowError(`"${field.label}" came out empty`);
    }
    return withTimeout(
      action.run({
        input,
        workflow,
        depth: depth + 1,
        connection,
        request: connection
          ? connections.requester(connection, workflow.ownerId)
          : null,
      }),
      action.slow ? SLOW_STEP_TIMEOUT_MS : STEP_TIMEOUT_MS,
    );
  };

  const execute = async (workflow, run, depth) => {
    run.status = "running";
    run.error = null;
    run.finishedAt = null;
    const outputs = {};
    for (const step of workflow.definition.steps) {
      const before = run.steps[step.id];
      if (before?.status === "done") {
        outputs[step.id] = before.output;
        continue;
      }
      const context = { trigger: run.trigger, steps: outputs };
      if (!conditionsMet(step.when, context)) {
        run.steps[step.id] = { status: "skipped" };
        continue;
      }
      run.steps[step.id] = { status: "running" };
      await saveRun(run);
      try {
        const output =
          (await runStep(step, { workflow, context, depth })) ?? {};
        outputs[step.id] = output;
        run.steps[step.id] = { status: "done", output };
      } catch (err) {
        const message = err instanceof Error ? err.message : "The step failed";
        run.steps[step.id] = { status: "failed", error: message };
        if (step.onError === "stop") {
          run.error = message;
          break;
        }
      }
    }
    run.status = run.error ? "failed" : "done";
    run.finishedAt = new Date().toISOString();
    await saveRun(run);
    changed(workflow);
  };

  /** Runs in the background: whoever started it is not kept waiting. */
  const background = (work) => {
    const promise = work.catch((err) =>
      console.error("[workflows]", err instanceof Error ? err.message : err),
    );
    active.add(promise);
    promise.finally(() => active.delete(promise));
  };

  const start = async (workflow, data, depth = 0) => {
    const run = {
      id: `run-${crypto.randomUUID()}`,
      workflowId: workflow.id,
      status: "running",
      trigger: data,
      steps: {},
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    await db.exec(
      "INSERT INTO wf_runs (id, workflow_id, status, depth, trigger_json, started_at) VALUES (?, ?, ?, ?, ?, ?)",
      [
        run.id,
        workflow.id,
        run.status,
        depth,
        JSON.stringify(data),
        run.startedAt,
      ],
    );
    background(execute(workflow, run, depth));
    return run;
  };

  /** True the first time only, across servers and restarts. */
  const claim = async (id) =>
    (
      await db.queryAll(
        "INSERT INTO wf_claims (id, created_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
        [id, new Date().toISOString()],
      )
    ).length > 0;

  const enabledWorkflows = async () =>
    (await db.queryAll("SELECT * FROM wf_workflows WHERE enabled = 1")).map(
      toWorkflow,
    );

  const dispatch = async (event) => {
    const depth = event.depth ?? 0;
    if (depth > MAX_DEPTH) {
      console.warn(`[workflows] stopped a loop at ${event.type}`);
      return;
    }
    const { registry } = getServices();
    if (
      event.deliveryId &&
      !(await claim(
        `${event.connectionId ?? event.connectorId}:${event.deliveryId}`,
      ))
    )
      return;
    for (const workflow of await enabledWorkflows()) {
      const { trigger } = workflow.definition;
      if (
        trigger.connectorId !== event.connectorId ||
        trigger.type !== event.type ||
        (trigger.connectionId ?? null) !== (event.connectionId ?? null)
      )
        continue;
      const spec = registry.trigger(trigger.connectorId, trigger.type);
      if (spec.matches && !spec.matches(trigger.config, event.data)) continue;
      if (!conditionsMet(trigger.when, { trigger: event.data })) continue;
      // The owner may have lost access to the channel since saving this.
      if (
        event.channelId &&
        !(await access.canUse(workflow.ownerId, event.channelId))
      )
        continue;
      await access.refresh(workflow.channelId);
      await start(workflow, event.data, depth);
    }
  };

  return {
    emit: (event) => background(dispatch(event)),
    /** Webhooks wait for this, so a run is on record before HQ says "received". */
    dispatch,

    async list(userId) {
      const rows = await db.queryAll(
        "SELECT * FROM wf_workflows ORDER BY created_at ASC",
      );
      const out = [];
      for (const row of rows)
        if (await access.canUse(userId, row.channel_id))
          out.push(toWorkflow(row));
      return out;
    },

    get: getWorkflow,

    /**
     * Whoever saves a workflow becomes its owner, and it runs with their access.
     * Otherwise someone could edit a colleague's workflow to act in channels only
     * that colleague can open.
     */
    async save(userId, { id, name, channelId, enabled, definition }) {
      const existing = id ? await getWorkflow(userId, id) : null;
      const target = channelId ?? existing?.channelId;
      await access.requireChannel(userId, target);
      const title = String(name ?? existing?.name ?? "")
        .trim()
        .slice(0, 80);
      if (!title) throw new WorkflowError("Give the workflow a name");
      // Turning one off always works, also when it would not be accepted any more.
      const clean =
        existing && !definition && enabled === false
          ? existing.definition
          : await checkDefinition(
              definition ?? existing?.definition,
              getServices(),
            );
      const now = new Date().toISOString();
      const workflow = {
        id: existing?.id ?? `wf-${crypto.randomUUID()}`,
        name: title,
        channelId: target,
        enabled: enabled ?? existing?.enabled ?? true,
        definition: clean,
        ownerId: userId,
        updatedAt: now,
      };
      await db.exec(
        `INSERT INTO wf_workflows (id, name, channel_id, enabled, definition_json, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, channel_id = excluded.channel_id, enabled = excluded.enabled,
           definition_json = excluded.definition_json, owner_id = excluded.owner_id, updated_at = excluded.updated_at`,
        [
          workflow.id,
          workflow.name,
          workflow.channelId,
          workflow.enabled ? 1 : 0,
          JSON.stringify(clean),
          userId,
          now,
          now,
        ],
      );
      changed(workflow);
      return workflow;
    },

    async remove(userId, id) {
      const workflow = await getWorkflow(userId, id);
      await db.exec("DELETE FROM wf_runs WHERE workflow_id = ?", [workflow.id]);
      await db.exec("DELETE FROM wf_workflows WHERE id = ?", [workflow.id]);
      changed(workflow);
    },

    async runs(userId, workflowId) {
      const workflow = await getWorkflow(userId, workflowId);
      const rows = await db.queryAll(
        "SELECT * FROM wf_runs WHERE workflow_id = ? ORDER BY started_at DESC LIMIT 25",
        [workflow.id],
      );
      return rows.map(toRun);
    },

    /** Finished steps keep their results; only what failed or never ran goes. */
    async resume(userId, runId) {
      const row = await db.queryOne("SELECT * FROM wf_runs WHERE id = ?", [
        String(runId ?? ""),
      ]);
      if (!row) throw new WorkflowError("That run no longer exists", 404);
      const workflow = await getWorkflow(userId, row.workflow_id);
      if (!["failed", "interrupted"].includes(row.status))
        throw new WorkflowError("Only a run that stopped can be run again");
      const run = toRun(row);
      run.status = "running";
      await saveRun(run);
      background(execute(workflow, run, Number(row.depth)));
      return run;
    },

    async submitForm(userId, workflowId, values) {
      const workflow = await getWorkflow(userId, workflowId);
      const { trigger } = workflow.definition;
      if (trigger.type !== "form.submitted" || trigger.connectorId !== "hq")
        throw new WorkflowError("That workflow has no form");
      if (!workflow.enabled)
        throw new WorkflowError("That form is switched off");
      const { fields } = trigger.config;
      const clean = cleanValues(fields, values);
      for (const field of fields) {
        const value = clean[field.key]?.trim() ?? "";
        if (field.required && !value)
          throw new WorkflowError(`"${field.label}" is required`);
        if (value && field.type === "select" && !field.options.includes(value))
          throw new WorkflowError(`"${field.label}" has an unknown choice`);
      }
      const user = await db.queryOne("SELECT name FROM users WHERE id = ?", [
        userId,
      ]);
      return start(workflow, {
        ...clean,
        submittedBy: user?.name ?? userId,
        date: new Date().toISOString().slice(0, 10),
      });
    },

    /** Schedules run in UTC, which is what the server's clock uses. */
    async tick(now = new Date()) {
      const minute = now.toISOString().slice(0, 16);
      for (const workflow of await enabledWorkflows()) {
        const { trigger } = workflow.definition;
        if (trigger.type !== "schedule" || trigger.connectorId !== "hq")
          continue;
        const utc = new Date(now.getTime() + now.getTimezoneOffset() * 60_000);
        if (!matchesCron(trigger.config.cron, utc)) continue;
        if (!(await claim(`schedule:${workflow.id}:${minute}`))) continue;
        await access.refresh(workflow.channelId);
        await start(workflow, { date: minute.slice(0, 10) });
      }
      const cutoff = new Date(now.getTime() - CLAIM_DAYS * 86_400_000);
      await db.exec("DELETE FROM wf_claims WHERE created_at < ?", [
        cutoff.toISOString(),
      ]);
    },

    /** A restart cannot tell whether the current step finished, so a person decides. */
    async markInterrupted() {
      await db.exec(
        "UPDATE wf_runs SET status = 'interrupted', error = ? WHERE status = 'running'",
        ["HQ restarted during this run"],
      );
    },

    /** Resolves when nothing is running, including runs started by other runs. */
    async idle() {
      while (active.size > 0) await Promise.all([...active]);
    },
  };
}
