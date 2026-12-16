import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function runGit(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function slugify(input) {
  return (
    String(input || "artifact")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "artifact"
  );
}

const DEFAULT_DASHBOARD_HTML = (name, description) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${name}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #1c1a1b; color: #f6f4f5; padding: 20px; }
  .eyebrow { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #8c8486; }
  h1 { margin: 6px 0 4px; font-size: 20px; font-weight: 600; }
  p { margin: 0 0 16px; font-size: 13px; color: #b5aeb0; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .card { background: #262324; border: 1px solid #353133; border-radius: 6px; padding: 14px; }
  .kpi { font-size: 24px; font-weight: 700; color: #fbff00; margin-top: 4px; }
  .sub { font-size: 11px; color: #8c8486; margin-top: 2px; }
</style>
</head>
<body>
  <div class="eyebrow">Bolster HQ Live Artifact</div>
  <h1>${name}</h1>
  <p>${description || "Git-versioned live interactive artifact repository."}</p>
  <div class="grid">
    <div class="card"><div class="eyebrow">Conversion</div><div class="kpi">4.8%</div><div class="sub">+0.9% vs last 14d</div></div>
    <div class="card"><div class="eyebrow">Blended ROAS</div><div class="kpi">4.3x</div><div class="sub">Meta + Google + TikTok</div></div>
    <div class="card"><div class="eyebrow">Runway</div><div class="kpi">26.4 mo</div><div class="sub">Live finance sync</div></div>
  </div>
</body>
</html>`;

/**
 * Git-Backed Ad-Hoc Artifact & Dashboard Repo Service + Multi-Repo Worktree Inspector.
 */
export class ArtifactService {
  constructor({ db, dataRoot, broadcastEvent }) {
    this.db = db;
    this.artifactsRoot = path.join(dataRoot, "artifacts");
    this.broadcastEvent = broadcastEvent;
    fs.mkdirSync(this.artifactsRoot, { recursive: true });
  }

  ensureGitRepo(repoDir) {
    fs.mkdirSync(repoDir, { recursive: true });
    if (!fs.existsSync(path.join(repoDir, ".git"))) {
      runGit(repoDir, ["init", "-b", "main"]);
      runGit(repoDir, ["config", "user.name", "Bolster HQ Artifacts"]);
      runGit(repoDir, ["config", "user.email", "artifacts@bolster.ai"]);
    }
  }

  listCommits(repoDir, limit = 10) {
    if (!fs.existsSync(path.join(repoDir, ".git"))) return [];
    try {
      const raw = runGit(repoDir, [
        "log",
        "-n",
        String(Math.min(Math.max(limit, 1), 30)),
        "--pretty=format:%h\t%an\t%cs\t%s",
      ]);
      if (!raw) return [];
      return raw.split("\n").map((line) => {
        const [hash, author, date, message] = line.split("\t");
        return { hash, author, date, message };
      });
    } catch {
      return [];
    }
  }

  async ensureDefaultArtifacts() {
    const existing = await this.db.queryOne(
      "SELECT COUNT(*) AS count FROM artifact_repos",
    );
    if (Number(existing?.count ?? 0) > 0) return;
    await this.createArtifact({
      name: "Q1 Paid Acquisition & Conversion Board",
      kind: "dashboard",
      channelId: "q1-paid-acquisition",
      description:
        "Live Git-backed conversion, ROAS, and ad creative leaderboard.",
      actorId: "elena",
    });
  }

  async createArtifact({
    name,
    kind = "dashboard",
    channelId = "engineering",
    description = "",
    codeHtml,
    actorId = "system",
  }) {
    const cleanName = String(name || "Untitled Artifact").trim();
    const baseSlug = slugify(cleanName);
    const id = `art-${crypto.randomBytes(5).toString("hex")}`;
    const slug = `${baseSlug}-${id.slice(-4)}`;
    const repoDir = path.join(this.artifactsRoot, slug);
    const html =
      typeof codeHtml === "string" && codeHtml.trim()
        ? codeHtml
        : DEFAULT_DASHBOARD_HTML(cleanName, description);

    this.ensureGitRepo(repoDir);
    fs.writeFileSync(path.join(repoDir, "index.html"), html, "utf8");
    fs.writeFileSync(
      path.join(repoDir, "README.md"),
      `# ${cleanName}\n\n${description || "Ad-hoc Bolster HQ artifact repository."}\n`,
      "utf8",
    );

    let commitHash = "init";
    try {
      runGit(repoDir, ["add", "."]);
      runGit(repoDir, [
        "-c",
        `user.name=${actorId}`,
        "-c",
        "user.email=artifacts@bolster.ai",
        "commit",
        "--allow-empty",
        "-m",
        `init(${slug}): create ${cleanName}`,
      ]);
      commitHash = runGit(repoDir, ["rev-parse", "--short", "HEAD"]);
    } catch {
      commitHash = "local";
    }

    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO artifact_repos
       (id, slug, name, kind, channel_id, repo_dir, entry_file, code_html, description, created_by, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        slug,
        cleanName,
        kind,
        channelId,
        repoDir,
        "index.html",
        html,
        description,
        actorId,
        now,
        now,
      ],
    );

    const artifact = {
      id,
      slug,
      name: cleanName,
      kind,
      channelId,
      repoDir,
      entryFile: "index.html",
      codeHtml: html,
      description,
      createdBy: actorId,
      commitHash,
      commits: this.listCommits(repoDir, 8),
      comments: [],
      updatedAt: now,
      createdAt: now,
    };

    if (this.broadcastEvent) {
      this.broadcastEvent(
        "artifact_created",
        { id, slug, name: cleanName },
        null,
      );
    }

    return artifact;
  }

  async updateArtifactCode({
    id,
    codeHtml,
    name,
    description,
    commitMessage,
    actorId = "system",
  }) {
    const row = await this.db.queryOne(
      "SELECT * FROM artifact_repos WHERE id = ?",
      [id],
    );
    if (!row) throw new Error(`Artifact ${id} not found`);

    const nextHtml = codeHtml !== undefined ? String(codeHtml) : row.code_html;
    const nextName = name !== undefined ? String(name).trim() : row.name;
    const nextDesc =
      description !== undefined ? String(description) : row.description;
    const now = new Date().toISOString();

    this.ensureGitRepo(row.repo_dir);
    fs.writeFileSync(path.join(row.repo_dir, "index.html"), nextHtml, "utf8");

    let commitHash = "local";
    try {
      runGit(row.repo_dir, ["add", "index.html"]);
      runGit(row.repo_dir, [
        "-c",
        `user.name=${actorId}`,
        "-c",
        "user.email=artifacts@bolster.ai",
        "commit",
        "--allow-empty",
        "-m",
        commitMessage || `update(${row.slug}): edit live artifact`,
      ]);
      commitHash = runGit(row.repo_dir, ["rev-parse", "--short", "HEAD"]);
    } catch {
      commitHash = "local";
    }

    await this.db.exec(
      `UPDATE artifact_repos SET name = ?, description = ?, code_html = ?, updated_at = ? WHERE id = ?`,
      [nextName, nextDesc, nextHtml, now, id],
    );

    if (this.broadcastEvent) {
      this.broadcastEvent("artifact_updated", { id, commitHash }, null);
    }

    return this.getArtifact(id);
  }

  async listArtifacts() {
    await this.ensureDefaultArtifacts();
    const rows = await this.db.queryAll(
      "SELECT * FROM artifact_repos ORDER BY updated_at DESC LIMIT 60",
    );
    const out = [];
    for (const r of rows) {
      const comments = await this.listComments(r.id);
      out.push({
        id: r.id,
        slug: r.slug,
        name: r.name,
        kind: r.kind,
        channelId: r.channel_id,
        repoDir: r.repo_dir,
        entryFile: r.entry_file,
        codeHtml: r.code_html,
        description: r.description,
        createdBy: r.created_by,
        commits: this.listCommits(r.repo_dir, 6),
        comments,
        updatedAt: r.updated_at,
        createdAt: r.created_at,
      });
    }
    return out;
  }

  async getArtifact(id) {
    const r = await this.db.queryOne(
      "SELECT * FROM artifact_repos WHERE id = ?",
      [id],
    );
    if (!r) return null;
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      kind: r.kind,
      channelId: r.channel_id,
      repoDir: r.repo_dir,
      entryFile: r.entry_file,
      codeHtml: r.code_html,
      description: r.description,
      createdBy: r.created_by,
      commits: this.listCommits(r.repo_dir, 12),
      comments: await this.listComments(r.id),
      updatedAt: r.updated_at,
      createdAt: r.created_at,
    };
  }

  async listComments(artifactId) {
    const rows = await this.db.queryAll(
      "SELECT * FROM artifact_comments WHERE artifact_id = ? ORDER BY created_at ASC",
      [artifactId],
    );
    return rows.map((c) => ({
      id: c.id,
      artifactId: c.artifact_id,
      authorId: c.author_id,
      authorName: c.author_name,
      body: c.body,
      xPct: c.x_pct,
      yPct: c.y_pct,
      resolved: Boolean(c.resolved),
      createdAt: c.created_at,
    }));
  }

  async addComment({
    artifactId,
    authorId,
    authorName,
    body,
    xPct = null,
    yPct = null,
  }) {
    const cleanBody = String(body || "").trim();
    if (!cleanBody) throw new Error("Comment body is required");
    const id = `acmt-${crypto.randomBytes(5).toString("hex")}`;
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO artifact_comments (id, artifact_id, author_id, author_name, body, x_pct, y_pct, resolved, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        id,
        artifactId,
        authorId || "system",
        authorName || authorId || "Teammate",
        cleanBody,
        xPct,
        yPct,
        now,
      ],
    );
    const comment = {
      id,
      artifactId,
      authorId: authorId || "system",
      authorName: authorName || authorId || "Teammate",
      body: cleanBody,
      xPct,
      yPct,
      resolved: false,
      createdAt: now,
    };
    if (this.broadcastEvent) {
      this.broadcastEvent("artifact_comment_added", comment, null);
    }
    return comment;
  }

  async toggleCommentResolved(commentId, resolved) {
    await this.db.exec(
      "UPDATE artifact_comments SET resolved = ? WHERE id = ?",
      [resolved ? 1 : 0, commentId],
    );
    return { id: commentId, resolved: Boolean(resolved) };
  }

  /**
   * Lists real Git worktrees in the active repository for multi-agent parallel branch execution.
   */
  listWorkspaceWorktrees() {
    const cwd = process.cwd();
    try {
      const raw = runGit(cwd, ["worktree", "list", "--porcelain"]);
      const entries = [];
      let current = {};
      for (const line of raw.split("\n")) {
        if (!line.trim()) {
          if (current.path) entries.push(current);
          current = {};
          continue;
        }
        if (line.startsWith("worktree ")) current.path = line.slice(9).trim();
        else if (line.startsWith("HEAD ")) current.head = line.slice(5, 13);
        else if (line.startsWith("branch "))
          current.branch = line.slice(7).replace(/^refs\/heads\//, "");
        else if (line === "detached") current.branch = "(detached)";
      }
      if (current.path) entries.push(current);
      return entries;
    } catch {
      return [];
    }
  }
}
