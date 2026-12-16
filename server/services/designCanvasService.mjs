import crypto from "node:crypto";

const SEED_FRAMES = [
  {
    id: "frame-checkout-mobile",
    channelId: "q1-checkout-launch",
    mode: "product",
    name: "Checkout v3 · Mobile Frame (390px)",
    width: 390,
    height: 520,
    codeHtml: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #1c1a1b; color: #f6f4f5; padding: 18px; }
  .pill { display: inline-block; background: #262324; border: 1px solid #353133; padding: 4px 10px; border-radius: 999px; font-size: 11px; color: #fbff00; margin-bottom: 12px; }
  h2 { margin: 0 0 6px; font-size: 18px; }
  .sub { font-size: 12px; color: #9c9497; margin-bottom: 16px; }
  .toggle { display: flex; background: #262324; border: 1px solid #353133; border-radius: 6px; padding: 3px; margin-bottom: 14px; }
  .toggle div { flex: 1; text-align: center; padding: 7px; font-size: 12px; border-radius: 4px; }
  .toggle .active { background: #fbff00; color: #1c1a1b; font-weight: 600; }
  .row { display: flex; justify-content: space-between; font-size: 13px; padding: 8px 0; border-bottom: 1px solid #2b2729; }
  .cta { width: 100%; margin-top: 16px; padding: 11px; border: 0; border-radius: 6px; background: #fbff00; color: #1c1a1b; font-weight: 700; font-size: 13px; cursor: pointer; }
</style>
</head>
<body>
  <div class="pill">Bolster Tokens · Checkout v3</div>
  <h2>Upgrade to Bolster Pro</h2>
  <div class="sub">Save 20% with annual billing · Instant Stripe activation</div>
  <div class="toggle"><div>Monthly</div><div class="active">Annual (-20%)</div></div>
  <div class="row"><span>Bolster Pro Workspace</span><strong>$39 / seat</strong></div>
  <div class="row"><span>Zero-Context Vault + S3 Brain</span><strong>Included</strong></div>
  <button class="cta" type="button">Confirm annual upgrade</button>
</body>
</html>`,
  },
  {
    id: "frame-ad-hook-b",
    channelId: "q1-paid-acquisition",
    mode: "marketing",
    name: "Hook B · 1:1 Paid Social Ad (1080x1080)",
    width: 420,
    height: 420,
    codeHtml: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #1c1a1b; color: #f6f4f5; padding: 24px; display: flex; flex-direction: column; justify-content: space-between; min-height: 360px; box-sizing: border-box; border: 2px solid #fbff00; }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 13px; }
  .mark { width: 22px; height: 22px; border-radius: 4px; background: #fbff00; color: #1c1a1b; display: grid; place-items: center; font-weight: 900; }
  h1 { font-size: 28px; line-height: 1.1; margin: 18px 0 10px; }
  h1 span { color: #fbff00; }
  p { margin: 0; font-size: 13px; color: #c5bec0; }
  .footer { display: flex; justify-content: space-between; align-items: center; margin-top: 20px; }
  .cta { background: #fbff00; color: #1c1a1b; font-weight: 700; padding: 9px 14px; border-radius: 4px; font-size: 12px; }
  .metric { font-size: 11px; color: #8c8486; }
</style>
</head>
<body>
  <div class="brand"><div class="mark">B</div><span>Bolster HQ</span></div>
  <div>
    <h1>Run your entire company from <span>one AI canvas.</span></h1>
    <p>Code, design, ads, finance &amp; team chat synced to your private Git Brain.</p>
  </div>
  <div class="footer">
    <div class="cta">Start free workspace →</div>
    <div class="metric">+38% ROAS · Hook B</div>
  </div>
</body>
</html>`,
  },
];

/**
 * Persistent Dual-Mode Design Canvas Service (Product UI + Marketing Ad Studio).
 */
export class DesignCanvasService {
  constructor({ db, brainCommit, broadcastEvent }) {
    this.db = db;
    this.brainCommit = brainCommit;
    this.broadcastEvent = broadcastEvent;
  }

  async ensureSeedFrames() {
    const row = await this.db.queryOne(
      "SELECT COUNT(*) AS count FROM design_frames",
    );
    if (Number(row?.count ?? 0) > 0) return;
    const now = new Date().toISOString();
    for (const f of SEED_FRAMES) {
      await this.db.exec(
        `INSERT INTO design_frames
         (id, channel_id, mode, name, width, height, tokens_json, code_html, approved, approved_by, updated_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, '{}', ?, 0, NULL, ?, ?)`,
        [
          f.id,
          f.channelId,
          f.mode,
          f.name,
          f.width,
          f.height,
          f.codeHtml,
          now,
          now,
        ],
      );
    }
  }

  async listFrames(mode) {
    await this.ensureSeedFrames();
    const rows = mode
      ? await this.db.queryAll(
          "SELECT * FROM design_frames WHERE mode = ? ORDER BY updated_at DESC",
          [mode],
        )
      : await this.db.queryAll(
          "SELECT * FROM design_frames ORDER BY updated_at DESC",
        );
    return rows.map((r) => ({
      id: r.id,
      channelId: r.channel_id,
      mode: r.mode,
      name: r.name,
      width: r.width,
      height: r.height,
      tokens: JSON.parse(r.tokens_json || "{}"),
      codeHtml: r.code_html,
      approved: Boolean(r.approved),
      approvedBy: r.approved_by,
      updatedAt: r.updated_at,
      createdAt: r.created_at,
    }));
  }

  async createFrame({
    channelId = "q1-checkout-launch",
    mode = "product",
    name,
    width = 390,
    height = 520,
    codeHtml,
  }) {
    const id = `frame-${crypto.randomBytes(5).toString("hex")}`;
    const cleanName = String(name || "New Design Frame").trim();
    const html = codeHtml || SEED_FRAMES[mode === "marketing" ? 1 : 0].codeHtml;
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO design_frames
       (id, channel_id, mode, name, width, height, tokens_json, code_html, approved, approved_by, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '{}', ?, 0, NULL, ?, ?)`,
      [
        id,
        channelId,
        mode,
        cleanName,
        Number(width),
        Number(height),
        html,
        now,
        now,
      ],
    );
    return {
      id,
      channelId,
      mode,
      name: cleanName,
      width: Number(width),
      height: Number(height),
      tokens: {},
      codeHtml: html,
      approved: false,
      approvedBy: null,
      updatedAt: now,
      createdAt: now,
    };
  }

  async updateFrame(id, { name, codeHtml, width, height }) {
    const existing = await this.db.queryOne(
      "SELECT * FROM design_frames WHERE id = ?",
      [id],
    );
    if (!existing) throw new Error(`Design frame ${id} not found`);
    const now = new Date().toISOString();
    await this.db.exec(
      `UPDATE design_frames SET name = ?, code_html = ?, width = ?, height = ?, updated_at = ? WHERE id = ?`,
      [
        name !== undefined ? String(name) : existing.name,
        codeHtml !== undefined ? String(codeHtml) : existing.code_html,
        width !== undefined ? Number(width) : existing.width,
        height !== undefined ? Number(height) : existing.height,
        now,
        id,
      ],
    );
    const updated = (await this.listFrames()).find((f) => f.id === id);
    if (this.broadcastEvent) {
      this.broadcastEvent("design_frame_updated", { id }, null);
    }
    return updated;
  }

  async approveFrame(id, actorId) {
    const now = new Date().toISOString();
    await this.db.exec(
      "UPDATE design_frames SET approved = 1, approved_by = ?, updated_at = ? WHERE id = ?",
      [actorId || "sarah", now, id],
    );
    return (await this.listFrames()).find((f) => f.id === id);
  }

  /**
   * "Send to @coder" / "Publish Ad" handoff: commits spec to Brain + creates real SQL task + posts to channel.
   */
  async handoffFrame(id, { actorId = "sarah", targetChannelId }) {
    const frame = (await this.listFrames()).find((f) => f.id === id);
    if (!frame) throw new Error(`Design frame ${id} not found`);

    const channelId =
      targetChannelId || frame.channelId || "q1-checkout-launch";
    const isMarketing = frame.mode === "marketing";
    const targetAgent = isMarketing ? "@ads-optimizer" : "@coder";
    const relPath = `design/${frame.mode}/${frame.id}.md`;

    const committed = await this.brainCommit({
      repoId: "repo-brain-pub",
      relativePath: relPath,
      title: frame.name,
      content: `# ${frame.name}\n\n- **Mode:** ${frame.mode}\n- **Dimensions:** ${frame.width}x${frame.height}\n- **Approved:** ${frame.approved ? `Yes (${frame.approvedBy})` : "Pending"}\n- **Handoff target:** ${targetAgent}\n\n\`\`\`html\n${frame.codeHtml}\n\`\`\`\n`,
      commitMessage: `design(${frame.mode}): handoff ${frame.name} to ${targetAgent}`,
      author: actorId,
    });

    const task = {
      id: `TSK-${Math.floor(200 + Math.random() * 8000)}`,
      title: isMarketing
        ? `Launch ad creative: ${frame.name}`
        : `Implement approved UI frame: ${frame.name}`,
      assigneeId: isMarketing ? "agent:ads-optimizer" : "agent:coder",
      channelId,
      due: "Today",
      status: "todo",
      source: "design",
    };
    await this.db.upsertTask(task);

    const msg = {
      id: `m-des-${crypto.randomBytes(5).toString("hex")}`,
      author: targetAgent,
      badge: "Agent",
      isAgent: true,
      time: new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      }),
      text: `Received design handoff "${frame.name}" (${relPath}, git ${committed.commit.slice(0, 7)}) and created task ${task.id}.`,
      card: {
        title: frame.name,
        sub: `Committed to Brain · Task ${task.id} assigned to ${targetAgent}`,
        panel: "design",
        panelMode: frame.mode === "marketing" ? "marketing" : "product",
        panelLabel: "Inspect frame",
      },
      reactions: [],
      replies: [],
    };
    await this.db.insertMessage(channelId, msg);

    if (this.broadcastEvent) {
      this.broadcastEvent(
        "message_created",
        { threadKey: channelId, message: msg },
        null,
      );
    }

    return {
      ok: true,
      frame,
      commit: committed.commit,
      brainPath: relPath,
      task,
      message: msg,
    };
  }
}
