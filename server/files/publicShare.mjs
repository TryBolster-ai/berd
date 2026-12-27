import crypto from "node:crypto";

const GUEST_COOKIE = "bolster_guest";
const GUEST_TTL_MS = 7 * 24 * 3600 * 1000;

export function deriveGuestSecret(seed) {
  return crypto.createHash("sha256").update(String(seed)).digest("hex");
}

function sign(payloadB64, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
}

/** Creates an HttpOnly signed cookie proving an external viewer signed in with Google. */
export function createGuestCookieHeader(guest, secret, isHttps) {
  const payload = Buffer.from(
    JSON.stringify({
      email: guest.email,
      name: guest.name,
      exp: Date.now() + GUEST_TTL_MS,
    }),
  ).toString("base64url");
  const sig = sign(payload, secret);
  const parts = [
    `${GUEST_COOKIE}=${payload}.${sig}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(GUEST_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

/** Verifies the guest cookie from a request, or returns null. */
export function readGuestCookie(req, secret) {
  const raw = String(req.headers?.cookie || "");
  const match = raw.match(/(?:^|;\s*)bolster_guest=([^;]+)/);
  if (!match) return null;
  const [payload, sig] = match[1].split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data?.email || !data?.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Frame-Options": "SAMEORIGIN",
  });
  res.end(html);
}

function renderGatePage({ title, token }) {
  const loginUrl = `/api/v1/auth/google/start?mode=guest&returnTo=${encodeURIComponent(`/share/${token}`)}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sign in to view ${esc(title)} — Bolster HQ</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#141416;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    .card{width:min(420px,90vw);padding:32px;border-radius:16px;background:#1c1c20;border:1px solid #2c2c32;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.45)}
    .mark{width:40px;height:40px;border-radius:10px;background:#e9f518;color:#111;display:inline-grid;place-items:center;font-weight:700;font-size:20px;margin-bottom:16px}
    h1{margin:0 0 8px;font-size:19px;font-weight:600}
    p{margin:0 0 24px;font-size:13px;color:#a0a0aa;line-height:1.5}
    a.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:12px 16px;border-radius:10px;background:#e9f518;color:#111;text-decoration:none;font-weight:600;font-size:14px;box-sizing:border-box}
    a.btn:hover{filter:brightness(1.05)}
  </style>
</head>
<body>
  <div class="card">
    <div class="mark">B</div>
    <h1>${esc(title)}</h1>
    <p>Sign in with any Google account to view this shared file from Bolster HQ.</p>
    <a class="btn" href="${esc(loginUrl)}">Continue with Google</a>
  </div>
</body>
</html>`;
}

function renderNotFoundPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Link not available — Bolster HQ</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#141416;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    .card{width:min(400px,90vw);padding:32px;border-radius:16px;background:#1c1c20;border:1px solid #2c2c32;text-align:center}
    h1{margin:0 0 8px;font-size:18px;font-weight:600}
    p{margin:0;font-size:13px;color:#a0a0aa}
  </style>
</head>
<body>
  <div class="card">
    <h1>This link is no longer active</h1>
    <p>Ask the owner to share it again from Bolster HQ.</p>
  </div>
</body>
</html>`;
}

function renderViewerPage({ file, token, viewerLabel, textBody, children }) {
  const title = file.title || "Untitled";
  const contentUrl = `/api/v1/share/${encodeURIComponent(token)}/content`;
  const downloadUrl = `${contentUrl}?download=1`;
  let bodyHtml = "";

  if (file.kind === "folder") {
    const rows = (children || [])
      .map(
        (
          c,
        ) => `<a class="row" href="/api/v1/share/${encodeURIComponent(token)}/content/${encodeURIComponent(c.id)}?download=1">
          <span class="name">${esc(c.title || "Untitled")}</span>
          <span class="meta">${esc(c.kind)} · ${formatBytes(c.size_bytes)}</span>
        </a>`,
      )
      .join("");
    bodyHtml = `<div class="doc">${rows || `<p class="muted">This folder is empty.</p>`}</div>`;
  } else if (file.kind === "image") {
    bodyHtml = `<div class="media"><img src="${esc(contentUrl)}" alt="${esc(title)}" /></div>`;
  } else if (file.kind === "pdf") {
    bodyHtml = `<iframe class="frame" src="${esc(contentUrl)}" title="${esc(title)}"></iframe>`;
  } else if (file.kind === "video") {
    bodyHtml = `<div class="media"><video controls src="${esc(contentUrl)}"></video></div>`;
  } else if (file.kind === "audio") {
    bodyHtml = `<div class="media"><audio controls src="${esc(contentUrl)}"></audio></div>`;
  } else if (textBody != null) {
    bodyHtml = `<article class="doc"><pre class="text">${esc(textBody)}</pre></article>`;
  } else {
    bodyHtml = `<div class="doc center">
      <p class="muted">${esc(file.mime || file.kind)} · ${formatBytes(file.size_bytes)}</p>
      <a class="dl" href="${esc(downloadUrl)}">Download ${esc(title)}</a>
    </div>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(title)} — Bolster HQ</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:#141416;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    header{height:52px;padding:0 16px;display:flex;align-items:center;gap:12px;background:#1c1c20;border-bottom:1px solid #2c2c32;flex-shrink:0}
    .mark{width:28px;height:28px;border-radius:7px;background:#e9f518;color:#111;display:grid;place-items:center;font-weight:700;font-size:14px;flex-shrink:0}
    .title{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .right{margin-left:auto;display:flex;align-items:center;gap:10px}
    .badge{font-size:11px;padding:4px 10px;border-radius:999px;background:#27272d;color:#b4b4be}
    .dl{display:inline-flex;align-items:center;padding:6px 12px;border-radius:8px;background:#e9f518;color:#111;text-decoration:none;font-size:12px;font-weight:600}
    main{flex:1;display:flex;flex-direction:column;min-height:0}
    .frame{flex:1;width:100%;border:0;min-height:calc(100vh - 52px);background:#fff}
    .media{flex:1;display:grid;place-items:center;padding:24px}
    .media img,.media video{max-width:100%;max-height:calc(100vh - 100px);border-radius:10px}
    .doc{width:min(840px,92vw);margin:32px auto;padding:28px;border-radius:14px;background:#1c1c20;border:1px solid #2c2c32}
    .text{margin:0;white-space:pre-wrap;word-break:break-word;font:14px/1.65 ui-sans-serif,system-ui,sans-serif;color:#ececf0}
    .center{text-align:center}
    .muted{color:#9a9aa6;font-size:13px;margin:0 0 16px}
    .row{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:8px;text-decoration:none;color:#f5f5f7}
    .row:hover{background:#27272d}
    .meta{font-size:12px;color:#9a9aa6}
  </style>
</head>
<body>
  <header>
    <div class="mark">B</div>
    <div class="title">${esc(title)}</div>
    <div class="right">
      <span class="badge">${esc(viewerLabel)}</span>
      ${file.kind !== "folder" ? `<a class="dl" href="${esc(downloadUrl)}">Download</a>` : ""}
    </div>
  </header>
  <main>${bodyHtml}</main>
</body>
</html>`;
}

/** Handles unauthenticated/guest Google-Drive-style share links:
    - GET /share/:token
    - GET /api/v1/share/:token/content[/:childId] */
export async function handlePublicShareRoute({
  req,
  res,
  pathname,
  url,
  db,
  blobStore,
  getBolsterUserId,
  guestSecret,
}) {
  if (req.method !== "GET") return false;
  const pageMatch = pathname.match(/^\/share\/([^/]+)$/);
  const contentMatch = pathname.match(
    /^\/api\/v1\/share\/([^/]+)\/content(?:\/([^/]+))?$/,
  );
  if (!pageMatch && !contentMatch) return false;

  const token = decodeURIComponent((pageMatch || contentMatch)[1]);
  const file = await db.queryOne(
    "SELECT * FROM hq_files WHERE public_link_token = ? AND public_link_mode IS NOT NULL AND trashed_at IS NULL",
    [token],
  );
  if (!file) {
    if (pageMatch) sendHtml(res, 404, renderNotFoundPage());
    else {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Link not found" }));
    }
    return true;
  }

  const bolsterUserId = await getBolsterUserId();
  const guest = readGuestCookie(req, guestSecret);
  const authorized =
    file.public_link_mode === "public" ||
    Boolean(bolsterUserId) ||
    Boolean(guest);

  if (!authorized) {
    if (pageMatch) {
      sendHtml(
        res,
        200,
        renderGatePage({ title: file.title || "Shared file", token }),
      );
    } else {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Sign in with Google required" }));
    }
    return true;
  }

  const viewerLabel =
    file.public_link_mode === "public"
      ? "Public link"
      : guest
        ? `Signed in as ${guest.email}`
        : "Bolster HQ member";

  if (pageMatch) {
    let textBody = null;
    let children = null;
    if (file.kind === "folder") {
      children = await db.queryAll(
        "SELECT id, title, kind, size_bytes FROM hq_files WHERE parent_id = ? AND trashed_at IS NULL ORDER BY position, title",
        [file.id],
      );
    } else if (file.kind === "page" || file.kind === "text") {
      const row = await db.queryOne(
        "SELECT body FROM hq_file_text WHERE file_id = ?",
        [file.id],
      );
      if (row?.body) textBody = row.body;
    }
    sendHtml(
      res,
      200,
      renderViewerPage({ file, token, viewerLabel, textBody, children }),
    );
    return true;
  }

  // Content stream
  let target = file;
  if (contentMatch[2]) {
    const childId = decodeURIComponent(contentMatch[2]);
    if (file.kind !== "folder") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
      return true;
    }
    const child = await db.queryOne(
      "SELECT * FROM hq_files WHERE id = ? AND parent_id = ? AND trashed_at IS NULL",
      [childId, file.id],
    );
    if (!child) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "File not found" }));
      return true;
    }
    target = child;
  }

  const wantDownload = url.searchParams.get("download") === "1";
  const safeName = String(target.title || "file").replace(/["\r\n]/g, "_");
  const version = target.version_id
    ? await db.queryOne("SELECT * FROM hq_file_versions WHERE id = ?", [
        target.version_id,
      ])
    : null;

  if (version?.blob_id && blobStore) {
    const blob = await blobStore.getBlob(version.blob_id);
    const data = blob?.data;
    if (data) {
      const mime = target.mime || "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": mime,
        "Content-Length": String(data.length),
        "Content-Disposition": `${wantDownload ? "attachment" : "inline"}; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=60",
      });
      res.end(data);
      return true;
    }
  }

  // Fallback for HQ text/pages without a binary blob
  const textRow = await db.queryOne(
    "SELECT body FROM hq_file_text WHERE file_id = ?",
    [target.id],
  );
  if (textRow?.body != null) {
    const buf = Buffer.from(String(textRow.body), "utf8");
    res.writeHead(200, {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": String(buf.length),
      "Content-Disposition": `${wantDownload ? "attachment" : "inline"}; filename="${safeName}.txt"`,
      "X-Content-Type-Options": "nosniff",
    });
    res.end(buf);
    return true;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "No content available" }));
  return true;
}
