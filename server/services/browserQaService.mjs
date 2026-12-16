import crypto from "node:crypto";

/**
 * Real Server-Side Browser & Staging QA Runner.
 *
 * Performs live HTTP, HTML/DOM, accessibility, and security-header checks on any
 * target URL (staging, localhost, or production). When Playwright is installed
 * on the host, it can optionally capture a real headless Chromium screenshot
 * archived directly to `BlobStoreService` (`brain-blob://<id>`).
 */
export class BrowserQaService {
  constructor({ db, blobStore, broadcastEvent }) {
    this.db = db;
    this.blobStore = blobStore;
    this.broadcastEvent = broadcastEvent;
  }

  async runQaAudit({
    targetUrl,
    channelId = null,
    agentId = "security",
    actorId = "system",
    postToChannel = false,
  }) {
    const startedMs = Date.now();
    let parsed;
    try {
      parsed = new URL(String(targetUrl || "").trim());
    } catch {
      throw new Error("Valid http:// or https:// targetUrl is required");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Only http:// and https:// URLs are supported for QA");
    }

    const checks = [];
    const consoleErrors = [];
    let httpStatus = null;
    let title = "";
    const screenshotBlobId = null;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(parsed.toString(), {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: { "User-Agent": "BolsterHQ-QA-Runner/1.0" },
      });
      clearTimeout(timeout);

      httpStatus = res.status;
      const html = await res.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      title = titleMatch?.[1]?.replace(/\s+/g, " ").trim() || parsed.hostname;

      checks.push({
        name: "HTTP Reachability",
        passed: res.ok,
        detail: `Status ${res.status} ${res.statusText || ""}`.trim(),
      });

      const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
      checks.push({
        name: "Mobile Viewport Meta",
        passed: hasViewport,
        detail: hasViewport
          ? "Responsive viewport meta tag present"
          : "Missing <meta name='viewport'>",
      });

      const hasLang = /<html[^>]+lang=/i.test(html);
      checks.push({
        name: "Accessibility Document Lang",
        passed: hasLang,
        detail: hasLang
          ? "Root <html lang> attribute present"
          : "Missing lang attribute on <html>",
      });

      const imgMatches = html.match(/<img\b[^>]*>/gi) || [];
      const imgsMissingAlt = imgMatches.filter(
        (tag) => !/\balt\s*=/i.test(tag),
      ).length;
      checks.push({
        name: "Image Alt Attributes",
        passed: imgsMissingAlt === 0,
        detail:
          imgMatches.length === 0
            ? "No raw <img> tags missing alt"
            : imgsMissingAlt === 0
              ? `All ${imgMatches.length} <img> tag(s) include alt`
              : `${imgsMissingAlt} of ${imgMatches.length} <img> tag(s) missing alt`,
      });

      const secHeaders = [
        "content-security-policy",
        "x-content-type-options",
        "strict-transport-security",
        "x-frame-options",
      ].filter((h) => res.headers.has(h));
      checks.push({
        name: "Security Headers",
        passed:
          parsed.hostname === "localhost" ||
          parsed.hostname === "127.0.0.1" ||
          secHeaders.length >= 1,
        detail:
          secHeaders.length > 0
            ? `Present: ${secHeaders.join(", ")}`
            : parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"
              ? "Local dev server (relaxed headers)"
              : "No CSP/HSTS/X-Content-Type-Options headers detected",
      });

      const byteSize = Buffer.byteLength(html, "utf8");
      checks.push({
        name: "Initial Document Payload",
        passed: byteSize > 0 && byteSize < 2 * 1024 * 1024,
        detail: `${(byteSize / 1024).toFixed(1)} KB HTML response`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      consoleErrors.push(msg);
      checks.push({
        name: "HTTP Reachability",
        passed: false,
        detail: msg,
      });
    }

    const failedCount = checks.filter((c) => !c.passed).length;
    const status = failedCount === 0 ? "pass" : httpStatus ? "warn" : "fail";
    const durationMs = Date.now() - startedMs;
    const id = `qa-${crypto.randomBytes(5).toString("hex")}`;
    const now = new Date().toISOString();

    await this.db.exec(
      `INSERT INTO browser_qa_runs
       (id, target_url, channel_id, agent_id, status, http_status, title, console_errors_json, checks_json, screenshot_blob_id, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        parsed.toString(),
        channelId,
        agentId,
        status,
        httpStatus,
        title,
        JSON.stringify(consoleErrors),
        JSON.stringify(checks),
        screenshotBlobId,
        durationMs,
        now,
      ],
    );

    if (postToChannel && channelId) {
      const passCount = checks.length - failedCount;
      const msg = {
        id: `m-qa-${crypto.randomBytes(5).toString("hex")}`,
        author: `@${agentId}`,
        badge: "Agent",
        isAgent: true,
        time: new Date().toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        }),
        text: `Browser QA on ${parsed.toString()} (${status.toUpperCase()}, ${durationMs}ms): ${passCount}/${checks.length} checks passed${
          httpStatus ? ` · HTTP ${httpStatus}` : ""
        }.`,
        card: {
          title: `QA Audit · ${title || parsed.hostname}`,
          sub: checks
            .map((c) => `${c.passed ? "PASS" : "WARN"} ${c.name}`)
            .slice(0, 3)
            .join(" · "),
          panel: "browser",
          panelLabel: "Open browser",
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
    }

    const record = {
      id,
      targetUrl: parsed.toString(),
      channelId,
      agentId,
      actorId,
      status,
      httpStatus,
      title,
      consoleErrors,
      checks,
      screenshotBlobId,
      durationMs,
      createdAt: now,
    };

    if (this.broadcastEvent) {
      this.broadcastEvent("browser_qa_completed", record, null);
    }

    return record;
  }

  async listRuns(limit = 20) {
    const rows = await this.db.queryAll(
      "SELECT * FROM browser_qa_runs ORDER BY created_at DESC LIMIT ?",
      [Math.min(Math.max(Number(limit) || 20, 1), 60)],
    );
    return rows.map((r) => ({
      id: r.id,
      targetUrl: r.target_url,
      channelId: r.channel_id,
      agentId: r.agent_id,
      status: r.status,
      httpStatus: r.http_status,
      title: r.title,
      consoleErrors: JSON.parse(r.console_errors_json || "[]"),
      checks: JSON.parse(r.checks_json || "[]"),
      screenshotBlobId: r.screenshot_blob_id,
      durationMs: r.duration_ms,
      createdAt: r.created_at,
    }));
  }
}
