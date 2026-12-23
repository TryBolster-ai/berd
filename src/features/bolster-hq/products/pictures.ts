import { readBase64 } from "../chat/storedFiles";
import { type BlobRecord, callHqServer } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/** What every AI provider can look at. */
const PICTURE = /^image\/(png|jpeg|webp|gif)$/;
/** The largest that fits in one request to an AI provider. */
const MAX_BYTES = 6 * 1024 * 1024;

/** Stores a picture that everyone in the company can open, as they can the product it
    belongs to. Gives back its file id. */
export async function uploadPicture(file: Blob, name: string): Promise<string> {
  if (!PICTURE.test(file.type))
    throw new Error("Use a PNG, JPEG, WebP or GIF picture");
  if (file.size > MAX_BYTES)
    throw new Error("The picture is too large. It can be up to 6 MB");
  const { blob } = await callHqServer<{ blob: BlobRecord }>(
    "POST",
    "/api/v1/blobs",
    {
      filename: name,
      contentBase64: await readBase64(file),
      mimeType: file.type,
      category: "product",
    },
    useBolsterHqStore.getState().controlPlaneUrl,
  );
  return blob.id;
}
