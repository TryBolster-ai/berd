import type { AppRendererProps } from "@mcp-ui/client";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useRef, useState } from "react";
import { isUrlTrusted } from "@/shared/lib/trustedDomains";
import { useLinkPress } from "@/shared/ui/LinkHost";

type OpenLinkParams = Parameters<
  NonNullable<AppRendererProps["onOpenLink"]>
>[0];
type OpenLinkResult = Awaited<
  ReturnType<NonNullable<AppRendererProps["onOpenLink"]>>
>;

function normalizeOpenLinkUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/**
 * Links that a tool's own small app wants opened. The question for unknown sites comes first,
 * also when the page then opens beside the conversation: the app can ask for it by itself,
 * without anybody pressing a link. After the yes the LinkHost shows it, or the browser.
 */
export function useMcpAppOpenLink() {
  const pressLink = useLinkPress();
  const openPage = useCallback(
    async (url: string) => {
      if (!pressLink(url)) await openUrl(url);
    },
    [pressLink],
  );
  const [pendingOpenLinkUrl, setPendingOpenLinkUrl] = useState<string | null>(
    null,
  );
  const pendingOpenLinkResolverRef = useRef<
    ((result: OpenLinkResult) => void) | null
  >(null);

  useEffect(
    () => () => {
      pendingOpenLinkResolverRef.current?.({ isError: true });
      pendingOpenLinkResolverRef.current = null;
    },
    [],
  );

  const finishOpenLinkRequest = useCallback((result: OpenLinkResult) => {
    pendingOpenLinkResolverRef.current?.(result);
    pendingOpenLinkResolverRef.current = null;
    setPendingOpenLinkUrl(null);
  }, []);

  const handleOpenLink = useCallback(
    async ({ url }: OpenLinkParams) => {
      const safeUrl = normalizeOpenLinkUrl(url);
      if (!safeUrl) {
        return {
          isError: true,
          message: "Only http and https links can be opened.",
        };
      }

      pendingOpenLinkResolverRef.current?.({
        isError: true,
        message: "Another open-link request replaced this request.",
      });
      pendingOpenLinkResolverRef.current = null;
      setPendingOpenLinkUrl(null);

      // Bypass the confirmation modal for trusted domains
      if (isUrlTrusted(safeUrl)) {
        try {
          await openPage(safeUrl);
          return {};
        } catch {
          return { isError: true };
        }
      }

      return new Promise<OpenLinkResult>((resolve) => {
        pendingOpenLinkResolverRef.current = resolve;
        setPendingOpenLinkUrl(safeUrl);
      });
    },
    [openPage],
  );

  const handleOpenLinkModalClose = useCallback(() => {
    finishOpenLinkRequest({ isError: true });
  }, [finishOpenLinkRequest]);

  const handleConfirmOpenLink = useCallback(
    async (url: string) => {
      try {
        await openPage(url);
        finishOpenLinkRequest({});
      } catch (error) {
        finishOpenLinkRequest({ isError: true });
        throw error;
      }
    },
    [finishOpenLinkRequest, openPage],
  );

  return {
    handleConfirmOpenLink,
    handleOpenLink,
    handleOpenLinkModalClose,
    pendingOpenLinkUrl,
  };
}
