import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Pluggable S3 / Cloudflare R2 + Local Media Storage with AWS SigV4 signing.
 *
 * When S3/R2 env vars (or per-hub Vault storage credentials) are configured:
 *   - MARKETING_S3_BUCKET, MARKETING_S3_ACCESS_KEY_ID, MARKETING_S3_SECRET_ACCESS_KEY
 *   - Optional: MARKETING_S3_ENDPOINT (Cloudflare R2 / MinIO), MARKETING_S3_REGION (default "auto"),
 *     MARKETING_CDN_PUBLIC_URL
 * uploads videos & images straight to S3/R2 with SigV4 authentication and returns a CDN or signed URL.
 * Otherwise writes cleanly to local `.bolster-hq-data/marketing-media/` with Range (206) streaming.
 */

const ALLOWED_EXT = new Map([
  ["video/mp4", ".mp4"],
  ["video/quicktime", ".mov"],
  ["video/webm", ".webm"],
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["image/svg+xml", ".svg"],
]);

const EXT_TO_MIME = new Map([
  [".mp4", "video/mp4"],
  [".mov", "video/quicktime"],
  [".webm", "video/webm"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".svg", "image/svg+xml"],
]);

const SAFE_MEDIA_NAME =
  /^media_[a-f0-9]{12,24}\.(mp4|mov|webm|png|jpe?g|webp|gif|svg)$/i;

const hmac = (key, data) =>
  crypto.createHmac("sha256", key).update(data).digest();
const sha256Hex = (data) =>
  crypto.createHash("sha256").update(data).digest("hex");

/** Signs an S3/R2 HTTP request using AWS Signature Version 4 (zero external SDK required). */
export function signS3PutRequest({
  bucket,
  key,
  endpoint,
  region = "auto",
  accessKeyId,
  secretAccessKey,
  contentType,
  bodyBuffer,
  now = new Date(),
}) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const cleanKey = key.replace(/^\/+/, "");
  const base = endpoint
    ? `${endpoint.replace(/\/$/, "")}/${encodeURIComponent(bucket)}/${cleanKey}`
    : `https://${bucket}.s3.${region === "auto" ? "us-east-1" : region}.amazonaws.com/${cleanKey}`;

  const parsed = new URL(base);
  const payloadHash = sha256Hex(bodyBuffer);
  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${parsed.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "PUT",
    parsed.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex");

  return {
    url: parsed.toString(),
    headers: {
      "Content-Type": contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

export function getS3Config(override = null) {
  const bucket = (
    override?.bucket ||
    process.env.MARKETING_S3_BUCKET ||
    ""
  ).trim();
  const accessKeyId = (
    override?.accessKeyId ||
    process.env.MARKETING_S3_ACCESS_KEY_ID ||
    ""
  ).trim();
  const secretAccessKey = (
    override?.secretAccessKey ||
    process.env.MARKETING_S3_SECRET_ACCESS_KEY ||
    ""
  ).trim();
  const endpoint = (
    override?.endpoint ||
    process.env.MARKETING_S3_ENDPOINT ||
    ""
  ).trim();
  const region = (
    override?.region ||
    process.env.MARKETING_S3_REGION ||
    "auto"
  ).trim();
  const cdnPublicUrl = (
    override?.cdnPublicUrl ||
    process.env.MARKETING_CDN_PUBLIC_URL ||
    ""
  ).trim();

  return {
    configured: Boolean(bucket && accessKeyId && secretAccessKey),
    provider: endpoint.includes("r2.cloudflarestorage.com")
      ? "Cloudflare R2"
      : bucket
        ? "Amazon S3"
        : "Local disk",
    bucket,
    endpoint,
    region,
    cdnPublicUrl,
    accessKeyId,
    secretAccessKey,
  };
}

export function createMediaStorage(dataDir) {
  const mediaDir = path.join(
    dataDir || path.resolve(process.cwd(), ".bolster-hq-data"),
    "marketing-media",
  );

  function decodeAndValidate({ filename, mimeType, dataBase64 }) {
    if (!dataBase64 || typeof dataBase64 !== "string") {
      throw new Error("Missing file data");
    }
    const cleanB64 = dataBase64.includes(",")
      ? dataBase64.split(",").pop()
      : dataBase64;
    const buf = Buffer.from(cleanB64, "base64");
    if (buf.length === 0) throw new Error("Empty file");
    if (buf.length > 50 * 1024 * 1024) {
      throw new Error("File exceeds 50 MB upload limit");
    }
    const rawMime = String(mimeType || "")
      .toLowerCase()
      .split(";")[0]
      .trim();
    const origExt = path.extname(String(filename || "")).toLowerCase();
    const ext =
      ALLOWED_EXT.get(rawMime) || (EXT_TO_MIME.has(origExt) ? origExt : null);
    if (!ext) {
      throw new Error(
        "Unsupported media type (use MP4, MOV, WebM, PNG, JPG, WebP, or SVG)",
      );
    }
    const resolvedMime = EXT_TO_MIME.get(ext) || "application/octet-stream";
    const storedName = `media_${crypto.randomBytes(8).toString("hex")}${ext}`;
    return { buf, ext, resolvedMime, storedName };
  }

  /** Sync local write (preserved for fast deterministic callers) + async S3/R2 uploader. */
  function saveUploadedMedia({
    filename,
    mimeType,
    dataBase64,
    durationSec,
    role,
  }) {
    const { buf, resolvedMime, storedName } = decodeAndValidate({
      filename,
      mimeType,
      dataBase64,
    });
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, storedName), buf);
    return {
      id: `ast-${crypto.randomBytes(4).toString("hex")}`,
      url: `/api/v1/marketing/media/${storedName}`,
      storedName,
      storage: "local",
      role: String(role || "cut"),
      filename: path.basename(String(filename || storedName)).slice(0, 120),
      mimeType: resolvedMime,
      kind: resolvedMime.startsWith("video/") ? "video" : "image",
      sizeBytes: buf.length,
      durationSec:
        Number(durationSec) || (resolvedMime.startsWith("video/") ? 28 : 0),
      uploadedAt: new Date().toISOString(),
    };
  }

  async function saveMediaAsync(input, s3Override = null) {
    const cfg = getS3Config(s3Override);
    if (!cfg.configured) {
      return saveUploadedMedia(input);
    }
    const { buf, resolvedMime, storedName } = decodeAndValidate(input);
    const objectKey = `marketing/${storedName}`;
    const signed = signS3PutRequest({
      bucket: cfg.bucket,
      key: objectKey,
      endpoint: cfg.endpoint,
      region: cfg.region,
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      contentType: resolvedMime,
      bodyBuffer: buf,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body: buf,
        signal: controller.signal,
      });
      if (!res.ok) {
        // Fallback to local disk so upload never loses creator footage
        return saveUploadedMedia(input);
      }
      const publicUrl = cfg.cdnPublicUrl
        ? `${cfg.cdnPublicUrl.replace(/\/$/, "")}/${objectKey}`
        : signed.url;
      return {
        id: `ast-${crypto.randomBytes(4).toString("hex")}`,
        url: publicUrl,
        storedName,
        objectKey,
        storage: cfg.provider,
        role: String(input.role || "cut"),
        filename: path
          .basename(String(input.filename || storedName))
          .slice(0, 120),
        mimeType: resolvedMime,
        kind: resolvedMime.startsWith("video/") ? "video" : "image",
        sizeBytes: buf.length,
        durationSec:
          Number(input.durationSec) ||
          (resolvedMime.startsWith("video/") ? 28 : 0),
        uploadedAt: new Date().toISOString(),
      };
    } catch {
      return saveUploadedMedia(input);
    } finally {
      clearTimeout(timer);
    }
  }

  function resolveMediaFile(name) {
    if (!SAFE_MEDIA_NAME.test(String(name || ""))) return null;
    const full = path.join(mediaDir, name);
    if (!fs.existsSync(full)) return null;
    const stat = fs.statSync(full);
    const ext = path.extname(name).toLowerCase();
    return {
      full,
      size: stat.size,
      mimeType: EXT_TO_MIME.get(ext) || "application/octet-stream",
    };
  }

  return {
    mediaDir,
    saveUploadedMedia,
    saveMediaAsync,
    resolveMediaFile,
    getS3Config,
  };
}
