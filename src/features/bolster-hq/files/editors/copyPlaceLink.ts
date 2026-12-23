import { toast } from "sonner";
import { copyToClipboard } from "../../platform/bridge";
import { fileLink } from "../links";

/** Copies a link that opens the file at a place in it, such as a page of a PDF. */
export async function copyPlaceLink(fileId: string, spot: string) {
  if (await copyToClipboard(fileLink(fileId, spot))) toast("Link copied");
  else toast.error("The link could not be copied");
}
