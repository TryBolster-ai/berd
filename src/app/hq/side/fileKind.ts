import { isViewableArtifact } from "@/features/chat/lib/artifactViewerTypes";
import { isWeb } from "../browser/address";

/** `document`: Markdown and pictures, shown by the chat's own viewer. `html`: a text that is
    shown as a page. `media`: PDF and video, which are shown as a page by WebKit. */
export type FileKind = "document" | "html" | "media";

/** The app opens the same endings and refuses all others. */
const MEDIA = /\.(pdf|mp4|m4v|mov|webm)$/i;
const HTML = /\.html?$/i;

/** How the panel shows a file. null for one it cannot show: that opens in the person's own
    program, as before. */
export function fileKind(path: string): FileKind | null {
  if (HTML.test(path)) return "html";
  if (MEDIA.test(path)) return "media";
  return isViewableArtifact(path) ? "document" : null;
}

/** What a page loads by itself. A link is not among it: it only leads somewhere. */
const LOADS =
  "[src], [srcset], [poster], object[data], link[href]:is([rel~=stylesheet], [rel~=preload], [rel~=modulepreload])";
const NAMED = ["src", "srcset", "poster", "data", "href"];
/** In a style: `url(photo.png)` and `@import "more.css"`. */
const IN_STYLES = /(?:url\(\s*["']?|@import\s+["'])\s*([^"')\s]+)/gi;

/** Whether an HTML text names files beside it, such as its own style or script file. They do
    not load in the panel: the app gives the page only the text, because a page that may read
    files could read others too. So this is said above it, or the person would take a page
    without its looks for what the agent made. What only a script asks for is not seen. */
export function namesNeighbours(html: string): boolean {
  const page = new DOMParser().parseFromString(html, "text/html");
  // Everything without a full address counts from there.
  if (isWeb(page.querySelector("base[href]")?.getAttribute("href") ?? ""))
    return false;
  const named = [...page.querySelectorAll(LOADS)].flatMap((el) =>
    NAMED.flatMap((name) => el.getAttribute(name) ?? []),
  );
  const styles = [
    ...[...page.querySelectorAll("style")].map((el) => el.textContent),
    ...[...page.querySelectorAll("[style]")].map((el) =>
      el.getAttribute("style"),
    ),
  ].join("\n");
  return [
    ...named,
    ...Array.from(styles.matchAll(IN_STYLES), ([, address]) => address),
  ].some(isNeighbour);
}

/** Not a full address (`https:`, `data:`), not another website (`//`), and not only a place
    in the page itself (`#`). */
const isNeighbour = (address: string) =>
  address.trim() !== "" && !/^\s*([a-z][a-z\d+.-]*:|\/\/|#)/i.test(address);
