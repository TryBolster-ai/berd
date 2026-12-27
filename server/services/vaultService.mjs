import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { keyFetch } from "./keyFetch.mjs";
import { createRedactor } from "./redact.mjs";

const PROVIDER_DEFAULT_DOMAINS = {
  anthropic: ["api.anthropic.com", "console.anthropic.com"],
  openai: ["api.openai.com", "chatgpt.com", "auth.openai.com"],
  google: [
    "generativelanguage.googleapis.com",
    "www.googleapis.com",
    "cloudcode-pa.googleapis.com",
    "oauth2.googleapis.com",
  ],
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

/* Under amazonaws.com anyone can run a server of their own, so there it only ever
   means S3. Also for secrets saved with that domain before. */
const S3_HOST =
  /(^|\.)s3([.-](dualstack\.)?[a-z]{2}(-[a-z]+)+-\d)?\.amazonaws\.com$/;

function hostMatchesDomain(hostname, allowed) {
  const host = hostname.toLowerCase();
  const pattern = String(allowed || "")
    .trim()
    .toLowerCase()
    .replace(/^\*\./, "");
  if (!pattern) return false;
  if (pattern === "amazonaws.com") return S3_HOST.test(host);
  return host === pattern || host.endsWith(`.${pattern}`);
}

/** Whether a secret, as `listSecrets` gives it, may be sent to that host. */
export const mayGoTo = ({ allowedDomains }, hostname) =>
  allowedDomains.some((d) => hostMatchesDomain(hostname, d));

/**
 * Handles that belong to one part of HQ, which has its own rules about who may
 * enter and use them: a folder, or one name.
 *
 * Everything that takes a handle from a request refuses these. Each route used to
 * be trusted to check that itself, and Git sync did not: anyone signed in could
 * name another part's secret there and have it sent to an address of their own.
 */
export const VAULT_OWNERS = {
  mods: "mods/",
  workflows: "workflows/",
  accounts: "accounts/",
  databases: "databases/",
  googleSignIn: "google_oauth_client_secret",
};
const ownerOf = (handle) => {
  const name = handle.replace(/^vault:\/\//, "");
  return (
    Object.values(VAULT_OWNERS).find((owner) =>
      owner.endsWith("/") ? name.startsWith(owner) : name === owner,
    ) ?? null
  );
};

function refuse(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
}

/**
 * Zero-Context AES-256-GCM Credential Vault & Domain-Allowlisted HTTP Proxy.
 *
 * Raw secrets are encrypted at rest in `vault_secrets` and NEVER returned by any
 * read API or placed into LLM/agent context windows.
 *
 * `allowLoopback` lets a secret go to this machine over plain http, for working on
 * HQ. It is off where people sign in: there it reached HQ's own server from inside.
 */
export class VaultService {
  constructor(db, dataRoot, { allowLoopback = false } = {}) {
    this.db = db;
    this.allowLoopback = allowLoopback;
    this.masterKey = loadOrCreateMasterKey(dataRoot);
    this.changeListeners = new Set();
  }

  /** Runs `listener` after any secret is saved or removed. Returns a way to stop. */
  onChange(listener) {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /**
   * The vault for the part of HQ that owns a folder or name in it. It reaches
   * nothing else, and nothing else reaches it.
   */
  ownedBy(owner) {
    return {
      setSecret: (secret) => this.setSecret(secret, owner),
      listSecrets: () => this.listSecrets(owner),
      deleteSecret: (handle, actorId) =>
        this.deleteSecret(handle, actorId, owner),
      getDecryptedSecretInternal: (handle) =>
        this.getDecryptedSecretInternal(handle, owner),
      proxyRequest: (request) => this.proxyRequest(request, owner),
      requestWith: (entry, request) => this.requestWith(entry, request),
    };
  }

  /** The handle as it is stored, if `owner` may touch it. */
  handleFor(handle, owner) {
    const normHandle = normalizeHandle(handle);
    if (ownerOf(normHandle) !== owner)
      refuse("This key is set and used in its own place in HQ", 403);
    return normHandle;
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

  async setSecret(
    {
      handle,
      label,
      provider = "custom",
      scope = "workspace",
      injectMode = "bearer",
      headerName = "Authorization",
      allowedDomains,
      secretValue,
      actorId = "system",
    },
    owner = null,
  ) {
    const normHandle = this.handleFor(handle, owner);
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

  /** What a secret is for, or null when there is none with that handle. */
  async providerOf(handle) {
    const row = await this.db.queryOne(
      "SELECT provider FROM vault_secrets WHERE handle = ?",
      [this.handleFor(handle, null)],
    );
    return row?.provider ?? null;
  }

  async listSecrets(owner = null) {
    const rows = await this.db.queryAll(
      `SELECT handle, label, provider, scope, inject_mode, header_name, allowed_domains_json, rotated_at, created_by, created_at
       FROM vault_secrets ORDER BY handle ASC`,
    );
    const mine = rows.filter((r) => ownerOf(r.handle) === owner);
    return mine.map((r) => ({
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

  async deleteSecret(handle, actorId = "system", owner = null) {
    const normHandle = this.handleFor(handle, owner);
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

  /** Keeps a secret, but no longer as one of its provider. */
  async leaveProvider(handle, actorId = "system") {
    const normHandle = this.handleFor(handle, null);
    await this.db.exec(
      "UPDATE vault_secrets SET provider = 'custom' WHERE handle = ?",
      [normHandle],
    );
    await this.logAudit({
      handle: normHandle,
      actorId,
      action: "set_secret",
      detail: "Kept, and no longer counted as a key of its provider",
    });
    this.announceChange();
  }

  /**
   * Server-internal helper ONLY. Never return this value over HTTP.
   */
  async getDecryptedSecretInternal(handle, owner = null) {
    const normHandle = this.handleFor(handle, owner);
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
      createdBy: row.created_by,
      createdAt: row.created_at,
      secret: this.decrypt(row),
    };
  }

  async entryOf(handle, owner) {
    const entry = await this.getDecryptedSecretInternal(handle, owner);
    if (!entry) refuse(`Vault secret ${handle} is not configured`, 400);
    return entry;
  }

  /**
   * A secret, if it may be sent to that address. Everything that sends one asks
   * here first. Server-internal, like `getDecryptedSecretInternal`.
   */
  async secretFor(handle, url, actorId = "system", owner = null) {
    const entry = await this.entryOf(handle, owner);
    return { ...entry, target: await this.targetFor(entry, url, actorId) };
  }

  /** The address, if the secret of that entry may be sent there. */
  async targetFor(entry, url, actorId) {
    let target;
    try {
      target = new URL(url);
    } catch {
      refuse("Invalid proxy target URL", 400);
    }
    if (target.username || target.password)
      refuse("The address may not hold a name or password", 400);
    if (
      this.allowLoopback &&
      target.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(target.hostname)
    )
      return target;
    if (target.protocol !== "https:")
      refuse("Vault proxy only permits HTTPS target URLs", 400);
    if (
      !entry.allowedDomains.some((d) => hostMatchesDomain(target.hostname, d))
    ) {
      await this.logAudit({
        handle: entry.handle,
        actorId,
        action: "proxy_blocked",
        targetUrl: target.origin + target.pathname,
        statusCode: 403,
        detail: `Hostname ${target.hostname} is not in allowedDomains [${entry.allowedDomains.join(", ")}]`,
      });
      refuse(
        `Domain ${target.hostname} is not allowlisted for ${entry.handle}`,
        403,
      );
    }
    return target;
  }

  /**
   * Zero-Context HTTP Proxy: injects decrypted secret server-side into an allowlisted outbound API request.
   */
  async proxyRequest(
    { handle, url, method, headers, body, actorId },
    owner = null,
  ) {
    return this.requestWith(await this.entryOf(handle, owner), {
      url,
      method,
      headers,
      body,
      actorId,
    });
  }

  /**
   * The same with a secret that is given and not looked up, so one that somebody just
   * typed can be tried before the vault keeps it. `entry` is as
   * `getDecryptedSecretInternal` gives it, and all rules about where a secret may go
   * hold for it too. Its handle is the one it will have, for the log.
   *
   * A redirect to another host is not followed but reported, with its address in
   * `location`.
   */
  async requestWith(
    entry,
    { url, method = "GET", headers = {}, body, actorId = "system", signal },
  ) {
    const parsedUrl = await this.targetFor(entry, url, actorId);

    const outboundHeaders = { ...headers };
    if (entry.injectMode === "bearer") {
      outboundHeaders[entry.headerName || "Authorization"] =
        `Bearer ${entry.secret}`;
    } else if (entry.injectMode === "header") {
      outboundHeaders[entry.headerName || "x-api-key"] = entry.secret;
    } else if (entry.injectMode === "basic") {
      outboundHeaders.Authorization = `Basic ${Buffer.from(entry.secret).toString("base64")}`;
    }
    const addKey = (address) => {
      if (entry.injectMode === "query")
        address.searchParams.set(entry.headerName || "key", entry.secret);
    };

    const redact = createRedactor(entry.secret);
    const verb = String(method || "GET").toUpperCase();
    const audit = (statusCode, detail) =>
      this.logAudit({
        handle: entry.handle,
        actorId,
        action: "proxy_request",
        targetUrl: `${parsedUrl.origin}${parsedUrl.pathname}`,
        statusCode,
        detail: `${verb} -> ${detail}`,
      });

    let res;
    let rawText;
    try {
      const request = {
        method: verb,
        headers: outboundHeaders,
        body:
          body === undefined || body === null
            ? undefined
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
        signal,
      };
      res = await keyFetch(parsedUrl.hostname, parsedUrl, request, addKey);
      rawText = await res.text();
    } catch (err) {
      await audit(null, "no answer");
      throw err;
    }
    await audit(res.status, res.status);

    let parsedBody;
    try {
      parsedBody = redact.json(JSON.parse(rawText));
    } catch {
      parsedBody = redact.text(rawText);
    }

    return {
      ok: res.ok,
      status: res.status,
      handle: entry.handle,
      body: parsedBody,
      ...(res.headers.has("location")
        ? { location: redact.text(res.headers.get("location")) }
        : {}),
    };
  }

  /** Without what other parts of HQ did with their own secrets. */
  async getAuditLog(limit = 40) {
    const owned = Object.values(VAULT_OWNERS).map((o) => `vault://${o}`);
    // A folder with all in it, or exactly that name.
    const outside = owned.map((o) =>
      o.endsWith("/") ? `substr(handle, 1, ${o.length}) <> ?` : "handle <> ?",
    );
    const rows = await this.db.queryAll(
      `SELECT id, handle, actor_id, action, target_url, status_code, detail, created_at
       FROM vault_audit_log
       WHERE ${outside.join(" AND ")}
       ORDER BY created_at DESC LIMIT ?`,
      [...owned, Math.min(Math.max(Number(limit) || 40, 1), 200)],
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
