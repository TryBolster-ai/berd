import { z } from "zod/v4";

import { CommandError, defineCommand } from "../types";

const lookPageSchema = z
  .object({
    change_id: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .describe(
        "Optional coding change id to inspect; defaults to the coding change currently open on screen.",
      ),
  })
  .strict();

export interface LookPageResult {
  change_id: string;
  tab: "preview" | "page" | "file";
  address: string;
  loading: boolean;
  trouble: string | null;
  screenshot_path: string;
}

const LOCAL_HOST_RE =
  /^(localhost|.+\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/i;

/** External hosts the user approved for agent screenshots during this app run, keyed by
    `<changeId>:<host>`. Kept in memory only so permissions reset when Bolster HQ closes. */
const approvedExternalHosts = new Set<string>();

export function __resetApprovedLookHostsForTests(): void {
  approvedExternalHosts.clear();
}

function isLocalAddress(address: string): boolean {
  try {
    const parsed = new URL(address);
    const origin =
      parsed.protocol === "blob:" ? new URL(parsed.origin) : parsed;
    return (
      (origin.protocol === "http:" || origin.protocol === "https:") &&
      LOCAL_HOST_RE.test(origin.hostname)
    );
  } catch {
    return false;
  }
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error("Could not read captured image bytes"));
      }
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read captured image bytes"));
    reader.readAsArrayBuffer(blob);
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export const lookPageCommand = defineCommand({
  effect: "read",
  visibility: "none",
  destructive: false,
  summary:
    "Capture a screenshot of the Preview or web page open in the coding side panel",
  description:
    "Capture a PNG screenshot of the live Preview or browser page currently shown in the coding side panel and write it to a local file path you can inspect with your file/image reader. Local dev servers (localhost / 127.0.0.1) capture directly; external websites ask the user once per host.",
  helpFooter: `Example:
  berdctl page look --json

Result:
  {"change_id": "...", "tab": "preview"|"page"|"file",
   "address": "127.0.0.1:5173/settings", "loading": false,
   "trouble": null|"...", "screenshot_path": "/.../page-look.png"}

Read "screenshot_path" with your image/file viewing tool to see what is on
screen. Fails with "config_unavailable" when no coding side panel page is open
or when the user declines sharing an external site.`,
  schema: lookPageSchema,
  execute: async (args): Promise<LookPageResult> => {
    const [
      { useProducts },
      { sideOf },
      { filePage, previewPage },
      { pageOf },
      { hostOf, shortAddress },
      { pictureOf },
      { saveTempImageAttachment },
    ] = await Promise.all([
      import("@/features/bolster-hq/products/useProducts"),
      import("@/app/hq/side/side"),
      import("@/app/hq/side/tabs"),
      import("@/app/hq/browser/store"),
      import("@/app/hq/browser/address"),
      import("@/app/hq/browser/takePagePicture"),
      import("@/shared/api/system"),
    ]);

    const { place } = useProducts.getState();
    const activeCodingId =
      place.page === "product" && place.tab === "code"
        ? place.codingId
        : undefined;
    const changeId = args.change_id ?? activeCodingId;
    if (!changeId) {
      throw new CommandError(
        "config_unavailable",
        "No coding change is open right now. Open a change on a product's Code tab (or pass --change-id <CHANGE_ID>) and open Preview or a browser tab first.",
      );
    }

    const side = sideOf(changeId);
    if (!side.isOpen) {
      throw new CommandError(
        "config_unavailable",
        "The coding side panel is closed. Open Preview or a page tab in the side panel first, then run `berdctl page look` again.",
      );
    }

    let pageId: string;
    let tab: LookPageResult["tab"];
    if (side.front === "preview") {
      pageId = previewPage(changeId);
      tab = "preview";
    } else if (side.front.startsWith("page:")) {
      pageId = side.front.slice("page:".length);
      tab = "page";
    } else if (side.front.startsWith("file:")) {
      const filePath = side.front.slice("file:".length);
      pageId = filePage(changeId, filePath);
      tab = "file";
    } else {
      throw new CommandError(
        "config_unavailable",
        `The coding side panel is showing the ${side.front} tab instead of Preview or a web page. Switch the panel to Preview or a page tab, then run \`berdctl page look\` again.`,
      );
    }

    const page = pageOf(pageId);
    if (!page?.isAwake) {
      throw new CommandError(
        "config_unavailable",
        "No running Preview or loaded web page is shown in that panel tab yet. Start Preview (press Show it) or open an address in the panel, then run `berdctl page look` again.",
      );
    }

    const rawAddress =
      page.address || ("url" in page.target ? page.target.url : "");
    if (tab !== "file" && rawAddress && !isLocalAddress(rawAddress)) {
      const host = hostOf(rawAddress) ?? "this website";
      const approvalKey = `${changeId}:${host}`;
      if (!approvedExternalHosts.has(approvalKey)) {
        const allowed =
          typeof window !== "undefined" &&
          typeof window.confirm === "function" &&
          window.confirm(
            `Allow the coding agent to look at a screenshot of ${host}?`,
          );
        if (!allowed) {
          throw new CommandError(
            "config_unavailable",
            `The user declined sharing a screenshot of ${host}. Switch the side panel to your local Preview tab or ask the user first.`,
          );
        }
        approvedExternalHosts.add(approvalKey);
      }
    }

    let blob: Blob;
    try {
      blob = await pictureOf({ page: page.id });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new CommandError(
        "backend_read_failed",
        `Could not capture the side-panel page: ${detail}`,
      );
    }

    const bytes = await blobToBytes(blob);
    const base64 = bytesToBase64(bytes);
    const screenshotPath = await saveTempImageAttachment({
      name: "page-look.png",
      base64,
      mimeType: blob.type || "image/png",
    }).catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      throw new CommandError(
        "backend_read_failed",
        `Could not write the captured page screenshot to disk: ${detail}`,
      );
    });

    const safeAddress =
      tab === "file"
        ? side.front.slice("file:".length)
        : shortAddress(rawAddress) || "about:blank";
    const trouble = page.trouble
      ? page.trouble.is === "failed"
        ? page.trouble.words
        : "This page cannot be shown in the panel"
      : null;

    return {
      change_id: changeId,
      tab,
      address: safeAddress,
      loading: page.loading,
      trouble,
      screenshot_path: screenshotPath,
    };
  },
});
