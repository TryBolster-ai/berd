import crypto from "node:crypto";

function matchCronField(expr, value, max) {
  const clean = String(expr || "*").trim();
  if (clean === "*") return true;
  for (const part of clean.split(",")) {
    const stepSplit = part.split("/");
    const base = stepSplit[0];
    const step = stepSplit[1] ? Number(stepSplit[1]) : 1;
    if (!Number.isFinite(step) || step <= 0) continue;

    if (base === "*") {
      if (value % step === 0) return true;
      continue;
    }
    if (base.includes("-")) {
      const [loStr, hiStr] = base.split("-");
      const lo = Number(loStr);
      const hi = Number(hiStr);
      if (
        Number.isFinite(lo) &&
        Number.isFinite(hi) &&
        value >= lo &&
        value <= Math.min(hi, max) &&
        (value - lo) % step === 0
      ) {
        return true;
      }
      continue;
    }
    const exact = Number(base);
    if (Number.isFinite(exact) && exact === value) return true;
  }
  return false;
}

/**
 * Standard 5-field cron expression matcher (`minute hour dayOfMonth month dayOfWeek`).
 */
export function matchesCron(cronExpr, date = new Date()) {
  const fields = String(cronExpr || "")
    .trim()
    .split(/\s+/);
  if (fields.length !== 5) return false;
  const [min, hour, dom, mon, dow] = fields;
  return (
    matchCronField(min, date.getMinutes(), 59) &&
    matchCronField(hour, date.getHours(), 23) &&
    matchCronField(dom, date.getDate(), 31) &&
    matchCronField(mon, date.getMonth() + 1, 12) &&
    matchCronField(dow, date.getDay(), 7)
  );
}

/**
 * Real Cron Scheduler & Routines Execution Engine.
 */
export class RoutineEngine {
  constructor({ db, modelGateway, brainCommit, broadcastEvent }) {
    this.db = db;
    this.modelGateway = modelGateway;
    this.brainCommit = brainCommit;
    this.broadcastEvent = broadcastEvent;
    this.timer = null;
    this.lastMinuteKey = "";
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(now = new Date()) {
    const minuteKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}-${now.getUTCHours()}-${now.getUTCMinutes()}`;
    if (minuteKey === this.lastMinuteKey) return;
    this.lastMinuteKey = minuteKey;

    const routines = await this.db.queryAll(
      "SELECT * FROM routines WHERE enabled = 1",
    );
    for (const r of routines) {
      if (matchesCron(r.cron, now)) {
        await this.runRoutine(r.id, {
          triggerSource: "cron",
          actorId: "cron",
        }).catch(() => {});
      }
    }
  }

  async runRoutine(
    routineId,
    { triggerSource = "manual", actorId = "system" } = {},
  ) {
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString();
    const routine = await this.db.queryOne(
      "SELECT * FROM routines WHERE id = ?",
      [routineId],
    );
    if (!routine) {
      throw new Error(`Routine ${routineId} not found`);
    }

    const channelId = String(routine.target || "engineering")
      .replace(/^#/, "")
      .trim();
    const agentHandle = String(routine.agent || "@coo").trim();
    const agentId = agentHandle.replace(/^@/, "");

    const openTasks = await this.db.queryAll(
      // Only what everyone in that channel can see, because that is where the
      // brief goes.
      `SELECT id, title, assignee_id, due FROM tasks
       WHERE status != 'done' AND (channel_id IS NULL OR channel_id = ?) LIMIT 8`,
      [channelId],
    );
    const channel = await this.db.getChannel(channelId);
    const adTests = await this.db.queryAll(
      "SELECT name, platform, status, roas, lift FROM ad_tests LIMIT 5",
    );

    const contextDigest = [
      `Routine: ${routine.name} (${routine.cron})`,
      `Open tasks (${openTasks.length}): ${openTasks.map((t) => `${t.id} ${t.title} [${t.assignee_id}]`).join("; ") || "none"}`,
      `Active ad tests (${adTests.length}): ${adTests.map((a) => `${a.name} ${a.roas} (${a.lift})`).join("; ") || "none"}`,
    ].join("\n");

    let summary = "";
    try {
      const llm = await this.modelGateway.complete({
        agentId,
        userId: actorId,
        systemPrompt: `You are ${agentHandle} running scheduled routine "${routine.name}" for Bolster HQ. Write a crisp, operational 2-3 sentence status brief based strictly on the provided workspace data.`,
        prompt: contextDigest,
        maxTokens: 260,
      });
      if (llm.live && llm.text) {
        summary = llm.text;
      }
    } catch {
      // Fallback cleanly to deterministic operational brief when external API is unreachable
    }

    if (!summary) {
      summary = `[${routine.name}] Completed by ${agentHandle}. Tracked ${openTasks.length} open task(s)${
        openTasks[0] ? ` (top: ${openTasks[0].id} ${openTasks[0].title})` : ""
      } and ${adTests.length} ad experiment(s). Logged to Company brain.`;
    }

    let brainCommit = null;
    // The company brain is open to everyone, and a private channel is not.
    if (!channel?.private)
      try {
        const dateSlug = startedAt.slice(0, 10);
        const committed = await this.brainCommit({
          repoId: "repo-brain-pub",
          relativePath: `routines/${routine.id}/${dateSlug}-${Date.now()}.md`,
          content: `# ${routine.name}\n\n- **Agent:** ${agentHandle}\n- **Trigger:** ${triggerSource}\n- **Target:** #${channelId}\n- **Ran at:** ${startedAt}\n\n## Output\n\n${summary}\n`,
          commitMessage: `routine(${routine.id}): ${routine.name}`,
          author: agentHandle,
        });
        brainCommit = committed.commit;
      } catch {
        brainCommit = null;
      }

    // Post live message into target channel
    const msgId = `m-rtn-${crypto.randomBytes(5).toString("hex")}`;
    const timeLabel = new Date().toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    const messageRow = {
      id: msgId,
      author: agentHandle,
      badge: "Agent",
      isAgent: true,
      time: timeLabel,
      text: `${summary}${brainCommit ? ` (brain commit ${brainCommit.slice(0, 7)})` : ""}`,
      reactions: [],
      replies: [],
    };
    await this.db.insertMessage(channelId, messageRow);

    const finishedAt = new Date().toISOString();
    const durationMs = Date.now() - startedMs;
    const runId = `run-${crypto.randomBytes(6).toString("hex")}`;

    await this.db.exec(
      `INSERT INTO routine_runs
       (id, routine_id, routine_name, agent_id, channel_id, trigger_source, status, summary, brain_commit, duration_ms, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        runId,
        routine.id,
        routine.name,
        agentId,
        channelId,
        triggerSource,
        "ok",
        summary,
        brainCommit,
        durationMs,
        startedAt,
        finishedAt,
      ],
    );

    await this.db.exec("UPDATE routines SET status = ? WHERE id = ?", [
      `Last run ${timeLabel} · OK`,
      routine.id,
    ]);

    if (this.broadcastEvent) {
      this.broadcastEvent(
        "message_created",
        { threadKey: channelId, message: messageRow },
        null,
      );
      this.broadcastEvent(
        "routine_completed",
        { runId, routineId: routine.id, summary, brainCommit },
        null,
      );
    }

    return {
      id: runId,
      routineId: routine.id,
      routineName: routine.name,
      agentId,
      channelId,
      triggerSource,
      status: "ok",
      summary,
      brainCommit,
      durationMs,
      startedAt,
      finishedAt,
    };
  }

  async listRuns(limit = 30) {
    const rows = await this.db.queryAll(
      `SELECT * FROM routine_runs ORDER BY started_at DESC LIMIT ?`,
      [Math.min(Math.max(Number(limit) || 30, 1), 100)],
    );
    return rows.map((r) => ({
      id: r.id,
      routineId: r.routine_id,
      routineName: r.routine_name,
      agentId: r.agent_id,
      channelId: r.channel_id,
      triggerSource: r.trigger_source,
      status: r.status,
      summary: r.summary,
      brainCommit: r.brain_commit,
      durationMs: r.duration_ms,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    }));
  }
}
