import { type KeyboardEvent, useEffect, useRef } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { cn } from "@/shared/lib/cn";
import { type Page, pageName } from "../browser/page";
import { pageOf, useBrowser } from "../browser/store";
import { usePages } from "../browser/pages";
import {
  closeTab,
  showTab,
  type TabKey,
  useSide,
  useWantsKeyboard,
} from "./side";
import { FIXED, openedIn } from "./tabs";

/** For the panel under the row, which says which tab it belongs to. */
export const PANEL_ID = "hq-side-tab";
export const tabId = (tab: TabKey) => `hq-side-tab-${tab}`;

const NAMES: Record<(typeof FIXED)[number], string> = {
  preview: "Preview",
  design: "Design",
  changes: "Changes",
  terminal: "Terminal",
};

interface Tab {
  key: TabKey;
  name: string;
  /** For what somebody opened. The three that are always there are only words. */
  icon?: FaIconName;
  isBusy?: boolean;
  title?: string;
}

function tabFor(key: TabKey, pages: Page[]): Tab {
  const opened = openedIn(key);
  if (!opened) return { key, name: NAMES[key as (typeof FIXED)[number]] };
  if ("file" in opened) {
    const name = opened.file.split("/").at(-1) ?? "";
    return { key, name, icon: "file", title: opened.file };
  }
  const page = pages.find(({ id }) => id === opened.page);
  const name = page ? pageName(page) : "New page";
  return {
    key,
    name,
    icon: "globe",
    isBusy: page?.loading,
    title: page?.address ? `${name}\n${page.address}` : name,
  };
}

/** The tabs of the panel in one row, which scrolls when there are many. A real list of tabs:
    one of them is reached with Tab, the arrow keys, Home and End go through all of them, and
    Backspace closes a page or a file. */
export function TabStrip({
  changeId,
  isRunning,
}: {
  changeId: string;
  /** The app of the change runs, whatever is in front. */
  isRunning: boolean;
}) {
  const { front, opened } = useSide(changeId);
  const pages = usePages(changeId);
  const tabs = [...FIXED, ...opened].map((key) => tabFor(key, pages));
  const inFront = useRef<HTMLButtonElement>(null);
  useKeyboardWhenAsked(changeId, front, inFront);
  useInView(inFront, front);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = tabs.findIndex(({ key }) => key === front);
    const to = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (to !== undefined)
      showTab(changeId, tabs[(to + tabs.length) % tabs.length].key);
    else if (e.key === "Backspace" || e.key === "Delete")
      closeTab(changeId, front);
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="tablist"
      aria-label="Beside the conversation"
      onKeyDown={onKeyDown}
      className="flex min-w-0 items-stretch self-stretch overflow-x-auto b-no-scrollbar px-1"
    >
      {tabs.map(({ key, name, icon, isBusy, title }, i) => {
        const isFront = key === front;
        const isPreviewRunning = key === "preview" && isRunning;
        return (
          <div
            key={key}
            role="presentation"
            className={cn(
              "group/tab relative flex shrink-0 items-center",
              // What is always there, and then what somebody opened.
              i === FIXED.length &&
                "ml-1.5 pl-1.5 before:absolute before:left-0 before:h-4 before:w-px before:bg-(--b-line-card)",
            )}
          >
            <button
              ref={isFront ? inFront : undefined}
              type="button"
              role="tab"
              id={tabId(key)}
              aria-selected={isFront}
              aria-controls={isFront ? PANEL_ID : undefined}
              aria-label={isPreviewRunning ? "Preview, running" : undefined}
              title={title}
              tabIndex={isFront ? 0 : -1}
              onClick={() => showTab(changeId, key)}
              className={cn(
                // The ring stays inside: the row cuts off what reaches out of it.
                "flex h-7 my-auto items-center gap-1.5 rounded-sm text-xs font-medium focus-visible:ring-inset",
                icon ? "max-w-44 pl-2 pr-7" : "px-2",
              )}
              style={{
                color: isFront ? "var(--b-pitch)" : "var(--b-pitch-600)",
              }}
            >
              {icon && (
                <FaIcon
                  name={isBusy ? "refresh" : icon}
                  spin={isBusy}
                  className="w-3 h-3 shrink-0"
                />
              )}
              <span className="truncate">{name}</span>
              {isPreviewRunning && (
                <span className="size-1.5 rounded-full bg-status-added" />
              )}
            </button>
            {icon && (
              // Not on the way of Tab: Backspace on the tab does the same.
              <button
                type="button"
                tabIndex={-1}
                aria-label={`Close ${name}`}
                title="Close"
                onClick={() => closeTab(changeId, key)}
                className="absolute right-1.5 grid size-5 place-items-center rounded-sm b-hover-btn"
                style={{ color: "var(--b-pitch-600)" }}
              >
                <FaIcon name="x" className="w-2.5 h-2.5" />
              </button>
            )}
            {isFront && (
              <span
                className="absolute inset-x-2 bottom-0 h-0.5 rounded-full"
                style={{ background: "var(--b-pitch)" }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The row scrolls to the tab in front, also when the panel gets narrower or the page in it
    says how it is called. */
function useInView(tab: { current: HTMLElement | null }, front: TabKey) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: another tab is another element
  useEffect(() => {
    const button = tab.current;
    if (!button) return;
    // With the ✕ beside it.
    const whole = button.parentElement ?? button;
    const show = () =>
      whole.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    show();
    const watch = new ResizeObserver(show);
    watch.observe(whole);
    const row = whole.parentElement;
    if (row) watch.observe(row);
    return () => watch.disconnect();
  }, [tab, front]);
}

/** Whoever asked for another tab goes on from there. On a new empty page the cursor goes into
    the address field, and that is where they go on. */
function useKeyboardWhenAsked(
  changeId: string,
  front: TabKey,
  tab: { current: HTMLButtonElement | null },
) {
  const isAsked = useWantsKeyboard((s) => s.changeId === changeId);
  useEffect(() => {
    if (!isAsked) return;
    useWantsKeyboard.setState({ changeId: null });
    const opened = openedIn(front);
    const page = opened && "page" in opened && pageOf(opened.page);
    const isForItsAddress =
      page && useBrowser.getState().wantsAddress === page.id;
    if (!isForItsAddress) tab.current?.focus({ preventScroll: true });
  }, [isAsked, front, tab]);
}
