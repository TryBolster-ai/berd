/**
 * First-class app-wide Feature, Bug & Build Request System.
 *
 * Why this exists:
 * - Unifies Bug reports, Feature requests, and Build/Deploy checkpoints across all
 *   products into one permanent record with AI triage (Understanding %, Fix confidence %,
 *   Blast safety %), live duplicate detection (+1 merge), customer milestone notifications
 *   (Build started · In testing · Deployed / live), dedicated discussion channels, and
 *   step-by-step QC checklists with saved screenshots.
 */

import crypto from "node:crypto";

const PREFIX = "/api/v1/requests";

const nowIso = () => new Date().toISOString();
const newId = (prefix) => `${prefix}-${crypto.randomBytes(6).toString("hex")}`;

function parseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Combined 3-factor rating: avg(Understanding %, Fix confidence %, Blast safety %). */
export function combinedScoreOf(r) {
  const u = Number(r.understandingPct ?? 0);
  const f = Number(r.fixConfidencePct ?? 0);
  const b = Number(r.blastSafetyPct ?? 80);
  return Math.round((u + f + b) / 3);
}

/** Lightweight token-overlap similarity for instant duplicate detection before submission. */
function similarityScore(a, b) {
  const tokens = (s) =>
    new Set(
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2),
    );
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let hits = 0;
  for (const w of ta) if (tb.has(w)) hits += 1;
  return hits / Math.min(ta.size, tb.size);
}

/** Pre-flight AI Bug Reader clarity score + missing-context prompts. */
export function evaluatePreflight({
  notes = "",
  title = "",
  hasVideo = false,
  hasLogRocket = false,
  existing = [],
}) {
  const combinedText = `${title} ${notes}`.trim();
  const hasSteps =
    combinedText.length > 65 ||
    /\b(step|click|open|when|after|before|screen|page|modal)\b/i.test(
      combinedText,
    );
  const hasExpected = /\b(expect|should|instead|want|supposed|fix)\b/i.test(
    combinedText,
  );

  let clarityScore = 28;
  if (combinedText.length > 40) clarityScore += 20;
  if (hasSteps) clarityScore += 20;
  if (hasExpected) clarityScore += 14;
  if (hasVideo) clarityScore += 12;
  if (hasLogRocket) clarityScore += 12;
  clarityScore = Math.min(98, clarityScore);

  const missing = [];
  if (!hasSteps)
    missing.push("Add the exact steps or screen where this happens.");
  if (!hasExpected) missing.push("State what you expected to happen instead.");
  if (!hasVideo && !hasLogRocket)
    missing.push(
      "Attach a short screen recording or link a LogRocket session for 90%+ clarity.",
    );

  const duplicates = existing
    .filter((r) => r.status !== "deployed")
    .map((r) => ({
      request: r,
      score: similarityScore(
        combinedText,
        `${r.title} ${r.restated} ${r.rawReport}`,
      ),
    }))
    .filter((x) => x.score >= 0.34)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.request);

  return { clarityScore, missing, duplicates };
}

function hydrateRow(row) {
  if (!row) return null;
  const understandingPct = Number(row.understanding_pct ?? 0);
  const fixConfidencePct = Number(row.fix_confidence_pct ?? 0);
  const blastSafetyPct = Number(row.blast_safety_pct ?? 80);
  return {
    id: row.id,
    kind: row.kind,
    productId: row.product_id,
    productName: row.product_name,
    title: row.title,
    rawReport: row.raw_report || "",
    restated: row.restated || row.title,
    severity: row.severity || "normal",
    status: row.status || "triage",
    understandingPct,
    fixConfidencePct,
    blastSafetyPct,
    combinedPct: Math.round(
      (understandingPct + fixConfidencePct + blastSafetyPct) / 3,
    ),
    votes: Number(row.votes ?? 1),
    posterId: row.poster_id || "",
    posterName: row.poster_name || "Team member",
    coPosters: parseJson(row.co_posters_json, []),
    customers: parseJson(row.customers_json, []),
    videos: parseJson(row.videos_json, []),
    logRocket: parseJson(row.logrocket_json, []),
    userFlow: parseJson(row.user_flow_json, {
      steps: [],
      current: "",
      expected: "",
    }),
    acceptanceCriteria: parseJson(row.acceptance_criteria_json, []),
    fix: parseJson(row.fix_json, { files: [], summary: "", test: "" }),
    blastRadius: parseJson(row.blast_radius_json, []),
    qcChecks: parseJson(row.qc_checks_json, []),
    changeId: row.change_id || null,
    chatSessionId: row.chat_session_id || null,
    deployedTo: row.deployed_to || null,
    prNumber: row.pr_number ? Number(row.pr_number) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function hydrateMessage(row) {
  return {
    id: row.id,
    requestId: row.request_id,
    authorId: row.author_id || "",
    authorName: row.author_name || "Team member",
    authorRole: row.author_role || "Member",
    text: row.text || "",
    autoAsk: Boolean(row.auto_ask),
    attachments: parseJson(row.attachments_json, []),
    createdAt: row.created_at,
  };
}

export function createRequests({ db, broadcast } = {}) {
  let schemaReady = false;

  async function ensureSchema() {
    if (schemaReady) return;
    await db.exec(`
      CREATE TABLE IF NOT EXISTS hq_requests (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        title TEXT NOT NULL,
        raw_report TEXT NOT NULL DEFAULT '',
        restated TEXT NOT NULL DEFAULT '',
        severity TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'triage',
        understanding_pct INTEGER NOT NULL DEFAULT 75,
        fix_confidence_pct INTEGER NOT NULL DEFAULT 75,
        blast_safety_pct INTEGER NOT NULL DEFAULT 80,
        votes INTEGER NOT NULL DEFAULT 1,
        poster_id TEXT NOT NULL DEFAULT '',
        poster_name TEXT NOT NULL DEFAULT '',
        co_posters_json TEXT NOT NULL DEFAULT '[]',
        customers_json TEXT NOT NULL DEFAULT '[]',
        videos_json TEXT NOT NULL DEFAULT '[]',
        logrocket_json TEXT NOT NULL DEFAULT '[]',
        user_flow_json TEXT NOT NULL DEFAULT '{}',
        acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',
        fix_json TEXT NOT NULL DEFAULT '{}',
        blast_radius_json TEXT NOT NULL DEFAULT '[]',
        qc_checks_json TEXT NOT NULL DEFAULT '[]',
        change_id TEXT,
        chat_session_id TEXT,
        deployed_to TEXT,
        pr_number INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hq_request_messages (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL,
        author_id TEXT NOT NULL DEFAULT '',
        author_name TEXT NOT NULL DEFAULT '',
        author_role TEXT NOT NULL DEFAULT 'Member',
        text TEXT NOT NULL,
        auto_ask INTEGER NOT NULL DEFAULT 0,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hq_requests_product ON hq_requests(product_id);
      CREATE INDEX IF NOT EXISTS idx_hq_request_messages_req ON hq_request_messages(request_id);
    `);
    schemaReady = true;
  }

  async function listRequests({ productId, kind, status } = {}) {
    await ensureSchema();
    const rows = await db.all(
      "SELECT * FROM hq_requests ORDER BY updated_at DESC",
    );
    let items = rows.map(hydrateRow);
    if (productId) items = items.filter((r) => r.productId === productId);
    if (kind && kind !== "all") items = items.filter((r) => r.kind === kind);
    if (status === "open") items = items.filter((r) => r.status !== "deployed");
    if (status === "done") items = items.filter((r) => r.status === "deployed");
    return items;
  }

  async function getRequest(id) {
    await ensureSchema();
    const row = await db.get("SELECT * FROM hq_requests WHERE id = ?", [id]);
    if (!row) return null;
    const msgs = await db.all(
      "SELECT * FROM hq_request_messages WHERE request_id = ? ORDER BY created_at ASC",
      [id],
    );
    return {
      ...hydrateRow(row),
      messages: msgs.map(hydrateMessage),
    };
  }

  async function addMessage(
    requestId,
    {
      authorId = "",
      authorName = "Team member",
      authorRole = "Member",
      text,
      autoAsk = false,
      attachments = [],
    },
  ) {
    await ensureSchema();
    const id = newId("rmsg");
    const now = nowIso();
    await db.run(
      `INSERT INTO hq_request_messages
       (id, request_id, author_id, author_name, author_role, text, auto_ask, attachments_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        requestId,
        authorId,
        authorName,
        authorRole,
        String(text || "").trim(),
        autoAsk ? 1 : 0,
        JSON.stringify(attachments),
        now,
      ],
    );
    await db.run("UPDATE hq_requests SET updated_at = ? WHERE id = ?", [
      now,
      requestId,
    ]);
    broadcast?.({ type: "requests:updated", requestId });
    return {
      id,
      requestId,
      authorId,
      authorName,
      authorRole,
      text: String(text || "").trim(),
      autoAsk: Boolean(autoAsk),
      attachments,
      createdAt: now,
    };
  }

  async function createRequest(input, actor = {}) {
    await ensureSchema();
    const now = nowIso();
    const id = newId("req");
    const kind = ["bug", "feature", "build"].includes(input.kind)
      ? input.kind
      : "bug";
    const title =
      String(input.title || "").trim() ||
      String(input.notes || "")
        .trim()
        .slice(0, 90) ||
      "Untitled request";
    const rawReport = String(input.notes || input.rawReport || "").trim();
    const videos = Array.isArray(input.videos) ? input.videos : [];
    const logRocket = Array.isArray(input.logRocket) ? input.logRocket : [];
    const customers = Array.isArray(input.customers)
      ? input.customers.map((s) => String(s).trim()).filter(Boolean)
      : [];

    const pre = evaluatePreflight({
      title,
      notes: rawReport,
      hasVideo: videos.length > 0,
      hasLogRocket: logRocket.length > 0,
    });
    const understandingPct =
      typeof input.understandingPct === "number"
        ? input.understandingPct
        : pre.clarityScore;
    const fixConfidencePct =
      typeof input.fixConfidencePct === "number"
        ? input.fixConfidencePct
        : Math.max(40, Math.min(95, understandingPct - 4));
    const blastSafetyPct =
      typeof input.blastSafetyPct === "number" ? input.blastSafetyPct : 82;
    const combined = Math.round(
      (understandingPct + fixConfidencePct + blastSafetyPct) / 3,
    );

    const status =
      input.status ||
      (combined < 60 ? "needs_context" : combined > 90 ? "ready" : "triage");

    const userFlow = input.userFlow || {
      steps: [
        `Open ${input.productName || "the product"} and navigate to the affected screen.`,
        "Perform the reported user action.",
      ],
      current: rawReport || "Unexpected behavior reported.",
      expected:
        kind === "feature"
          ? "Feature works smoothly as specified with test coverage."
          : "Action completes cleanly without errors.",
    };
    const acceptanceCriteria =
      Array.isArray(input.acceptanceCriteria) && input.acceptanceCriteria.length
        ? input.acceptanceCriteria
        : [
            "Expected user flow succeeds end-to-end.",
            "At least one new automated test covers this change.",
          ];
    const fix = input.fix || {
      files: [],
      summary: "Pending repository lookup during triage or session start.",
      test: "Add at least one automated regression test covering this flow.",
    };
    const blastRadius = Array.isArray(input.blastRadius)
      ? input.blastRadius
      : [];
    const qcChecks = Array.isArray(input.qcChecks) ? input.qcChecks : [];

    await db.run(
      `INSERT INTO hq_requests (
        id, kind, product_id, product_name, title, raw_report, restated,
        severity, status, understanding_pct, fix_confidence_pct, blast_safety_pct,
        votes, poster_id, poster_name, co_posters_json, customers_json,
        videos_json, logrocket_json, user_flow_json, acceptance_criteria_json,
        fix_json, blast_radius_json, qc_checks_json, change_id, chat_session_id,
        deployed_to, pr_number, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        kind,
        String(input.productId || "default"),
        String(input.productName || "Bolster HQ"),
        title,
        rawReport,
        String(input.restated || rawReport || title),
        String(input.severity || "normal"),
        status,
        understandingPct,
        fixConfidencePct,
        blastSafetyPct,
        1,
        actor.id || "",
        actor.name || "Team member",
        "[]",
        JSON.stringify(customers),
        JSON.stringify(videos),
        JSON.stringify(logRocket),
        JSON.stringify(userFlow),
        JSON.stringify(acceptanceCriteria),
        JSON.stringify(fix),
        JSON.stringify(blastRadius),
        JSON.stringify(qcChecks),
        input.changeId || null,
        input.chatSessionId || null,
        input.deployedTo || null,
        input.prNumber || null,
        now,
        now,
      ],
    );

    if (combined < 60 && pre.missing.length > 0) {
      await addMessage(id, {
        authorName: "@triage-agent",
        authorRole: "AI Agent",
        autoAsk: true,
        text: `Understanding is ${understandingPct}% (combined ${combined}%). @${actor.name || "poster"}, could you add a bit more context so we can fix this cleanly? ${pre.missing.join(" ")}`,
      });
    }

    broadcast?.({ type: "requests:updated", requestId: id });
    return getRequest(id);
  }

  async function upvoteAndMerge(id, input = {}, actor = {}) {
    await ensureSchema();
    const current = await getRequest(id);
    if (!current) return null;

    const nextVotes = current.votes + 1;
    const coPosters = [...current.coPosters];
    if (
      actor.name &&
      actor.name !== current.posterName &&
      !coPosters.includes(actor.name)
    ) {
      coPosters.push(actor.name);
    }
    const customers = [...current.customers];
    for (const c of Array.isArray(input.customers) ? input.customers : []) {
      const clean = String(c).trim();
      if (clean && !customers.includes(clean)) customers.push(clean);
    }
    const videos = [
      ...current.videos,
      ...(Array.isArray(input.videos) ? input.videos : []),
    ];
    const logRocket = [
      ...current.logRocket,
      ...(Array.isArray(input.logRocket) ? input.logRocket : []),
    ];
    const severity = input.severity || current.severity;
    const now = nowIso();

    await db.run(
      `UPDATE hq_requests
       SET votes = ?, co_posters_json = ?, customers_json = ?, videos_json = ?,
           logrocket_json = ?, severity = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextVotes,
        JSON.stringify(coPosters),
        JSON.stringify(customers),
        JSON.stringify(videos),
        JSON.stringify(logRocket),
        severity,
        now,
        id,
      ],
    );

    const extras = [
      input.videos?.length ? `${input.videos.length} video added` : null,
      input.logRocket?.length
        ? `${input.logRocket.length} LogRocket linked`
        : null,
      input.customers?.length
        ? `${input.customers.length} customer subscribed`
        : null,
      input.severity && input.severity !== current.severity
        ? `severity → ${input.severity}`
        : null,
    ].filter(Boolean);

    const noteText = String(input.notes || "").trim();
    if (noteText || extras.length > 0) {
      await addMessage(id, {
        authorId: actor.id || "",
        authorName: actor.name || "Team member",
        authorRole: "Co-poster",
        text: `+1 (${nextVotes} total)${extras.length ? ` · ${extras.join(", ")}` : ""}${noteText ? `: ${noteText}` : ""}`,
      });
    } else {
      broadcast?.({ type: "requests:updated", requestId: id });
    }
    return getRequest(id);
  }

  async function updateRequest(id, patch = {}) {
    await ensureSchema();
    const current = await getRequest(id);
    if (!current) return null;

    const now = nowIso();
    const next = {
      title: patch.title ?? current.title,
      severity: patch.severity ?? current.severity,
      status: patch.status ?? current.status,
      understandingPct: patch.understandingPct ?? current.understandingPct,
      fixConfidencePct: patch.fixConfidencePct ?? current.fixConfidencePct,
      blastSafetyPct: patch.blastSafetyPct ?? current.blastSafetyPct,
      customers: patch.customers ?? current.customers,
      blastRadius: patch.blastRadius ?? current.blastRadius,
      qcChecks: patch.qcChecks ?? current.qcChecks,
      deployedTo: patch.deployedTo ?? current.deployedTo,
      prNumber: patch.prNumber ?? current.prNumber,
      changeId: patch.changeId ?? current.changeId,
    };

    await db.run(
      `UPDATE hq_requests
       SET title = ?, severity = ?, status = ?, understanding_pct = ?,
           fix_confidence_pct = ?, blast_safety_pct = ?, customers_json = ?,
           blast_radius_json = ?, qc_checks_json = ?, deployed_to = ?,
           pr_number = ?, change_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.title,
        next.severity,
        next.status,
        next.understandingPct,
        next.fixConfidencePct,
        next.blastSafetyPct,
        JSON.stringify(next.customers),
        JSON.stringify(next.blastRadius),
        JSON.stringify(next.qcChecks),
        next.deployedTo,
        next.prNumber,
        next.changeId,
        now,
        id,
      ],
    );
    broadcast?.({ type: "requests:updated", requestId: id });
    return getRequest(id);
  }

  async function handleRoute({
    method,
    pathname,
    url,
    req,
    res,
    auth,
    readJsonBody,
    sendJson,
  }) {
    if (!pathname.startsWith(PREFIX)) return false;
    const sub = pathname.slice(PREFIX.length) || "/";
    const actor = {
      id: auth?.user?.id || "local",
      name: auth?.user?.name || "Team member",
    };

    if (method === "GET" && (sub === "/" || sub === "")) {
      const items = await listRequests({
        productId: url.searchParams.get("productId") || undefined,
        kind: url.searchParams.get("kind") || undefined,
        status: url.searchParams.get("status") || undefined,
      });
      sendJson(res, 200, { ok: true, requests: items });
      return true;
    }

    if (method === "POST" && sub === "/preflight") {
      const body = await readJsonBody(req);
      const existing = await listRequests({ status: "open" });
      const result = evaluatePreflight({ ...body, existing });
      sendJson(res, 200, { ok: true, ...result });
      return true;
    }

    if (method === "POST" && (sub === "/" || sub === "")) {
      const body = await readJsonBody(req);
      const created = await createRequest(body, actor);
      sendJson(res, 201, { ok: true, request: created });
      return true;
    }

    const detailMatch = sub.match(/^\/([^/]+)$/);
    if (detailMatch) {
      const id = decodeURIComponent(detailMatch[1]);
      if (method === "GET") {
        const item = await getRequest(id);
        if (!item) {
          sendJson(res, 404, { error: "Request not found" });
          return true;
        }
        sendJson(res, 200, { ok: true, request: item });
        return true;
      }
      if (method === "PATCH") {
        const body = await readJsonBody(req);
        const updated = await updateRequest(id, body);
        if (!updated) {
          sendJson(res, 404, { error: "Request not found" });
          return true;
        }
        sendJson(res, 200, { ok: true, request: updated });
        return true;
      }
    }

    const upvoteMatch = sub.match(/^\/([^/]+)\/upvote$/);
    if (upvoteMatch && method === "POST") {
      const id = decodeURIComponent(upvoteMatch[1]);
      const body = await readJsonBody(req);
      const updated = await upvoteAndMerge(id, body, actor);
      if (!updated) {
        sendJson(res, 404, { error: "Request not found" });
        return true;
      }
      sendJson(res, 200, { ok: true, request: updated });
      return true;
    }

    const msgMatch = sub.match(/^\/([^/]+)\/messages$/);
    if (msgMatch && method === "POST") {
      const id = decodeURIComponent(msgMatch[1]);
      const body = await readJsonBody(req);
      if (!String(body.text || "").trim()) {
        sendJson(res, 400, { error: "Message text is required" });
        return true;
      }
      const message = await addMessage(id, {
        authorId: actor.id,
        authorName: actor.name,
        authorRole: body.authorRole || "Member",
        text: body.text,
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
      });
      sendJson(res, 201, { ok: true, message });
      return true;
    }

    return false;
  }

  return {
    ensureSchema,
    listRequests,
    getRequest,
    createRequest,
    upvoteAndMerge,
    updateRequest,
    addMessage,
    handleRoute,
  };
}
