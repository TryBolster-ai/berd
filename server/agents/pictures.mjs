const FILE = /brain-blob:\/\/(blob_[0-9a-f]+)/g;
/** The kinds that every AI company takes. */
const KINDS = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MOST = 4;
/** What Anthropic takes at most, as it arrives there a third larger. */
const MAX_BYTES = 3_500_000;

/**
 * The pictures sent with these messages, newest first, for a model that can look at them.
 *
 * Only those that belong to the same conversation. A message can name any file, and
 * someone could have an agent describe one they may not open. Of other files, an agent
 * knows the name.
 */
export async function picturesIn(blobs, threadKey, entries) {
  const ids = new Set(
    entries
      .toReversed()
      .flatMap((e) => [...e.text.matchAll(FILE)].map(([, id]) => id)),
  );
  const found = [];
  for (const id of ids) {
    if (found.length === MOST) break;
    const blob = await blobs.getBlob(id).catch(() => null);
    if (blob?.meta.channelId !== threadKey) continue;
    if (!KINDS.includes(blob.meta.mimeType)) continue;
    if (blob.data.length > MAX_BYTES) continue;
    found.push({
      mimeType: blob.meta.mimeType,
      base64: blob.data.toString("base64"),
    });
  }
  return found;
}
