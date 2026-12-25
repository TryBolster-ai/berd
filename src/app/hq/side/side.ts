import { create } from "zustand";
import { closePage, closePagesOf } from "../browser/pages";
import { useBrowser } from "../browser/store";
import { endMarking, markingOf } from "./marking";
import { filePage, openedIn, type TabKey, tabOf } from "./tabs";
import { liesOver } from "./usePanelSize";

export type { TabKey } from "./tabs";

/** What the panel beside the conversation of a change shows. */
export interface Side {
  isOpen: boolean;
  front: TabKey;
  /** The tabs with an ✕: pages and files, in the order they were opened. */
  opened: TabKey[];
  /** Files whose tab the person closed. One that the agent goes on writing does not come back
      by itself, as in the chat's own viewer, until the person opens it again. */
  dismissed: TabKey[];
  /** What was in front, the latest at the end. Not what is gone. */
  seen: TabKey[];
  /** The person closed it. Nothing opens it by itself any more, until they open it again. */
  wasClosed: boolean;
  /** The person picked what is in front. Nothing takes its place by itself. */
  isChosen: boolean;
}

const NEW: Side = {
  isOpen: false,
  front: "preview",
  opened: [],
  dismissed: [],
  seen: [],
  wasClosed: false,
  isChosen: false,
};

/** The panel of each change, by its id. Only in memory: what is open there can be an address
    with a sign-in in it. */
const useSides = create<Record<string, Side>>(() => ({}));

export const sideOf = (changeId: string): Side =>
  useSides.getState()[changeId] ?? NEW;

export const useSide = (changeId: string): Side =>
  useSides((s) => s[changeId] ?? NEW);

const change = (changeId: string, next: (side: Side) => Partial<Side>) =>
  useSides.setState({
    [changeId]: { ...sideOf(changeId), ...next(sideOf(changeId)) },
  });

const isOpened = (tab: TabKey) => openedIn(tab) !== null;
const without = (tabs: TabKey[], tab: TabKey) => tabs.filter((t) => t !== tab);
const withTab = (tabs: TabKey[], tab: TabKey) =>
  tabs.includes(tab) || !isOpened(tab) ? tabs : [...tabs, tab];
const inFront = ({ opened, seen }: Side, tab: TabKey) => ({
  front: tab,
  opened: withTab(opened, tab),
  seen: [...without(seen, tab), tab],
});

/** The change whose tab in front gets the keyboard as soon as it is drawn. */
export const useWantsKeyboard = create<{ changeId: string | null }>(() => ({
  changeId: null,
}));
/** For whatever took the place of a tab, or was one, and is gone now. The keyboard would
    otherwise be nowhere. */
export const leadToTab = (changeId: string) =>
  useWantsKeyboard.setState({ changeId });

/** The person asked for it: opens the panel, and it counts as chosen. The keyboard goes
    along. It would otherwise stay where the press was, or nowhere. */
export function showTab(changeId: string, tab: TabKey) {
  change(changeId, (side) => ({
    ...inFront(side, tab),
    dismissed: without(side.dismissed, tab),
    isOpen: true,
    isChosen: true,
    wasClosed: false,
  }));
  leadToTab(changeId);
}

/** Nobody asked: a document the agent wrote, or a preview that started by itself. It gets its
    tab unless the person closed that one before. It comes to the front only when the panel is
    closed or shows nothing the person chose, and never opens a panel that the person closed.
    The keyboard stays where it is, because somebody may be writing.

    In a narrow window it is only the first thing they see when they open the panel. It used
    to open there too, over the message box and over what the agent asks. */
export function offerTab(changeId: string, tab: TabKey) {
  if (sideOf(changeId).dismissed.includes(tab)) return;
  change(changeId, (side) =>
    side.isOpen && side.isChosen
      ? { opened: withTab(side.opened, tab) }
      : {
          ...inFront(side, tab),
          isOpen: side.isOpen || !(side.wasClosed || liesOver()),
          isChosen: false,
        },
  );
}

/** Pressed ✕ on a tab. What is in it ends too. */
export function closeTab(changeId: string, tab: TabKey) {
  const opened = openedIn(tab);
  if (!opened) return;
  takeAway(changeId, tab);
  if ("file" in opened)
    change(changeId, ({ dismissed }) => ({
      dismissed: [...without(dismissed, tab), tab],
    }));
  closePage("page" in opened ? opened.page : filePage(changeId, opened.file));
  leadToTab(changeId);
}

/** The one after it comes to the front, or the one before it. Behind the last of them it is
    the fixed tab that the person looked at before. A picture that was marked up in it goes
    along, because nobody would get back to it. */
function takeAway(changeId: string, tab: TabKey) {
  const { opened, seen, front } = sideOf(changeId);
  const at = opened.indexOf(tab);
  if (at < 0) return;
  const rest = { opened: without(opened, tab), seen: without(seen, tab) };
  const next =
    rest.opened[at] ??
    rest.opened[at - 1] ??
    rest.seen.findLast((t) => !isOpened(t)) ??
    NEW.front;
  change(changeId, (side) =>
    front === tab
      ? { ...inFront({ ...side, ...rest }, next), isChosen: false }
      : rest,
  );
  if (markingOf(changeId)?.tab === tab) endMarking(changeId);
}

/** @param by `hq` makes room for the message box in a narrow window. That does not count as
    closed by the person. */
export function closeSide(changeId: string, by: "person" | "hq") {
  if (!sideOf(changeId).isOpen) return;
  change(changeId, ({ wasClosed }) => ({
    isOpen: false,
    wasClosed: wasClosed || by === "person",
  }));
}

/** The change is taken off this computer: its pages end, and what was marked up is gone. */
export function forgetSide(changeId: string) {
  closePagesOf(changeId);
  endMarking(changeId);
  useSides.setState(({ [changeId]: _gone, ...others }) => others, true);
}

// A page also ends by itself, for example when a sign-in is done, and its tab goes with it.
useBrowser.subscribe(({ pages }, before) => {
  if (pages === before.pages) return;
  for (const page of before.pages)
    if (!pages.some(({ id }) => id === page.id))
      takeAway(page.changeId, tabOf(page));
});
