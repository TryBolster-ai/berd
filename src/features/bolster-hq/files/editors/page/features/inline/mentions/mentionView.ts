import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { STAND_INS } from "@/features/bolster-hq/files/templates/standIns";
import type { OpenPage } from "../../types";
import { NO_ACCESS, openHqFile, watchFile } from "../common/files";
import { fileIconEl, iconEl } from "../common/icons";
import { el, nodeView } from "../common/nodeView";
import { openCalendar, closeCalendarOf } from "./calendarState";
import { dayOf, dayText, fullDayText, isDay } from "./dates";
import { type MentionAttrs, mentionOfDay } from "./mentions";

type Faces = Record<MentionAttrs["kind"], Face>;
interface Face {
  /** Shows it as it is now, and again after a change, until the answer is called. */
  watch: (dom: HTMLElement, attrs: MentionAttrs) => () => void;
  open: (attrs: MentionAttrs, click?: MouseEvent) => void;
}

const say = (dom: HTMLElement, text: string, ...before: Element[]) => {
  dom.replaceChildren(...before, el("span", "b-mention-name", text));
  dom.setAttribute("aria-label", text);
};

/** Filled in when the template is used, and nothing to open before. */
function standIn(
  dom: HTMLElement,
  { name, about }: { name: string; about: string },
) {
  say(dom, `@${name}`);
  dom.title = about;
  dom.classList.add("is-stand-in");
  return () => {
    dom.title = "";
    dom.classList.remove("is-stand-in");
  };
}

const person: Face = {
  watch(dom, { id, label }) {
    let shown = "";
    if (id === STAND_INS.me.id) return standIn(dom, STAND_INS.me);
    const look = () => {
      const { people, currentUserId } = useBolsterHqStore.getState();
      const found = people.find((p) => p.id === id);
      const name = found?.name ?? label;
      dom.classList.toggle("is-me", id === currentUserId);
      dom.classList.toggle("is-gone", !found);
      if (name === shown) return;
      shown = name;
      say(dom, `@${name}`);
    };
    look();
    return useBolsterHqStore.subscribe(look);
  },
  open({ id }) {
    const { people, currentUserId, openDm } = useBolsterHqStore.getState();
    if (id !== currentUserId && people.some((p) => p.id === id))
      openDm(`person:${id}`);
  },
};

const file: Face = {
  watch: (dom, { id }) =>
    watchFile(id, (found, known) => {
      dom.classList.toggle("is-gone", known && (!found || found.trashed));
      if (!found) {
        say(dom, known ? NO_ACCESS : "…", ...(known ? [iconEl("lock")] : []));
        return;
      }
      say(dom, found.title || "Untitled", fileIconEl(found));
      dom.title = found.trashed ? "In the trash" : "";
    }),
  open: ({ id }, click) => openHqFile(id, click),
};

const date: Face = {
  watch(dom, { id }) {
    if (id === STAND_INS.today.id) return standIn(dom, STAND_INS.today);
    const look = () => {
      say(dom, `@${dayText(id)}`);
      dom.title = fullDayText(id);
    };
    look();
    // "Tomorrow" is "Today" by the time they come back to the page.
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  },
  // Its calendar needs the page, see below.
  open: () => {},
};

const FACES: Faces = { person, file, date };
/** The kind is a word in the page, where someone can have written any. */
const faceOf = ({ kind }: MentionAttrs): Face | undefined =>
  Object.hasOwn(FACES, kind) ? FACES[kind] : undefined;

/** A person, a file or a day in the text, with the name and icon it has now. */
export const mentionView = (page: OpenPage) =>
  nodeView(page, (tools) => {
    const dom = el("span", "b-page-mention");
    let stop = () => {};
    let shown = "";
    const open = (click?: MouseEvent) => {
      const attrs = tools.node().attrs as MentionAttrs;
      if (attrs.kind !== "date") return faceOf(attrs)?.open(attrs, click);
      if (!page.readOnly)
        openCalendar(tools.editor, {
          dom,
          // One for the day it is used starts from today.
          day: isDay(attrs.id) ? attrs.id : dayOf(new Date()),
          pick: (day) => {
            if (dom.isConnected) tools.change({ ...mentionOfDay(day) });
          },
        });
    };
    dom.setAttribute("role", "link");
    if (page.readOnly) dom.tabIndex = 0;
    dom.addEventListener("click", (e) => {
      // With Shift they are choosing text.
      if (!e.shiftKey) open(e);
    });
    dom.addEventListener("keydown", (e) => {
      if (e.key === "Enter") open();
    });
    return {
      dom,
      draw(node) {
        const attrs = node.attrs as MentionAttrs;
        const key = `${attrs.kind}/${attrs.id}`;
        if (key === shown) return;
        shown = key;
        stop();
        const face = faceOf(attrs);
        // Or a page would have a hole where a newer HQ shows something.
        if (!face) say(dom, `@${attrs.label}`);
        stop = face?.watch(dom, attrs) ?? (() => {});
      },
      destroy: () => {
        stop();
        closeCalendarOf(tools.editor, dom);
      },
    };
  });
