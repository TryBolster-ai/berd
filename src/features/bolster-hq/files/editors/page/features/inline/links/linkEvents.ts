import type { Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { loneAddress, openAddress } from "./addresses";
import { linkAt, linkState, setLink } from "./linkState";
import { choicesFor, choose, closeChoices, offerChoices } from "./pasted";

/* Long enough that moving over a page does not open cards, and short enough to go
   from the link to its card. */
const OPEN_MS = 350;
const CLOSE_MS = 250;

/** A link of the text itself, not one inside a card or a shown file. The text of a page
    that can only be read is not editable either, and its links count. */
const linkUnder = (target: EventTarget | null) => {
  const link =
    target instanceof Element
      ? target.closest<HTMLAnchorElement>("a[href]")
      : null;
  const fixed = link?.closest('[contenteditable="false"]');
  return fixed && !fixed.classList.contains("b-page") ? null : link;
};

/** The card of a link opens under a mouse that rests, and a click follows the link. */
export function linkMouse(editor: Editor): Plugin {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = (link: HTMLAnchorElement | null, ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!editor.isDestroyed) linkState.set(editor, { hovered: link });
    }, ms);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons !== 0) return;
    const { hovered, editing } = linkState.get(editor);
    const target = e.target as Element;
    if (target.closest?.(".b-link-card")) return clearTimeout(timer);
    const link = editor.view.dom.contains(target) ? linkUnder(target) : null;
    if (link && link !== hovered && !editing) later(link, OPEN_MS);
    else if (link) clearTimeout(timer);
    else if (hovered) later(null, CLOSE_MS);
    else clearTimeout(timer);
  };
  // Someone who goes on typing does not want a card over the next line.
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as Element).closest?.(".b-link-card")) return;
    clearTimeout(timer);
    if (linkState.get(editor).hovered) linkState.set(editor, { hovered: null });
  };
  return new Plugin({
    view: () => {
      // Not only in the page, as the card has to close when the mouse leaves it.
      document.addEventListener("pointerover", onMove);
      document.addEventListener("keydown", onKey);
      return {
        destroy: () => {
          clearTimeout(timer);
          document.removeEventListener("pointerover", onMove);
          document.removeEventListener("keydown", onKey);
        },
      };
    },
    props: {
      // The editor would select the whole line for a click with Mod, and here that key
      // asks for a new tab.
      handleClick: (_view, _pos, event) =>
        (event.metaKey || event.ctrlKey) && linkUnder(event.target) !== null,
      handleDOMEvents: {
        click(_view, event) {
          const link = linkUnder(event.target);
          if (!link) return false;
          // Never by the browser itself, which would leave HQ.
          event.preventDefault();
          // Asked of the browser and not of the editor, which on a phone still has what
          // was selected before this tap, and the link used to do nothing then.
          const isChoosing =
            event.shiftKey || Boolean(document.getSelection()?.toString());
          if (!isChoosing) {
            clearTimeout(timer);
            linkState.set(editor, { hovered: null });
            openAddress(link.getAttribute("href") ?? "", event);
          }
          return true;
        },
      },
    },
  });
}

/** Pasting an address over words links them. Alone, it becomes a link that offers to
    be something else. */
export function linkPaste(editor: Editor): Plugin {
  return new Plugin({
    props: {
      handlePaste(view, event) {
        const url = loneAddress(
          event.clipboardData?.getData("text/plain") ?? "",
        );
        const { from, to, empty, $from, $to } = view.state.selection;
        if (!url || $from.parent.type.spec.code || !$from.parent.isTextblock)
          return false;
        if (!empty) {
          if (!$from.sameParent($to)) return false;
          setLink(editor, { from, to }, url);
          return true;
        }
        const { tr, schema } = view.state;
        const marks = $from.marks().filter((m) => m.type.name !== "link");
        const link = schema.marks.link.create({ href: url });
        tr.insert(from, schema.text(url, [...marks, link]));
        view.dispatch(tr.scrollIntoView().setMeta("uiEvent", "paste"));
        offerChoices(editor, url, { from, to: from + url.length });
        return true;
      },
      handleKeyDown(_view, event) {
        const { pasted } = linkState.get(editor);
        if (!pasted || event.isComposing) return false;
        const { url, active } = pasted;
        const count = choicesFor(url).length;
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step && !event.shiftKey) {
          const next = active < 0 && step < 0 ? count - 1 : active + step;
          linkState.set(editor, {
            pasted: { url, active: (next + count) % count },
          });
          return true;
        }
        if (event.key === "Enter" && active >= 0) {
          choose(editor, active);
          return true;
        }
        const isKeyAlone = ["Shift", "Meta", "Control", "Alt"].includes(
          event.key,
        );
        if (!isKeyAlone) closeChoices(editor);
        return event.key === "Escape";
      },
    },
  });
}

/** What is typed right after a link is not part of it. TipTap would go on linking as
    long as it finds addresses while typing. */
export const linkEnds = new Plugin({
  appendTransaction(_trs, _before, state) {
    const { empty, from, $from } = state.selection;
    if (!empty || state.storedMarks) return null;
    const marks = $from.marks();
    if (!marks.some((m) => m.type.name === "link")) return null;
    return linkAt(state, from)?.to === from
      ? state.tr.setStoredMarks(marks.filter((m) => m.type.name !== "link"))
      : null;
  },
});
