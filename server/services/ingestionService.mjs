import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
/** Without waiting on it, so a slow Git host does not stop HQ for everyone. */
const git = async (args, options = {}) =>
  (await run("git", args, { encoding: "utf8", ...options })).stdout.trim();

async function describeCheckout(cwd) {
  const branch = await git(["branch", "--show-current"], { cwd });
  const log = await git(["log", "-n", "5", "--pretty=format:%h|%an|%cr|%s"], {
    cwd,
  });
  const commits = log
    ? log.split("\n").map((line) => {
        const [hash, author, when, message] = line.split("|");
        return { hash, author, when, message };
      })
    : [];
  return { branch, commits };
}

/**
 * Git settings that send a header to one host only. They go through the
 * environment, because other programs can read a command's arguments, and Git's
 * own error messages repeat them. With a header redirects are off, because it would
 * follow one to a host the secret is not for. Without one they work as usual: some
 * hosts answer that way when an address lacks ".git" or a repository has moved.
 */
function gitWithHeader(url, header) {
  const settings = header
    ? [
        ["http.followRedirects", "false"],
        [`http.${url.origin}/.extraHeader`, header],
      ]
    : [];
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "https",
    GIT_CONFIG_COUNT: String(settings.length),
    ...Object.fromEntries(
      settings.flatMap(([key, value], i) => [
        [`GIT_CONFIG_KEY_${i}`, key],
        [`GIT_CONFIG_VALUE_${i}`, value],
      ]),
    ),
  };
}

function extractActionItems(text) {
  const lines = String(text || "").split(/\r?\n/);
  const items = [];
  for (const raw of lines) {
    const line = raw.trim();
    const m = line.match(
      /^(?:[-*]\s*\[\s*\]\s*|ACTION:\s*|TODO:\s*|Follow[- ]?up:\s*)(.+)$/i,
    );
    if (m?.[1]) {
      items.push(m[1].trim());
    }
  }
  return items.slice(0, 8);
}

/**
 * First-Class Ingestion & Platform Sync Service:
 * - Meetings (Zoom, Google Meet, Microsoft Teams) -> S3 blob + Brain markdown + Tasks
 * - Email Ingress (Google, Microsoft, Apple) -> S3 blob + Brain markdown + AI Auto-Tasks
 * - Git & VCS sync (zero-context Vault auth)
 * - Ad Platforms & Attribution sync (Meta, Google, TikTok)
 */
export class IngestionService {
  constructor({ db, vault, blobStore, brainCommit, broadcastEvent, dataRoot }) {
    this.db = db;
    this.vault = vault;
    this.blobStore = blobStore;
    this.brainCommit = brainCommit;
    this.broadcastEvent = broadcastEvent;
    this.reposRoot = path.join(dataRoot, "repos");
    fs.mkdirSync(this.reposRoot, { recursive: true });
  }

  async ingestMeeting({
    provider = "gmeet",
    title,
    transcript = "",
    recordingBase64 = "",
    recordingMimeType = "audio/webm",
    attendees = [],
    channelId = "q1-checkout-launch",
    brainRepoId = "company-brain",
    retentionPolicy = "never",
    actorId = "system",
  }) {
    const cleanTitle = String(title || "Team Meeting").trim();
    const slug = cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const nowIso = new Date().toISOString();

    // 1. Archive recording (or transcript artifact) in S3 / BlobStore
    const rawBuffer = recordingBase64
      ? Buffer.from(recordingBase64, "base64")
      : Buffer.from(
          transcript || `# ${cleanTitle}\nNo transcript attached.\n`,
          "utf8",
        );
    const blob = await this.blobStore.putBlob({
      filename: `${slug || "meeting"}_${Date.now()}.${recordingBase64 ? "webm" : "txt"}`,
      contentBuffer: rawBuffer,
      mimeType: recordingBase64
        ? recordingMimeType
        : "text/plain; charset=utf-8",
      category: "meeting",
      retentionPolicy,
      brainRepoId,
      channelId,
      uploadedBy: actorId,
      metadata: { provider, title: cleanTitle, attendees },
    });

    // 2. Commit structured Markdown meeting note with `brain-blob://` pointer into Federated Git Brain
    const relPath = `meetings/${nowIso.slice(0, 10)}-${slug || "meeting"}.md`;
    const md = [
      `# ${cleanTitle}`,
      "",
      `- **Provider:** ${provider}`,
      `- **Recorded at:** ${nowIso}`,
      `- **Channel:** #${channelId}`,
      `- **Attendees:** ${Array.isArray(attendees) ? attendees.join(", ") : String(attendees || "Team")}`,
      `- **Archive Blob:** \`${blob.blobUri}\` (${blob.storageBackend}, retention: ${retentionPolicy})`,
      "",
      "## Transcript",
      "",
      transcript || "_Transcript pending processing._",
      "",
    ].join("\n");

    const committed = await this.brainCommit({
      repoId: brainRepoId,
      relativePath: relPath,
      content: md,
      commitMessage: `meeting(${provider}): ${cleanTitle}`,
      author: actorId,
    });

    // 3. Extract action items into real relational Tasks
    const actionItems = extractActionItems(transcript);
    const createdTasks = [];
    for (const item of actionItems) {
      const taskId = `TSK-${Math.floor(200 + Math.random() * 8000)}`;
      const task = {
        id: taskId,
        title: item,
        assigneeId:
          actorId === "system" || actorId === "webhook" ? "sarah" : actorId,
        channelId,
        due: "Today",
        status: "todo",
        source: "meeting",
      };
      await this.db.upsertTask(task);
      createdTasks.push(task);
    }

    // 4. Post summary message in target channel + live SSE
    const msg = {
      id: `m-mtg-${crypto.randomBytes(5).toString("hex")}`,
      author: "@coo",
      badge: "Agent",
      isAgent: true,
      time: new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      }),
      text: `Archived ${provider} meeting "${cleanTitle}" -> ${blob.blobUri} and committed ${relPath} (${committed.commit.slice(0, 7)}).${
        createdTasks.length > 0
          ? ` Extracted ${createdTasks.length} action item(s) into channel tasks.`
          : ""
      }`,
      reactions: [],
      replies: [],
    };
    await this.db.insertMessage(channelId, msg);

    const eventId = `ing-${crypto.randomBytes(6).toString("hex")}`;
    await this.db.exec(
      `INSERT INTO ingestion_events
       (id, kind, provider, title, blob_id, brain_repo_id, brain_path, channel_id, tasks_created, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eventId,
        "meeting",
        provider,
        cleanTitle,
        blob.id,
        brainRepoId,
        relPath,
        channelId,
        createdTasks.length,
        "ingested",
        nowIso,
      ],
    );

    if (this.broadcastEvent) {
      this.broadcastEvent(
        "message_created",
        { threadKey: channelId, message: msg },
        null,
      );
      this.broadcastEvent(
        "ingestion_completed",
        { eventId, kind: "meeting", title: cleanTitle, blobUri: blob.blobUri },
        null,
      );
    }

    return {
      eventId,
      blob,
      brainPath: relPath,
      commit: committed.commit,
      tasksCreated: createdTasks,
      message: msg,
    };
  }

  async ingestEmail({
    provider = "google",
    from = "",
    to = "",
    subject = "Untitled email",
    body = "",
    recipientUserId = "sarah",
    channelId = "engineering",
    brainRepoId = "company-brain",
    autoCreateTasks = true,
    retentionPolicy = "never",
  }) {
    const cleanSubject = String(subject || "Email message").trim();
    const nowIso = new Date().toISOString();
    const slug = cleanSubject
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);

    const rawRfc822 = `From: ${from}\nTo: ${to}\nSubject: ${cleanSubject}\nDate: ${nowIso}\n\n${body}\n`;
    const blob = await this.blobStore.putBlob({
      filename: `${slug || "email"}_${Date.now()}.eml`,
      contentBuffer: Buffer.from(rawRfc822, "utf8"),
      mimeType: "message/rfc822",
      category: "email",
      retentionPolicy,
      brainRepoId,
      channelId,
      uploadedBy: recipientUserId,
      metadata: { provider, from, to, subject: cleanSubject },
    });

    const relPath = `emails/${nowIso.slice(0, 10)}-${slug || "email"}.md`;
    const md = [
      `# ${cleanSubject}`,
      "",
      `- **Provider:** ${provider}`,
      `- **From:** ${from || "unknown"}`,
      `- **To:** ${to || recipientUserId}`,
      `- **Received:** ${nowIso}`,
      `- **Raw Email Blob:** \`${blob.blobUri}\` (${blob.storageBackend})`,
      "",
      "## Body",
      "",
      body,
      "",
    ].join("\n");

    const committed = await this.brainCommit({
      repoId: brainRepoId,
      relativePath: relPath,
      content: md,
      commitMessage: `email(${provider}): ${cleanSubject}`,
      author: "email-monitor",
    });

    const createdTasks = [];
    if (autoCreateTasks) {
      const extracted = extractActionItems(body);
      const candidates =
        extracted.length > 0
          ? extracted
          : /urgent|please|review|approve|invoice|follow up|action/i.test(
                `${cleanSubject} ${body}`,
              )
            ? [`Email follow-up: ${cleanSubject}`]
            : [];
      for (const title of candidates) {
        const task = {
          id: `TSK-${Math.floor(200 + Math.random() * 8000)}`,
          title,
          assigneeId: recipientUserId,
          channelId,
          due: "Today",
          status: "todo",
          source: "email",
        };
        await this.db.upsertTask(task);
        createdTasks.push(task);
      }
    }

    const eventId = `ing-${crypto.randomBytes(6).toString("hex")}`;
    await this.db.exec(
      `INSERT INTO ingestion_events
       (id, kind, provider, title, blob_id, brain_repo_id, brain_path, channel_id, tasks_created, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eventId,
        "email",
        provider,
        cleanSubject,
        blob.id,
        brainRepoId,
        relPath,
        channelId,
        createdTasks.length,
        "ingested",
        nowIso,
      ],
    );

    if (this.broadcastEvent) {
      this.broadcastEvent(
        "ingestion_completed",
        {
          eventId,
          kind: "email",
          title: cleanSubject,
          blobUri: blob.blobUri,
          tasksCreated: createdTasks.length,
        },
        null,
      );
    }

    return {
      eventId,
      blob,
      brainPath: relPath,
      commit: committed.commit,
      tasksCreated: createdTasks,
    };
  }

  /**
   * Real local / remote Git repo sync & inspection (never leaks Vault PATs into args/logs).
   *
   * Only over https, and a secret only goes to the hosts it was entered for. Any
   * address and any secret used to be accepted, so whoever was signed in could
   * have one sent to a server of their own.
   */
  async syncGitRepo({ repoId, remoteUrl, vaultHandle }, actorId = "system") {
    const safeId = String(repoId || "workspace")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(0, 80);
    const localDir = path.join(this.reposRoot, safeId);

    // If no remote URL provided, inspect the current workspace git repo cleanly
    if (!remoteUrl)
      return {
        synced: true,
        repoId: safeId,
        ...(await describeCheckout(process.cwd())),
        mode: "local",
      };

    const url = URL.canParse(String(remoteUrl))
      ? new URL(String(remoteUrl))
      : null;
    if (url?.protocol !== "https:" || url.username || url.password)
      throw new Error(
        "Give the repository's https address, without a password",
      );
    let header = null;
    if (vaultHandle) {
      const { secret } = await this.vault.secretFor(
        vaultHandle,
        url.href,
        actorId,
      );
      header = `Authorization: Basic ${Buffer.from(`x-access-token:${secret}`).toString("base64")}`;
    }

    const options = { env: gitWithHeader(url, header), timeout: 30_000 };
    try {
      // Named again when pulling: the folder may hold a checkout from elsewhere.
      if (fs.existsSync(path.join(localDir, ".git")))
        await git(["pull", "--ff-only", "--", url.href], {
          ...options,
          cwd: localDir,
        });
      else
        await git(
          ["clone", "--depth", "20", "--", url.href, localDir],
          options,
        );
    } catch (err) {
      // Git's own words name folders on this server, so they stay here.
      console.error("[git]", header ? err.code : err.message);
      throw new Error(
        `Git could not get that repository. Check its address${header ? ", which may have to end in .git, and its key" : ""}`,
      );
    }
    return {
      synced: true,
      repoId: safeId,
      ...(await describeCheckout(localDir)),
      localDir,
      mode: "remote",
    };
  }

  /**
   * Ad Platforms conversion sync & experiment upsert.
   */
  async recordAdExperiment({
    id,
    name,
    platform = "Meta Ads",
    status = "Testing",
    cpa = "$0.00",
    roas = "0.0x",
    confidence = "0%",
    lift = "0%",
  }) {
    const cleanId = id || `ad-${crypto.randomBytes(4).toString("hex")}`;
    await this.db.exec(
      `INSERT INTO ad_tests (id, name, platform, status, cpa, roas, confidence, lift)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         platform = excluded.platform,
         status = excluded.status,
         cpa = excluded.cpa,
         roas = excluded.roas,
         confidence = excluded.confidence,
         lift = excluded.lift`,
      [cleanId, name, platform, status, cpa, roas, confidence, lift],
    );
    return { id: cleanId, name, platform, status, cpa, roas, confidence, lift };
  }

  async listEvents(limit = 40) {
    const rows = await this.db.queryAll(
      "SELECT * FROM ingestion_events ORDER BY created_at DESC LIMIT ?",
      [Math.min(Math.max(Number(limit) || 40, 1), 100)],
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      provider: r.provider,
      title: r.title,
      blobId: r.blob_id,
      blobUri: r.blob_id ? `brain-blob://${r.blob_id}` : null,
      brainRepoId: r.brain_repo_id,
      brainPath: r.brain_path,
      channelId: r.channel_id,
      tasksCreated: r.tasks_created,
      status: r.status,
      createdAt: r.created_at,
    }));
  }
}
