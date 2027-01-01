import { MarketingError } from "./errors.mjs";

const MAX_BYTES = 200 * 1024 * 1024;
/** What one request for a part gets at most. A player asks again for the next. */
const PART = 4 * 1024 * 1024;
const CATEGORY = "marketing";
/** No drawings (SVG): they can hold a script, and creators outside the company send
    these. */
const TYPES = new Map([
  ["video/mp4", "video"],
  ["video/quicktime", "video"],
  ["video/webm", "video"],
  ["image/png", "image"],
  ["image/jpeg", "image"],
  ["image/webp", "image"],
  ["image/gif", "image"],
]);
export const MEDIA_ROLES = ["hook", "body", "cut", "static"];

/**
 * The footage and pictures of cuts, where HQ keeps all its files. A hub used to have a
 * storage account of its own, whose keys were lost when they were saved, and without one
 * the files were on the disk of a server that is replaced with every release.
 *
 * Whoever has the address of one can see it, because a video on a page cannot say who is
 * asking. The id in it cannot be guessed.
 */
export function createMedia({ blobs, withBytes }) {
  return {
    async save(req, { name, role, uploadedBy }) {
      const mimeType = String(req.headers["content-type"] ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const kind = TYPES.get(mimeType);
      if (!kind)
        throw new MarketingError(
          "Use a video (MP4, MOV or WebM) or a picture (PNG, JPG, WebP or GIF)",
          415,
        );
      const filename = String(name || `upload.${mimeType.split("/")[1]}`).slice(
        0,
        160,
      );
      const blob = await withBytes(req, async (bytes) => {
        const contentBuffer = await bytes(MAX_BYTES);
        if (!contentBuffer.length)
          throw new MarketingError("The file is empty");
        return blobs.putBlob({
          filename,
          contentBuffer,
          mimeType,
          category: CATEGORY,
          uploadedBy,
        });
      });
      return {
        id: blob.id,
        url: `/api/v1/marketing/media/${blob.id}`,
        filename,
        mimeType,
        kind,
        role: MEDIA_ROLES.includes(role) ? role : "cut",
        sizeBytes: blob.sizeBytes,
        uploadedAt: blob.createdAt,
      };
    },

    /** Sends one, or the part that a player asks for. */
    async send(req, res, id) {
      const blob = await blobs.about(id);
      if (blob?.category !== CATEGORY || !TYPES.has(blob.mimeType))
        throw new MarketingError("Not found", 404);
      const { size } = blob;
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": blob.mimeType,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      };
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      if (!range || (!range[1] && !range[2])) {
        res.writeHead(200, { ...headers, "Content-Length": size });
        for await (const piece of blobs.pieces(id, size)) res.write(piece);
        return res.end();
      }
      // "-500" is the last 500 bytes.
      const from = range[1]
        ? Number(range[1])
        : Math.max(0, size - Number(range[2]));
      const to = Math.min(
        size - 1,
        range[1] && range[2] ? Number(range[2]) : size - 1,
        from + PART - 1,
      );
      if (from > to) {
        res.writeHead(416, { "Content-Range": `bytes */${size}` });
        return res.end();
      }
      const part = await blobs.getPart(id, from, to);
      res.writeHead(206, {
        ...headers,
        "Content-Range": `bytes ${from}-${to}/${size}`,
        "Content-Length": part.length,
      });
      return res.end(part);
    },

    /** Gone from a cut, so nobody can open it any more. */
    remove: (id) => blobs.deleteBlob(id),
    /** The same for cuts that are deleted. Samples show files that HQ does not keep. */
    async removeOf(creatives) {
      for (const { assets } of creatives)
        for (const { id } of assets)
          if (id?.startsWith("blob_")) await blobs.deleteBlob(id);
    },
  };
}
