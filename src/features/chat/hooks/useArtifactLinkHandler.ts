import { useState, useCallback } from "react";
import { isExternalHref } from "@/shared/lib/isExternalHref";
import { useArtifactActionsContext } from "@/features/chat/hooks/ArtifactPolicyContext";
import { useLinkHost } from "@/shared/ui/LinkHost";

/**
 * Delegated click handler that intercepts local link clicks within a
 * container and routes them through the artifact policy layer.
 *
 * Whoever presses the path of a file wants to see it, so a LinkHost is asked first and
 * shows it beside the conversation. A file that is not there is not offered to it: the
 * notice under the message says so, as without a host.
 *
 * External links are intentionally not handled here — MarkdownLink
 * renders them as <a> elements with preventDefault that ask the LinkHost
 * themselves, or open a LinkSafetyModal for confirmation. The
 * isExternalHref early return below ensures there is no conflict.
 */
export function useArtifactLinkHandler() {
  const { resolveMarkdownHref, pathExists, openResolvedPath } =
    useArtifactActionsContext();
  const linkHost = useLinkHost();
  const [pathNotice, setPathNotice] = useState<string | null>(null);

  const openPath = useCallback(
    async (path: string) => {
      const isShown =
        linkHost !== null &&
        (await pathExists(path)) &&
        linkHost.openFile(path, true);
      if (!isShown) await openResolvedPath(path);
    },
    [linkHost, pathExists, openResolvedPath],
  );

  const handleContentClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const anchor = (event.target as HTMLElement).closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href) return;

      if (isExternalHref(href)) return;

      event.preventDefault();
      const resolved = resolveMarkdownHref(href);
      if (!resolved) return;

      setPathNotice(null);
      void openPath(resolved.resolvedPath).catch((err) => {
        setPathNotice(err instanceof Error ? err.message : String(err));
      });
    },
    [resolveMarkdownHref, openPath],
  );

  return { handleContentClick, pathNotice };
}
