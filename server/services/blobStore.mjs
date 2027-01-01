import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cleanKey } from "../apps/sendable.mjs";
import { isDatabaseTrouble } from "../db/errors.mjs";

function hmacSha256(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function computeExpiresAt(retentionPolicy) {
  const now = Date.now();
  if (retentionPolicy === "30d") {
    return new Date(now + 30 * 86400 * 1000).toISOString();
  }
  if (retentionPolicy === "90d") {
    return new Date(now + 90 * 86400 * 1000).toISOString();
  }
  if (retentionPolicy === "365d") {
    return new Date(now + 365 * 86400 * 1000).toISOString();
  }
  return null; // "never" -> permanent archive
}

/**
 * Pure Node AWS Signature Version 4 request signer (zero external SDK bloat).
 * Compatible with AWS S3, Cloudflare R2, MinIO, and Backblaze B2.
 */
function buildSignedS3Request({
  method,
  endpoint,
  region,
  bucket,
  key,
  accessKeyId,
  secretAccessKey,
  body = Buffer.alloc(0),
  contentType = "application/octet-stream",
}) {
  const cleanEndpoint = (
    endpoint || `https://s3.${region}.amazonaws.com`
  ).replace(/\/+$/, "");
  const encodedKey = key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  const url = new URL(`${cleanEndpoint}/${bucket}/${encodedKey}`);
  const now = new Date();
  const amzDate = now
    .toISOString()
    .replace(/[:-]|\.\d{3}/g, "")
    .slice(0, 15)
    .concat("Z");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);

  const canonicalHeaders = [
    `content-type:${contentType}`,
    `host:${url.host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
  ].join("\n");
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    method,
    url.pathname,
    "",
    `${canonicalHeaders}\n`,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex");

  return {
    url: url.toString(),
    headers: {
      "Content-Type": contentType,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

/** The bare id from an id or a `brain-blob://` address. */
export const blobIdOf = (id) =>
  String(id || "")
    .replace(/^brain-blob:\/\//, "")
    .trim();

/* Types a browser may show on its own. A web page or an SVG would run its scripts
   on HQ's address, with the reader's session. */
const SAFE_TO_SHOW =
  /^(image\/(png|jpe?g|gif|webp|avif)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/;

/** Headers that make a stored file safe to open, whatever its uploader called it. */
export function fileHeaders(meta) {
  const type = String(meta.mimeType || "")
    .split(";")[0]
    .trim();
  const shown = SAFE_TO_SHOW.test(type) ? "inline" : "attachment";
  const name = String(meta.filename || "file");
  // Headers hold Latin letters only, so "図面.pdf" goes in encoded.
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name.toWellFormed()).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  );
  return {
    "Content-Type": /^[\w.+-]+\/[\w.+-]+(;\s*charset=[\w-]+)?$/.test(
      meta.mimeType ?? "",
    )
      ? meta.mimeType
      : "application/octet-stream",
    "Content-Disposition": `${shown}; filename="${plain}"; filename*=UTF-8''${encoded}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  };
}

const PIECE = 4 * 1024 * 1024;

function* slicesOf(buffer) {
  const step = 256 * 1024;
  for (let at = 0; at < buffer.length; at += step)
    yield buffer.subarray(at, at + step);
}

/** Into one buffer of the right size. Gathering it first takes twice as much. */
async function bodyOf(res, size) {
  const data = Buffer.allocUnsafeSlow(size);
  let at = 0;
  for await (const chunk of res.body) {
    if (at + chunk.length > size) throw new Error("S3 sent more than there is");
    data.set(chunk, at);
    at += chunk.length;
  }
  if (at < size) throw new Error(`S3 sent only ${at} of ${size} bytes`);
  return data;
}

/* The bytes of a file in Files say that they belong to a chat that nobody is in.

   Who may open them is decided in server/files, and this server never hands them out
   here. The versions of HQ from before Files do not know that: to them, bytes without a
   channel are for everyone who is signed in, to read and to delete. One of those runs
   beside this one for some minutes during a release, and again if the company has to go
   back. */
const NOBODYS_CHAT = "dm:files";

/* Where the two keys of the bucket are in the vault. They have had these names since they
   were typed into the vault by hand, so those go on working. */
const ACCESS_KEY = "vault://s3-access-key";
const SECRET_KEY = "vault://s3-secret-key";
export const STORAGE_KEYS = [ACCESS_KEY, SECRET_KEY];

/** What the server was started with, which comes before what an admin saved. */
const fromServer = (name) => (process.env[name] || "").trim();

function refuse(message) {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

/**
 * S3-Compatible + Local Disk Blob Storage Service (`brain-blob://<id>`).
 *
 * Automatically uses real S3/R2/MinIO when configured via env or Vault + Settings,
 * and falls back seamlessly to local content-addressed storage on disk.
 */
export class BlobStoreService {
  constructor(db, vault, dataRoot) {
    this.db = db;
    this.vault = vault;
    this.localDir = path.join(dataRoot, "s3-blobs");
    fs.mkdirSync(this.localDir, { recursive: true });
  }

  /**
   * The bucket and where it is, without the keys. All four come from the server's own
   * settings when the bucket does. A region or an endpoint that was set there without a
   * bucket used to win over what an admin saved, which was then accepted and did nothing.
   */
  async #place() {
    const metaRow = await this.db.queryOne(
      "SELECT value FROM workspace_meta WHERE key = ?",
      ["s3_config"],
    );
    let saved = {};
    if (metaRow?.value) {
      try {
        saved = JSON.parse(metaRow.value);
      } catch {
        saved = {};
      }
    }

    const fixed = Boolean(fromServer("S3_BUCKET"));
    const read = (name, key, otherwise) =>
      (fixed && fromServer(name)) || (saved[key] || otherwise).trim();
    return {
      fixed,
      bucket: read("S3_BUCKET", "bucket", ""),
      region: read("S3_REGION", "region", "us-east-1"),
      endpoint: read("S3_ENDPOINT", "endpoint", ""),
      prefix: read("S3_PREFIX", "prefix", "bolster-hq/"),
    };
  }

  async #keys() {
    let accessKeyId = fromServer("S3_ACCESS_KEY_ID");
    let secretAccessKey = fromServer("S3_SECRET_ACCESS_KEY");

    if ((!accessKeyId || !secretAccessKey) && this.vault) {
      const ak = await this.vault.getDecryptedSecretInternal(ACCESS_KEY);
      const sk = await this.vault.getDecryptedSecretInternal(SECRET_KEY);
      if (ak?.secret) accessKeyId = ak.secret;
      if (sk?.secret) secretAccessKey = sk.secret;
    }

    return { accessKeyId, secretAccessKey };
  }

  /** Everything needed to store a file. It fails when there is a saved key that cannot be
      read: on this server's disk, which a new version of HQ starts without, that file
      would be lost. */
  async getS3Config() {
    const place = await this.#place();
    const keys = await this.#keys();
    const s3Configured = Boolean(
      place.bucket && keys.accessKeyId && keys.secretAccessKey,
    );
    return {
      mode: s3Configured ? "s3" : "local",
      s3Configured,
      ...place,
      ...keys,
    };
  }

  /**
   * Where files are kept, without the keys. `fixed` says that the bucket is set where the
   * server is started, so it cannot be changed in HQ, and `keysMissing` that there is a
   * bucket but nothing to open it with. Files stay on this server's disk then.
   *
   * `keysUnreadable` says that a saved key cannot be read, such as after a database was
   * restored next to another vault key. Then no file can be stored until both are put in
   * again. This used to fail as well, and with it the only page that takes new ones.
   */
  async getPublicS3Status() {
    const place = await this.#place();
    const cfg = await this.getS3Config().catch((err) => {
      if (isDatabaseTrouble(err)) throw err;
      console.error("[blobs] the keys of the bucket:", err.message);
      return { mode: "s3", s3Configured: false, keysUnreadable: true };
    });
    const stats = await this.db.queryOne(
      "SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes FROM blob_objects",
    );
    return {
      mode: cfg.mode,
      s3Configured: cfg.s3Configured,
      fixed: place.fixed,
      keysMissing: Boolean(place.bucket) && !cfg.s3Configured,
      keysUnreadable: cfg.keysUnreadable ?? false,
      bucket: place.bucket || "(local object store)",
      region: place.region,
      endpoint: place.endpoint || "(AWS default)",
      prefix: place.prefix,
      localDir: this.localDir,
      blobCount: Number(stats?.count ?? 0),
      totalBytes: Number(stats?.bytes ?? 0),
    };
  }

  /**
   * Saves the bucket together with its two keys. They used to be entered on another page
   * of Settings, under names that had to be typed exactly, so a bucket was often saved
   * and did nothing. A key that is left out or empty stays as it is.
   *
   * What the server was started with comes first, so saving over it is refused. It used
   * to be accepted, and changed nothing.
   */
  async updateS3Config(
    { bucket, region, endpoint, prefix, accessKeyId, secretAccessKey },
    actorId,
  ) {
    if (fromServer("S3_BUCKET"))
      refuse(
        "File storage is set where HQ's server is started, so it can only be changed there",
      );
    // Both read before either is saved, so that a bad one changes nothing.
    const keys = [
      [ACCESS_KEY, "File storage: access key", cleanKey(accessKeyId)],
      [SECRET_KEY, "File storage: secret key", cleanKey(secretAccessKey)],
    ].filter(([, , key]) => key);
    if (
      keys.length &&
      fromServer("S3_ACCESS_KEY_ID") &&
      fromServer("S3_SECRET_ACCESS_KEY")
    )
      refuse(
        "The keys are set where HQ's server is started, so they can only be changed there",
      );
    for (const [handle, label, secretValue] of keys)
      await this.vault.setSecret({
        handle,
        label,
        provider: "aws_s3",
        secretValue,
        actorId,
      });
    const now = new Date().toISOString();
    const payload = JSON.stringify({
      bucket: String(bucket || "").trim(),
      region: String(region || "us-east-1").trim(),
      endpoint: String(endpoint || "").trim(),
      prefix: String(prefix || "bolster-hq/").trim(),
    });
    await this.db.exec(
      `INSERT INTO workspace_meta (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ["s3_config", payload, now],
    );
    return this.getPublicS3Status();
  }

  async putBlob({
    filename,
    contentBuffer,
    mimeType = "application/octet-stream",
    category = "artifact",
    retentionPolicy = "never",
    brainRepoId = null,
    channelId = null,
    uploadedBy = "system",
    metadata = {},
  }) {
    const buf = Buffer.isBuffer(contentBuffer)
      ? contentBuffer
      : Buffer.from(contentBuffer || "");
    const sha256 = sha256Hex(buf);
    const id = `blob_${crypto.randomBytes(8).toString("hex")}`;
    const safeName =
      String(filename || "file.bin").replace(/[^a-zA-Z0-9._-]/g, "_") ||
      "file.bin";
    const cfg = await this.getS3Config();
    const storageKey = `${cfg.prefix.replace(/\/+$/, "")}/${category}/${id}_${safeName}`;

    let storageBackend = "local";
    if (cfg.s3Configured) {
      const signed = buildSignedS3Request({
        method: "PUT",
        endpoint: cfg.endpoint,
        region: cfg.region,
        bucket: cfg.bucket,
        key: storageKey,
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
        body: buf,
        contentType: mimeType,
      });
      const res = await fetch(signed.url, {
        method: "PUT",
        headers: { ...signed.headers, "Content-Length": String(buf.length) },
        // In slices of what is there. Handed over as a whole it was copied more than
        // once, and a film of 200 MB took 1.5 GB for a moment.
        body: ReadableStream.from(slicesOf(buf)),
        duplex: "half",
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `S3 PUT failed (${res.status}): ${errText.slice(0, 200)}`,
        );
      }
      storageBackend = "s3";
    } else {
      const diskPath = path.join(this.localDir, id);
      fs.writeFileSync(diskPath, buf);
    }

    const now = new Date().toISOString();
    const expiresAt = computeExpiresAt(retentionPolicy);
    const place = category === "file" ? NOBODYS_CHAT : channelId;

    await this.db.exec(
      `INSERT INTO blob_objects
       (id, filename, mime_type, size_bytes, sha256, storage_backend, storage_key, category, retention_policy, expires_at, brain_repo_id, channel_id, uploaded_by, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        safeName,
        mimeType,
        buf.length,
        sha256,
        storageBackend,
        storageKey,
        category,
        retentionPolicy,
        expiresAt,
        brainRepoId,
        place,
        uploadedBy,
        JSON.stringify(metadata || {}),
        now,
      ],
    );

    return {
      id,
      blobUri: `brain-blob://${id}`,
      filename: safeName,
      mimeType,
      sizeBytes: buf.length,
      sha256,
      storageBackend,
      storageKey,
      category,
      retentionPolicy,
      expiresAt,
      brainRepoId,
      channelId,
      uploadedBy,
      createdAt: now,
    };
  }

  async getBlob(id) {
    const cleanId = blobIdOf(id);
    const row = await this.db.queryOne(
      "SELECT * FROM blob_objects WHERE id = ?",
      [cleanId],
    );
    if (!row) return null;

    let data;
    if (row.storage_backend === "s3") {
      const cfg = await this.getS3Config();
      const signed = buildSignedS3Request({
        method: "GET",
        endpoint: cfg.endpoint,
        region: cfg.region,
        bucket: cfg.bucket,
        key: row.storage_key,
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      });
      const res = await fetch(signed.url, {
        method: "GET",
        headers: signed.headers,
      });
      if (!res.ok) {
        throw new Error(`S3 GET failed (${res.status})`);
      }
      data = await bodyOf(res, Number(row.size_bytes));
    } else {
      const diskPath = path.join(this.localDir, row.id);
      if (!fs.existsSync(diskPath)) return null;
      data = fs.readFileSync(diskPath);
    }

    return {
      meta: {
        id: row.id,
        blobUri: `brain-blob://${row.id}`,
        filename: row.filename,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        sha256: row.sha256,
        storageBackend: row.storage_backend,
        category: row.category,
        retentionPolicy: row.retention_policy,
        expiresAt: row.expires_at,
        brainRepoId: row.brain_repo_id,
        channelId: row.channel_id,
        uploadedBy: row.uploaded_by,
        createdAt: row.created_at,
      },
      data,
    };
  }

  /** How many bytes it has. Null when there is none with that id. */
  async sizeOf(id) {
    const row = await this.db.queryOne(
      "SELECT size_bytes FROM blob_objects WHERE id = ?",
      [blobIdOf(id)],
    );
    return row ? Number(row.size_bytes) : null;
  }

  /** What it is, without its bytes. Null when there is none with that id. */
  async about(id) {
    const row = await this.db.queryOne(
      "SELECT mime_type, size_bytes, category FROM blob_objects WHERE id = ?",
      [blobIdOf(id)],
    );
    return (
      row && {
        mimeType: row.mime_type,
        size: Number(row.size_bytes),
        category: row.category,
      }
    );
  }

  /** The bytes from `from` to `to`, both included, without reading the rest. */
  async getPart(id, from, to) {
    const row = await this.db.queryOne(
      "SELECT * FROM blob_objects WHERE id = ?",
      [blobIdOf(id)],
    );
    if (row?.storage_backend === "s3") {
      const cfg = await this.getS3Config();
      const signed = buildSignedS3Request({
        ...cfg,
        method: "GET",
        key: row.storage_key,
      });
      const res = await fetch(signed.url, {
        headers: { ...signed.headers, Range: `bytes=${from}-${to}` },
      });
      // Anything else, such as 200, would be the whole file.
      if (res.status !== 206) throw new Error(`S3 GET failed (${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    }
    const handle = await fs.promises.open(path.join(this.localDir, row.id));
    try {
      const data = Buffer.alloc(to - from + 1);
      const { bytesRead } = await handle.read(data, 0, data.length, from);
      return data.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /** All of it in parts, one after the other. Nobody holds more than one at a time. */
  async *pieces(id, size) {
    for (let from = 0; from < size; from += PIECE)
      yield await this.getPart(id, from, Math.min(size, from + PIECE) - 1);
  }

  async listBlobs({ category, authorizedBrainRepoIds } = {}) {
    const rows = category
      ? await this.db.queryAll(
          "SELECT * FROM blob_objects WHERE category = ? ORDER BY created_at DESC LIMIT 200",
          [category],
        )
      : await this.db.queryAll(
          "SELECT * FROM blob_objects ORDER BY created_at DESC LIMIT 200",
        );

    const allowedSet = authorizedBrainRepoIds
      ? new Set(authorizedBrainRepoIds)
      : null;

    return rows
      .filter(
        (r) =>
          !allowedSet || !r.brain_repo_id || allowedSet.has(r.brain_repo_id),
      )
      .map((r) => ({
        id: r.id,
        blobUri: `brain-blob://${r.id}`,
        filename: r.filename,
        mimeType: r.mime_type,
        sizeBytes: r.size_bytes,
        sha256: r.sha256,
        storageBackend: r.storage_backend,
        category: r.category,
        retentionPolicy: r.retention_policy,
        expiresAt: r.expires_at,
        brainRepoId: r.brain_repo_id,
        channelId: r.channel_id,
        uploadedBy: r.uploaded_by,
        createdAt: r.created_at,
      }));
  }

  async deleteBlob(id) {
    const cleanId = blobIdOf(id);
    const row = await this.db.queryOne(
      "SELECT * FROM blob_objects WHERE id = ?",
      [cleanId],
    );
    if (!row) return false;

    if (row.storage_backend === "s3") {
      const cfg = await this.getS3Config();
      if (cfg.s3Configured) {
        const signed = buildSignedS3Request({
          method: "DELETE",
          endpoint: cfg.endpoint,
          region: cfg.region,
          bucket: cfg.bucket,
          key: row.storage_key,
          accessKeyId: cfg.accessKeyId,
          secretAccessKey: cfg.secretAccessKey,
        });
        await fetch(signed.url, {
          method: "DELETE",
          headers: signed.headers,
        }).catch(() => {});
      }
    } else {
      const diskPath = path.join(this.localDir, row.id);
      if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
    }

    await this.db.exec("DELETE FROM blob_objects WHERE id = ?", [cleanId]);
    return true;
  }

  async sweepExpiredBlobs() {
    const nowIso = new Date().toISOString();
    const expired = await this.db.queryAll(
      `SELECT id FROM blob_objects
       WHERE retention_policy != 'never' AND expires_at IS NOT NULL AND expires_at < ?`,
      [nowIso],
    );
    let deleted = 0;
    for (const row of expired) {
      if (await this.deleteBlob(row.id)) deleted += 1;
    }
    return { deleted, checkedAt: nowIso };
  }
}
