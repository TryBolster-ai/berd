import crypto from "node:crypto";
import {
  canUserAccessAgent,
  getAuthorizedBrainRepoIdsForUser,
} from "../auth/auth.mjs";
import { brainIdsForAnswer } from "../brains/forAnswer.mjs";

const SENSITIVE_TOOLS = new Set([
  "brain_remember",
  "create_task",
  "vault_proxy",
  "deploy_action",
]);

/**
 * Re-entrant `oi-kit` State Machine & Operations Runtime (aligned with `oi-kit-agent 0.1.0-alpha.16`).
 *
 * Implements the exact composable Operations pipeline from Open Intelligence Kit:
 *   1. ApprovalGateOperation     — intercepts sensitive tool calls, persists pending approval, and yields
 *   2. SubagentOperation         — spawns concurrent RBAC-enforced child oi-kit sessions (depth-limited)
 *   3. ToolOperation             — executes typed Bolster HQ tools (brain_search, brain_remember, create_task, brand_tokens, browser_qa)
 *   4. MaxTurnsOperation         — enforces turn budget & injects remaining-budget moim_parts
 *   5. UnhandledToolCallsOp      — cleanly answers any unclaimed tool calls
 *   6. InferenceRunner           — invokes Multi-Subscription Model Gateway (Anthropic / OpenAI / Gemini)
 *
 * Every transition persists the full session conversation + step trace into SQL (`oi_kit_sessions`)
 * so workflows can pause for human approval, survive restarts, and resume cleanly.
 */
export class OiKitRuntimeService {
  constructor({
    db,
    modelGateway,
    searchBrain,
    rememberToBrain,
    brandService,
    browserQa,
    broadcastEvent,
  }) {
    this.db = db;
    this.modelGateway = modelGateway;
    this.searchBrain = searchBrain;
    this.rememberToBrain = rememberToBrain;
    this.brandService = brandService;
    this.browserQa = browserQa;
    this.broadcastEvent = broadcastEvent;
  }

  _serializeSessionRow(row, approvals = []) {
    let state = {};
    try {
      state = JSON.parse(row.state_json || "{}");
    } catch {
      state = {};
    }
    return {
      id: row.id,
      parentSessionId: row.parent_session_id || null,
      rootAgentId: row.root_agent_id,
      userId: row.user_id,
      channelId: row.channel_id || null,
      goal: row.goal,
      status: row.status,
      maxTurns: Number(row.max_turns ?? 6),
      turnsUsed: Number(row.turns_used ?? 0),
      requireApprovals: Boolean(row.require_approvals),
      summary: row.summary || "",
      error: row.error_text || null,
      steps: state.steps || [],
      subagentSessionIds: state.subagentSessionIds || [],
      toolCallsExecuted: state.toolCallsExecuted || [],
      approvals,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async listWorkflows({ userId, limit = 25 } = {}) {
    const rows = userId
      ? await this.db.queryAll(
          "SELECT * FROM oi_kit_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?",
          [userId, limit],
        )
      : await this.db.queryAll(
          "SELECT * FROM oi_kit_sessions ORDER BY updated_at DESC LIMIT ?",
          [limit],
        );
    const out = [];
    for (const row of rows) {
      const approvals = await this.db.queryAll(
        "SELECT * FROM oi_kit_approvals WHERE session_id = ? ORDER BY created_at ASC",
        [row.id],
      );
      out.push(
        this._serializeSessionRow(
          row,
          approvals.map((a) => ({
            id: a.id,
            sessionId: a.session_id,
            toolCallId: a.tool_call_id,
            toolName: a.tool_name,
            arguments: JSON.parse(a.arguments_json || "{}"),
            reason: a.reason,
            status: a.status,
            decidedBy: a.decided_by || null,
            decisionNote: a.decision_note || null,
            createdAt: a.created_at,
            decidedAt: a.decided_at || null,
          })),
        ),
      );
    }
    return out;
  }

  async getWorkflow(sessionId) {
    const row = await this.db.queryOne(
      "SELECT * FROM oi_kit_sessions WHERE id = ?",
      [sessionId],
    );
    if (!row) return null;
    const approvals = await this.db.queryAll(
      "SELECT * FROM oi_kit_approvals WHERE session_id = ? ORDER BY created_at ASC",
      [sessionId],
    );
    return this._serializeSessionRow(
      row,
      approvals.map((a) => ({
        id: a.id,
        sessionId: a.session_id,
        toolCallId: a.tool_call_id,
        toolName: a.tool_name,
        arguments: JSON.parse(a.arguments_json || "{}"),
        reason: a.reason,
        status: a.status,
        decidedBy: a.decided_by || null,
        decisionNote: a.decision_note || null,
        createdAt: a.created_at,
        decidedAt: a.decided_at || null,
      })),
    );
  }

  async startWorkflow({
    agentId = "coder",
    goal,
    userId = "system",
    channelId = null,
    maxTurns = 6,
    requireApprovals = true,
    subagents = [],
    proposedTools = [],
    parentSessionId = null,
    depth = 0,
    fullSnapshot = null,
    postToChannel = false,
    answerIn = null,
  }) {
    const cleanAgentId = String(agentId || "coder")
      .replace(/^@/, "")
      .trim();
    const cleanGoal = String(goal || "").trim();
    if (!cleanGoal) {
      const err = new Error("Workflow goal is required");
      err.statusCode = 400;
      throw err;
    }
    if (depth > 2) {
      const err = new Error("Maximum oi-kit subagent depth (2) exceeded");
      err.statusCode = 400;
      throw err;
    }

    const snap = fullSnapshot || (await this.db.loadWorkspaceSnapshot());
    const agent = snap?.agents?.find(
      (a) => a.id === cleanAgentId || a.handle === `@${cleanAgentId}`,
    );

    // Hard server-side RBAC check before starting root OR child subagent session!
    if (
      agent &&
      snap &&
      userId &&
      userId !== "system" &&
      !canUserAccessAgent(agent, userId)
    ) {
      const err = new Error(
        `Forbidden: no access to agent ${agent.handle} in oi-kit workflow`,
      );
      err.statusCode = 403;
      throw err;
    }

    const sessionId = `oik_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();

    // Build initial planned operations queue:
    // 1. Gather authorized Brain context via `brain_search`
    // 2. Spawn requested subagents via `SubagentOperation`
    // 3. Queue any requested tools (or default `brain_remember` / `create_task` checkpoint)
    const pendingToolCalls = [];
    pendingToolCalls.push({
      id: `tc_${crypto.randomBytes(4).toString("hex")}`,
      name: "brain_search",
      arguments: { query: cleanGoal },
    });

    for (const sub of Array.isArray(subagents) ? subagents : []) {
      const subId = String(typeof sub === "string" ? sub : sub.agentId || "")
        .replace(/^@/, "")
        .trim();
      if (!subId || subId === cleanAgentId) continue;
      pendingToolCalls.push({
        id: `tc_${crypto.randomBytes(4).toString("hex")}`,
        name: "spawn_subagent",
        arguments: {
          targetAgentId: subId,
          goal:
            typeof sub === "object" && sub.goal
              ? sub.goal
              : `Sub-task from @${cleanAgentId}: ${cleanGoal}`,
        },
      });
    }

    for (const t of Array.isArray(proposedTools) ? proposedTools : []) {
      if (!t?.name) continue;
      pendingToolCalls.push({
        id: `tc_${crypto.randomBytes(4).toString("hex")}`,
        name: String(t.name),
        arguments: t.arguments || {},
      });
    }

    const initialState = {
      depth,
      postToChannel: Boolean(postToChannel),
      // For a subagent: the channel its answer reaches through the run that started it.
      answerIn,
      conversation: [{ role: "user", text: cleanGoal, at: now }],
      pendingToolCalls,
      approvedToolCallIds: [],
      deniedToolCallIds: [],
      steps: [
        {
          op: "StateMachine::init",
          outcome: "applied",
          detail: `Initialized oi-kit session for @${cleanAgentId} (maxTurns=${maxTurns}, approvalGate=${Boolean(requireApprovals)})`,
          at: now,
        },
      ],
      subagentSessionIds: [],
      toolCallsExecuted: [],
      inferenceCompleted: false,
    };

    await this.db.exec(
      `INSERT INTO oi_kit_sessions
       (id, parent_session_id, root_agent_id, user_id, channel_id, goal, status, max_turns, turns_used, require_approvals, state_json, summary, error_text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId,
        parentSessionId,
        cleanAgentId,
        userId,
        channelId,
        cleanGoal,
        "running",
        Math.max(1, Math.min(20, Number(maxTurns) || 6)),
        0,
        requireApprovals ? 1 : 0,
        JSON.stringify(initialState),
        "",
        null,
        now,
        now,
      ],
    );

    return this._driveStateMachine(sessionId, snap);
  }

  async decideApproval({
    sessionId,
    approvalId,
    decision,
    actorId = "system",
    note = "",
  }) {
    await this.requireOwn(sessionId, actorId);
    const approval = await this.db.queryOne(
      "SELECT * FROM oi_kit_approvals WHERE id = ? AND session_id = ?",
      [approvalId, sessionId],
    );
    if (!approval) {
      const err = new Error("Approval request not found");
      err.statusCode = 404;
      throw err;
    }
    if (approval.status !== "pending") {
      const err = new Error(`Approval already ${approval.status}`);
      err.statusCode = 400;
      throw err;
    }

    const approved = String(decision).toLowerCase() === "approve";
    const now = new Date().toISOString();
    await this.db.exec(
      `UPDATE oi_kit_approvals SET status = ?, decided_by = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
      [approved ? "approved" : "denied", actorId, note || "", now, approvalId],
    );

    const row = await this.db.queryOne(
      "SELECT * FROM oi_kit_sessions WHERE id = ?",
      [sessionId],
    );
    if (!row) {
      const err = new Error("oi-kit session not found");
      err.statusCode = 404;
      throw err;
    }

    const state = JSON.parse(row.state_json || "{}");
    if (approved) {
      state.approvedToolCallIds = Array.from(
        new Set([...(state.approvedToolCallIds || []), approval.tool_call_id]),
      );
    } else {
      state.deniedToolCallIds = Array.from(
        new Set([...(state.deniedToolCallIds || []), approval.tool_call_id]),
      );
    }
    state.steps = [
      ...(state.steps || []),
      {
        op: "ApprovalGateOperation",
        outcome: "applied",
        detail: `${approved ? "Approved" : "Denied"} ${approval.tool_name} by ${actorId}${note ? ` (${note})` : ""}`,
        at: now,
      },
    ];

    await this.db.exec(
      "UPDATE oi_kit_sessions SET status = ?, state_json = ?, updated_at = ? WHERE id = ?",
      ["running", JSON.stringify(state), now, sessionId],
    );

    const snap = await this.db.loadWorkspaceSnapshot();
    return this._driveStateMachine(sessionId, snap);
  }

  /** A run holds its goal and private pages, so only whoever started it may decide
      about it. Anyone else gets the answer for one that never existed. */
  async requireOwn(sessionId, actorId) {
    const row = await this.db.queryOne(
      "SELECT user_id FROM oi_kit_sessions WHERE id = ?",
      [sessionId],
    );
    if (row && row.user_id === actorId) return;
    const err = new Error("oi-kit session not found");
    err.statusCode = 404;
    throw err;
  }

  async cancelWorkflow(sessionId, actorId = "system") {
    await this.requireOwn(sessionId, actorId);
    const row = await this.db.queryOne(
      "SELECT * FROM oi_kit_sessions WHERE id = ?",
      [sessionId],
    );
    if (!row) {
      const err = new Error("oi-kit session not found");
      err.statusCode = 404;
      throw err;
    }
    const now = new Date().toISOString();
    const state = JSON.parse(row.state_json || "{}");
    state.steps = [
      ...(state.steps || []),
      {
        op: "CancellationToken",
        outcome: "yielded",
        detail: `Cancelled by ${actorId}`,
        at: now,
      },
    ];
    await this.db.exec(
      "UPDATE oi_kit_sessions SET status = ?, state_json = ?, updated_at = ? WHERE id = ?",
      ["cancelled", JSON.stringify(state), now, sessionId],
    );
    const updated = await this.getWorkflow(sessionId);
    if (this.broadcastEvent) {
      this.broadcastEvent("oikit_workflow_updated", updated);
    }
    return updated;
  }

  /**
   * Core re-entrant `oi-kit` StateMachine execution loop.
   * Each iteration loads persisted session state, evaluates Operations in strict order,
   * persists effects, and either loops or yields (`waiting_approval` / `completed`).
   */
  async _driveStateMachine(sessionId, snap) {
    for (let guard = 0; guard < 24; guard += 1) {
      const row = await this.db.queryOne(
        "SELECT * FROM oi_kit_sessions WHERE id = ?",
        [sessionId],
      );
      if (!row || row.status === "cancelled" || row.status === "completed") {
        break;
      }

      const state = JSON.parse(row.state_json || "{}");
      const now = new Date().toISOString();
      const pending = state.pendingToolCalls || [];
      const approvedIds = new Set(state.approvedToolCallIds || []);
      const deniedIds = new Set(state.deniedToolCallIds || []);
      // Null when only whoever started the run can read what comes out.
      const answerIn =
        state.answerIn ?? (state.postToChannel ? row.channel_id : null);

      // Step 1: ApprovalGateOperation (must run BEFORE ToolOperation!)
      if (row.require_approvals && pending.length > 0) {
        const nextCall = pending[0];
        if (
          SENSITIVE_TOOLS.has(nextCall.name) &&
          !approvedIds.has(nextCall.id) &&
          !deniedIds.has(nextCall.id)
        ) {
          const existing = await this.db.queryOne(
            "SELECT id FROM oi_kit_approvals WHERE session_id = ? AND tool_call_id = ?",
            [sessionId, nextCall.id],
          );
          if (!existing) {
            const approvalId = `oika_${crypto.randomBytes(5).toString("hex")}`;
            await this.db.exec(
              `INSERT INTO oi_kit_approvals
               (id, session_id, tool_call_id, tool_name, arguments_json, reason, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                approvalId,
                sessionId,
                nextCall.id,
                nextCall.name,
                JSON.stringify(nextCall.arguments || {}),
                `Sensitive tool "${nextCall.name}" requires human approval before execution.`,
                "pending",
                now,
              ],
            );
          }
          state.steps.push({
            op: "ApprovalGateOperation",
            outcome: "yielded_with",
            detail: `Paused for human approval before executing ${nextCall.name}`,
            at: now,
          });
          await this.db.exec(
            "UPDATE oi_kit_sessions SET status = ?, state_json = ?, updated_at = ? WHERE id = ?",
            ["waiting_approval", JSON.stringify(state), now, sessionId],
          );
          const paused = await this.getWorkflow(sessionId);
          if (this.broadcastEvent) {
            this.broadcastEvent("oikit_approval_required", paused);
          }
          return paused;
        }
      }

      // Step 2: SubagentOperation & Step 3: ToolOperation
      if (pending.length > 0) {
        const call = pending.shift();
        if (deniedIds.has(call.id)) {
          state.toolCallsExecuted.push({
            id: call.id,
            name: call.name,
            status: "denied",
            output: "Denied by human reviewer",
          });
          state.conversation.push({
            role: "tool",
            name: call.name,
            text: `Tool ${call.name} was denied by human approval gate.`,
            at: now,
          });
          state.steps.push({
            op: "ToolOperation",
            outcome: "applied",
            detail: `Skipped denied tool ${call.name}`,
            at: now,
          });
        } else if (call.name === "spawn_subagent") {
          const targetAgentId = call.arguments?.targetAgentId;
          try {
            const child = await this.startWorkflow({
              agentId: targetAgentId,
              goal: call.arguments?.goal || row.goal,
              userId: row.user_id,
              channelId: row.channel_id,
              maxTurns: Math.min(3, Number(row.max_turns || 4)),
              requireApprovals: false,
              parentSessionId: sessionId,
              depth: Number(state.depth || 0) + 1,
              fullSnapshot: snap,
              answerIn,
            });
            state.subagentSessionIds.push(child.id);
            state.toolCallsExecuted.push({
              id: call.id,
              name: "spawn_subagent",
              targetAgentId,
              childSessionId: child.id,
              status: child.status,
              output: child.summary || `Completed child session ${child.id}`,
            });
            state.conversation.push({
              role: "tool",
              name: "spawn_subagent",
              text: `Subagent @${targetAgentId} (${child.id}): ${child.summary}`,
              at: now,
            });
            state.steps.push({
              op: "SubagentOperation",
              outcome: "applied",
              detail: `Completed RBAC-scoped subagent @${targetAgentId} -> ${child.id}`,
              at: now,
            });
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : "Subagent blocked";
            state.toolCallsExecuted.push({
              id: call.id,
              name: "spawn_subagent",
              targetAgentId,
              status: "blocked",
              output: errMsg,
            });
            state.conversation.push({
              role: "tool",
              name: "spawn_subagent",
              text: `Subagent @${targetAgentId} blocked: ${errMsg}`,
              at: now,
            });
            state.steps.push({
              op: "SubagentOperation",
              outcome: "applied",
              detail: `Blocked subagent @${targetAgentId}: ${errMsg}`,
              at: now,
            });
          }
        } else {
          // Typed ToolOperation dispatch (with UnhandledToolCallsOperation fallback)
          const toolOut = await this._executeTypedTool(call, {
            userId: row.user_id,
            agentId: row.root_agent_id,
            channelId: row.channel_id,
            answerIn,
            snap,
          });
          state.toolCallsExecuted.push({
            id: call.id,
            name: call.name,
            status: toolOut.handled ? "ok" : "unhandled",
            output: toolOut.text,
          });
          state.conversation.push({
            role: "tool",
            name: call.name,
            text: toolOut.text,
            at: now,
          });
          state.steps.push({
            op: toolOut.handled
              ? "ToolOperation"
              : "UnhandledToolCallsOperation",
            outcome: "applied",
            detail: `${call.name}: ${toolOut.text.slice(0, 140)}`,
            at: now,
          });
        }

        await this.db.exec(
          "UPDATE oi_kit_sessions SET state_json = ?, updated_at = ? WHERE id = ?",
          [JSON.stringify(state), now, sessionId],
        );
        continue;
      }

      // Step 4: MaxTurnsOperation
      const turnsUsed = Number(row.turns_used || 0);
      const maxTurns = Number(row.max_turns || 6);
      if (turnsUsed >= maxTurns) {
        state.steps.push({
          op: "MaxTurnsOperation",
          outcome: "yielded_with",
          detail: `Reached turn budget (${turnsUsed}/${maxTurns}); yielding cleanly`,
          at: now,
        });
        const summary =
          row.summary ||
          `Workflow reached turn limit (${turnsUsed}/${maxTurns}) after executing ${state.toolCallsExecuted.length} step(s).`;
        await this.db.exec(
          "UPDATE oi_kit_sessions SET status = ?, summary = ?, state_json = ?, updated_at = ? WHERE id = ?",
          ["completed", summary, JSON.stringify(state), now, sessionId],
        );
        break;
      }

      // Step 5: InferenceRunner (runs once all queued operations have fed context into the session)
      if (!state.inferenceCompleted) {
        const remaining = maxTurns - turnsUsed;
        const toolContext = (state.toolCallsExecuted || [])
          .map((t) => `- [${t.name} | ${t.status}] ${t.output}`)
          .join("\n");

        const systemPrompt = [
          `You are @${row.root_agent_id} running inside the Bolster HQ oi-kit StateMachine.`,
          `Remaining turn budget (moim): ${remaining} of ${maxTurns}.`,
          toolContext ? `Tool & subagent results:\n${toolContext}` : "",
          "Synthesize a crisp, concrete executive summary and next action.",
        ]
          .filter(Boolean)
          .join("\n\n");

        const completion = await this.modelGateway.complete({
          systemPrompt,
          prompt: row.goal,
          agentId: row.root_agent_id,
          userId: row.user_id,
          maxTokens: 500,
        });

        const finalSummary =
          completion.live && completion.text
            ? completion.text
            : // Only which steps ran. It used to say that the agent had done it.
              [
                `No summary was written for "${row.goal}". ${completion.reason ?? "The AI account gave no answer."}`,
                `${state.toolCallsExecuted.length} step(s) ran${
                  state.subagentSessionIds.length > 0
                    ? `, and ${state.subagentSessionIds.length} other agent(s) were asked`
                    : ""
                }.`,
                toolContext,
              ]
                .filter(Boolean)
                .join("\n");

        state.inferenceCompleted = true;
        state.conversation.push({
          role: "assistant",
          text: finalSummary,
          provider: completion.provider,
          at: now,
        });
        state.steps.push({
          op: "InferenceRunner",
          outcome: "applied",
          detail: completion.live
            ? `Synthesized via ${completion.provider}/${completion.model}`
            : "No summary, because no AI account answered",
          at: now,
        });

        await this.db.exec(
          "UPDATE oi_kit_sessions SET status = ?, turns_used = ?, summary = ?, state_json = ?, updated_at = ? WHERE id = ?",
          [
            "completed",
            turnsUsed + 1,
            finalSummary,
            JSON.stringify(state),
            now,
            sessionId,
          ],
        );

        // Optionally post summary into the target channel
        if (state.postToChannel && row.channel_id) {
          const msg = {
            id: `msg-oikit-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
            author: `@${row.root_agent_id}`,
            badge: "oi-kit workflow",
            isAgent: true,
            time: new Date().toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            }),
            text: finalSummary,
            card: {
              title: `oi-kit session · ${sessionId}`,
              sub: `${state.steps.length} operations · ${state.subagentSessionIds.length} subagent(s)`,
            },
            reactions: [],
            replies: [],
            deliveryStatus: "sent",
          };
          await this.db.insertMessage(row.channel_id, msg);
          if (this.broadcastEvent) {
            this.broadcastEvent("message_created", {
              threadKey: row.channel_id,
              message: msg,
              db: await this.db.getStats(),
            });
          }
        }
        break;
      }
      break;
    }

    const done = await this.getWorkflow(sessionId);
    if (this.broadcastEvent) {
      this.broadcastEvent("oikit_workflow_updated", done);
    }
    return done;
  }

  async _executeTypedTool(
    call,
    { userId, agentId, channelId, answerIn, snap },
  ) {
    const allowedRepoIds =
      snap && userId && userId !== "system"
        ? getAuthorizedBrainRepoIdsForUser(snap, userId)
        : ["repo-brain-pub"];

    if (call.name === "brain_search") {
      // The names of documents end up in the summary, and that can go to a channel.
      const readableRepoIds =
        answerIn && snap
          ? brainIdsForAnswer(snap, userId, answerIn)
          : allowedRepoIds;
      const hits = this.searchBrain({
        query: String(call.arguments?.query || ""),
        allowedRepoIds: readableRepoIds,
        limit: 4,
      });
      return {
        handled: true,
        text: hits.length
          ? `Found ${hits.length} authorized Brain doc(s): ${hits.map((h) => h.relPath).join(", ")}`
          : `Searched ${readableRepoIds.length} authorized Brain repo(s); 0 matching docs.`,
      };
    }

    if (call.name === "brain_remember") {
      const repoId = allowedRepoIds.includes(call.arguments?.repoId)
        ? call.arguments.repoId
        : allowedRepoIds[0] || "repo-brain-pub";
      const relPath = String(
        call.arguments?.relPath || `workflows/${Date.now()}_${agentId}.md`,
      );
      const title = String(
        call.arguments?.title || `Workflow note (${agentId})`,
      );
      const content = String(call.arguments?.content || "");
      const committed = await this.rememberToBrain(
        { repoId, relPath, title, content, author: `@${agentId}` },
        userId,
      );
      return {
        handled: true,
        text: `Committed ${committed.relPath} to ${repoId} (${committed.commitHash})`,
      };
    }

    if (call.name === "create_task") {
      const taskId = `Tsk-oik-${crypto.randomBytes(2).toString("hex")}`;
      const task = {
        id: taskId,
        title: String(call.arguments?.title || "Follow up on oi-kit workflow"),
        channelId: call.arguments?.channelId || channelId || null,
        assigneeId: String(
          call.arguments?.assigneeId || userId || `@${agentId}`,
        ),
        due: String(call.arguments?.due || "Today"),
        status: "todo",
        source: "channel",
      };
      await this.db.upsertTask(task);
      if (this.broadcastEvent) {
        this.broadcastEvent("task_upserted", {
          task,
          db: await this.db.getStats(),
        });
      }
      return {
        handled: true,
        text: `Created synced task ${taskId}: "${task.title}"`,
      };
    }

    if (call.name === "get_brand_tokens" && this.brandService) {
      const tokens = await this.brandService.getTokens();
      return {
        handled: true,
        text: `Loaded Brand System "${tokens.brandName}" (${tokens.palette.length} swatches)`,
      };
    }

    if (call.name === "run_browser_qa" && this.browserQa) {
      const targetUrl = String(
        call.arguments?.targetUrl || "http://localhost:1520/",
      );
      const run = await this.browserQa.runQaAudit({
        targetUrl,
        channelId,
        agentId,
        postToChannel: false,
        actorId: userId,
      });
      return {
        handled: true,
        text: `Browser QA ${run.status.toUpperCase()} on ${targetUrl} (HTTP ${run.httpStatus ?? "ERR"}, ${run.durationMs}ms)`,
      };
    }

    return {
      handled: false,
      text: `Tool '${call.name}' is not available.`,
    };
  }
}
