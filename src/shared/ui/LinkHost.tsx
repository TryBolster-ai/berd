import {
  type ComponentProps,
  createContext,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
} from "react";

/**
 * Whoever can show a page or a file beside what a link stands in, such as Bolster HQ's panel
 * beside a coding conversation. Links used to leave for the person's own browser from each
 * place in its own way. Now each place asks here first, and what it did before is what happens
 * when nobody is here or the answer is no. Classic Berd has no host, so nothing changes there.
 */
export interface LinkHost {
  /** Shows a page beside what the link stands in. False when it does not. */
  openPage(address: string): boolean;
  /** Shows a file. `isAsked` is false when the agent just wrote it and nobody pressed. */
  openFile(path: string, isAsked: boolean): boolean;
}

const LinkHostContext = createContext<LinkHost | null>(null);

export function LinkHostProvider({
  host,
  children,
}: {
  host: LinkHost | null;
  children: ReactNode;
}) {
  return (
    <LinkHostContext.Provider value={host}>{children}</LinkHostContext.Provider>
  );
}

export function useLinkHost(): LinkHost | null {
  return useContext(LinkHostContext);
}

/**
 * Asks the host about a pressed link. True when the press was dealt with: shown by the host, or
 * with Cmd in the person's own browser. When false, the place goes on as it does without a host,
 * with its question about unknown sites.
 *
 * With Cmd there is no question: whoever holds the key chose where it opens. Ctrl counts too,
 * for keyboards without Cmd. On a Mac it makes a right click, which presses nothing.
 *
 * Only web pages. Mail, telephone and links to conversations never go to a host.
 */
export function useLinkPress(): (
  address: string,
  event?: { metaKey: boolean; ctrlKey: boolean },
) => boolean {
  const host = useLinkHost();
  return useCallback(
    (address, event) => {
      if (!host || !/^\s*https?:/i.test(address)) return false;
      if (!event?.metaKey && !event?.ctrlKey) return host.openPage(address);
      void openInOwnBrowser(address);
      return true;
    },
    [host],
  );
}

type LinkProps = Pick<ComponentProps<"a">, "title" | "onAuxClick">;

/**
 * What a link gets besides its press while there is a host, and nothing without one.
 *
 * The whole address shows on hover, also over a title that the agent gave the link: nobody is
 * asked before a page opens beside, so this is where to see where it leads. A middle click is
 * a press like any other, because in a browser that is how a page opens beside.
 */
export function useLinkProps(): (address: string) => LinkProps | undefined {
  const hasHost = useLinkHost() !== null;
  return useCallback(
    (address) =>
      hasHost ? { title: address, onAuxClick: pressOnMiddleClick } : undefined,
    [hasHost],
  );
}

function pressOnMiddleClick(event: MouseEvent<HTMLElement>) {
  if (event.button !== 1) return;
  event.preventDefault();
  event.currentTarget.click();
}

async function openInOwnBrowser(address: string) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(address);
  } catch (error) {
    console.error("[linkHost] openUrl failed:", error);
  }
}
