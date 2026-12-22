import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PROVIDER_DEFAULT_DOMAINS = {
  anthropic: ["api.anthropic.com"],
  openai: ["api.openai.com"],
  google: ["generativelanguage.googleapis.com", "www.googleapis.com"],
  elevenlabs: ["api.elevenlabs.io"],
  seedance: ["api.seedance.ai", "ark.cn-beijing.volces.com"],
  github: ["api.github.com", "github.com"],
  gitlab: ["gitlab.com"],
  zoom: ["api.zoom.us"],
  meta_ads: ["graph.facebook.com"],
  google_ads: ["googleads.googleapis.com"],
  tiktok_ads: ["business-api.tiktok.com"],
  stripe: ["api.stripe.com"],
  aws_s3: ["amazonaws.com", "r2.cloudflarestorage.com"],
};

function normalizeHandle(raw) {
  const clean = String(raw || "").trim();
  if (!clean) throw new Error("Vault handle is required");
  const prefixed = clean.startsWith("vault://") ? clean : `vault://${clean}`;
  if (!/^vault:\/\/[a-zA-Z0-9._/-]{2,96}$/.test(prefixed)) {
    throw new Error(
      "Vault handle must match vault://<name> (letters, numbers, ., _, -, /)",
    );
  }
  return prefixed;
}

function loadOrCreateMasterKey(dataRoot) {
  const envHex = (process.env.BOLSTER_VAULT_MASTER_KEY || "").trim();
  if (envHex) {
    const buf = Buffer.from(envHex, "hex");
    if (buf.length === 32) return buf;
    return crypto.createHash("sha256").update(envHex).digest();
  }
  fs.mkdirSync(dataRoot, { recursive: true });
  const keyFile = path.join(dataRoot, ".vault.key");
  if (fs.existsSync(keyFile)) {
    const hex = fs.readFileSync(keyFile, "utf8").trim();
    const buf = Buffer.from(hex, "hex");
    if (buf.length === 32) return buf;
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, fresh.toString("hex"), { mode: 0o600 });
  return fresh;
}

function hostMatchesDomain(hostname, allowed) {
  const host = hostname.toLowerCase();
  const pattern = String(allowed || "")
    .trim()
    .toLowerCase()
    .replace(/^\*\./, "");
  if (!pattern) return false;
  return host === pattern || host.endsWith(`.${pattern}`);
}

function redactSecret(text, secret) {
  if (!text || !secret || secret.length < 6) return text;
  return text.split(secret).join("[REDACTED_VAULT_SECRET]");
}

/**
 * Zero-Context AES-256-GCM Credential Vault & Domain-Allowlisted HTTP Proxy.
 *
 * Raw secrets are encrypted at rest in `vault_secrets` and NEVER returned by any
 * read API or placed into LLM/agent context windows.
 */
export class VaultService {
  constructor(db, dataRoot) {
    this.db = db;
    this.masterKey = loadOrCreateMasterKey(dataRoot);
    this.changeListeners = new Set();
  }

  /** Runs `listener` after any secret is saved or removed. Returns a way to stop. */
  onChange(listener) {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  announceChange() {
    for (const listener of this.changeListeners) listener();
  }

  encrypt(plaintext) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.masterKey, iv);
    const enc = Buffer.concat([
      cipher.update(String(plaintext), "utf8"),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return {
      ivB64: iv.toString("base64"),
      authTagB64: tag.toString("base64"),
      ciphertextB64: enc.toString("base64"),
    };
  }

  decrypt(row) {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      this.masterKey,
      Buffer.from(row.iv_b64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(row.auth_tag_b64, "base64"));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(row.ciphertext_b64, "base64")),
      decipher.final(),
    ]);
    return dec.toString("utf8");
  }

  async logAudit({
    handle,
    actorId,
    action,
    targetUrl = "",
    statusCode = null,
    detail = "",
  }) {
    await this.db.exec(
      `INSERT INTO vault_audit_log (id, handle, actor_id, action, target_url, status_code, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `va-${crypto.randomBytes(6).toString("hex")}`,
        handle,
        actorId || "system",
        action,
        targetUrl,
        statusCode,
        detail,
        new Date().toISOString(),
      ],
    );
  }

  async setSecret({
    handle,
    label,
    provider = "custom",
    scope = "workspace",
    injectMode = "bearer",
    headerName = "Authorization",
    allowedDomains,
    secretValue,
    actorId = "system",
  }) {
    const normHandle = normalizeHandle(handle);
    if (!secretValue || typeof secretValue !== "string") {
      throw new Error("secretValue is required");
    }
    const domains =
      Array.isArray(allowedDomains) && allowedDomains.length > 0
        ? allowedDomains.map((d) => String(d).trim()).filter(Boolean)
        : PROVIDER_DEFAULT_DOMAINS[provider] || [];

    const enc = this.encrypt(secretValue.trim());
    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO vault_secrets
       (handle, label, provider, scope, inject_mode, header_name, allowed_domains_json, iv_b64, auth_tag_b64, ciphertext_b64, rotated_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(handle) DO UPDATE SET
         label = excluded.label,
         provider = excluded.provider,
         scope = excluded.scope,
         inject_mode = excluded.inject_mode,
         header_name = excluded.header_name,
         allowed_domains_json = excluded.allowed_domains_json,
         iv_b64 = excluded.iv_b64,
         auth_tag_b64 = excluded.auth_tag_b64,
         ciphertext_b64 = excluded.ciphertext_b64,
         rotated_at = excluded.rotated_at`,
      [
        normHandle,
        label || normHandle.replace(/^vault:\/\//, ""),
        provider,
        scope,
        injectMode,
        headerName || "Authorization",
        JSON.stringify(domains),
        enc.ivB64,
        enc.authTagB64,
        enc.ciphertextB64,
        now,
        actorId,
        now,
      ],
    );
    await this.logAudit({
      handle: normHandle,
      actorId,
      action: "set_secret",
      detail: `Encrypted AES-256-GCM (${provider}, domains: ${domains.join(", ") || "none"})`,
    });
    this.announceChange();
    return {
      handle: normHandle,
      label: label || normHandle.replace(/^vault:\/\//, ""),
      provider,
      scope,
      injectMode,
      headerName: headerName || "Authorization",
      allowedDomains: domains,
      rotatedAt: now,
      configured: true,
    };
  }

  async listSecrets() {
    const rows = await this.db.queryAll(
      `SELECT handle, label, provider, scope, inject_mode, header_name, allowed_domains_json, rotated_at, created_by, created_at
       FROM vault_secrets ORDER BY handle ASC`,
    );
    return rows.map((r) => ({
      handle: r.handle,
      label: r.label,
      provider: r.provider,
      scope: r.scope,
      injectMode: r.inject_mode,
      headerName: r.header_name,
      allowedDomains: JSON.parse(r.allowed_domains_json || "[]"),
      rotatedAt: r.rotated_at,
      createdBy: r.created_by,
      createdAt: r.created_at,
      configured: true,
    }));
  }

  async deleteSecret(handle, actorId = "system") {
    const normHandle = normalizeHandle(handle);
    await this.db.exec("DELETE FROM vault_secrets WHERE handle = ?", [
      normHandle,
    ]);
    await this.logAudit({
      handle: normHandle,
      actorId,
      action: "delete_secret",
      detail: "Secret removed from Vault",
    });
    this.announceChange();
  }

  /**
   * Server-internal helper ONLY. Never return this value over HTTP.
   */
  async getDecryptedSecretInternal(handle) {
    const normHandle = normalizeHandle(handle);
    const row = await this.db.queryOne(
      "SELECT * FROM vault_secrets WHERE handle = ?",
      [normHandle],
    );
    if (!row) return null;
    return {
      handle: row.handle,
      provider: row.provider,
      scope: row.scope,
      injectMode: row.inject_mode,
      headerName: row.header_name,
      allowedDomains: JSON.parse(row.allowed_domains_json || "[]"),
      secret: this.decrypt(row),
    };
  }

  async findSecretByProviderInternal(provider) {
    const row = await this.db.queryOne(
      "SELECT * FROM vault_secrets WHERE provider = ? ORDER BY rotated_at DESC LIMIT 1",
      [provider],
    );
    if (!row) return null;
    return {
      handle: row.handle,
      provider: row.provider,
      injectMode: row.inject_mode,
      headerName: row.header_name,
      allowedDomains: JSON.parse(row.allowed_domains_json || "[]"),
      secret: this.decrypt(row),
    };
  }

  /**
   * Zero-Context HTTP Proxy: injects decrypted secret server-side into an allowlisted outbound API request.
   */
  async proxyRequest({
    handle,
    url,
    method = "GET",
    headers = {},
    body,
    actorId = "system",
  }) {
    const entry = await this.getDecryptedSecretInternal(handle);
    if (!entry) {
      throw new Error(`Vault secret ${handle} is not configured`);
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("Invalid proxy target URL");
    }

    const isLocalLoopback =
      parsedUrl.protocol === "http:" &&
      (parsedUrl.hostname === "127.0.0.1" ||
        parsedUrl.hostname === "localhost");
    if (parsedUrl.protocol !== "https:" && !isLocalLoopback) {
      throw new Error("Vault proxy only permits HTTPS target URLs");
    }

    const allowed = entry.allowedDomains || [];
    if (
      !isLocalLoopback &&
      (allowed.length === 0 ||
        !allowed.some((d) => hostMatchesDomain(parsedUrl.hostname, d)))
    ) {
      await this.logAudit({
        handle: entry.handle,
        actorId,
        action: "proxy_blocked",
        targetUrl: parsedUrl.origin + parsedUrl.pathname,
        statusCode: 403,
        detail: `Hostname ${parsedUrl.hostname} is not in allowedDomains [${allowed.join(", ")}]`,
      });
      throw new Error(
        `Domain ${parsedUrl.hostname} is not allowlisted for ${entry.handle}`,
      );
    }

    const outboundHeaders = { ...headers };
    if (entry.injectMode === "bearer") {
      outboundHeaders[entry.headerName || "Authorization"] =
        `Bearer ${entry.secret}`;
    } else if (entry.injectMode === "header") {
      outboundHeaders[entry.headerName || "x-api-key"] = entry.secret;
    } else if (entry.injectMode === "basic") {
      outboundHeaders.Authorization = `Basic ${Buffer.from(entry.secret).toString("base64")}`;
    } else if (entry.injectMode === "query") {
      parsedUrl.searchParams.set(entry.headerName || "key", entry.secret);
    }

    const res = await fetch(parsedUrl.toString(), {
      method: String(method || "GET").toUpperCase(),
      headers: outboundHeaders,
      body:
        body === undefined || body === null
          ? undefined
          : typeof body === "string"
            ? body
            : JSON.stringify(body),
    });

    const rawText = await res.text();
    const safeText = redactSecret(rawText, entry.secret);

    await this.logAudit({
      handle: entry.handle,
      actorId,
      action: "proxy_request",
      targetUrl: `${parsedUrl.origin}${parsedUrl.pathname}`,
      statusCode: res.status,
      detail: `${method.toUpperCase()} -> ${res.status}`,
    });

    // Update matching workspace vault_handle last_used timestamp if present
    await this.db.exec(
      "UPDATE vault_handles SET last_used = ? WHERE handle = ?",
      ["just now", entry.handle],
    );

    let parsedBody = safeText;
    try {
      parsedBody = JSON.parse(safeText);
    } catch {
      // Keep text response
    }

    return {
      ok: res.ok,
      status: res.status,
      handle: entry.handle,
      body: parsedBody,
    };
  }

  async getAuditLog(limit = 40) {
    const rows = await this.db.queryAll(
      `SELECT id, handle, actor_id, action, target_url, status_code, detail, created_at
       FROM vault_audit_log ORDER BY created_at DESC LIMIT ?`,
      [Math.min(Math.max(Number(limit) || 40, 1), 200)],
    );
    return rows.map((r) => ({
      id: r.id,
      handle: r.handle,
      actorId: r.actor_id,
      action: r.action,
      targetUrl: r.target_url,
      statusCode: r.status_code,
      detail: r.detail,
      createdAt: r.created_at,
    }));
  }
}
