import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../../../../../../components/FaIcon";
import { keyName } from "../../../../../drive/keyNames";
import { DropMenu, type MenuEntry } from "../../../../../ui/Menu";
import { useFile } from "../../../../../useFiles";
import { readCover } from "../../../header/cover/cover";
import type { OpenPage } from "../../types";
import { backToText } from "../backToText";
import {
  type Mode,
  mayOnlySuggest,
  modesFor,
  pickMode,
  setMode,
  useModes,
} from "./mode";
import { chooseSuggestion, settleSuggestions } from "./ShowSuggestions";
import { useTellPanels } from "./useTellPanels";
import { useSuggestions } from "./useSuggestions";

const MODES: Record<Mode, { label: string; icon: FaIconName; keys: string }> = {
  editing: { label: "Editing", icon: "pencil", keys: "Mod+Alt+Shift+Z" },
  suggesting: {
    label: "Suggesting",
    icon: "message",
    keys: "Mod+Alt+Shift+X",
  },
  viewing: { label: "Viewing", icon: "eye", keys: "Mod+Alt+Shift+C" },
};

/**
 * At the top of the page: whether what this person types changes the page, suggests a
 * change or does nothing, and a way through everything that is suggested.
 *
 * It stays in view while there is something to look through or typing does something
 * else than usual, and otherwise scrolls away with the title.
 */
export function ReviewBar({
  editor,
  page,
}: {
  editor: Editor;
  page: OpenPage;
}) {
  const mode = pickMode(
    page,
    useModes((s) => s[page.id]),
  );
  const { changes, active } = useSuggestions(editor);
  useTellPanels(editor, page, changes);
  const host = useTopOf(editor);
  const hasCover = readCover(useFile(page.id)?.cover ?? null) !== null;
  useModeKeys(page);

  useEffect(() => {
    if (page.readOnly) return;
    editor.setEditable(mode !== "viewing", false);
    chooseSuggestion(editor, null);
  }, [editor, page, mode]);

  if (!host || (page.readOnly && changes.length === 0)) return null;
  const count = changes.length;
  const at = active ? changes.indexOf(active) : -1;
  const step = (by: number) => {
    const next = nextFrom(editor, changes, at, by);
    if (next) chooseSuggestion(editor, next);
  };
  return createPortal(
    <div
      className={cn(
        "b-review",
        (count > 0 || mode !== "editing") && "is-staying",
        hasCover && "is-on-cover",
      )}
    >
      <div className="b-review-bar" role="toolbar" aria-label="Suggestions">
        {count > 0 && mode !== "viewing" && (
          <>
            <span role="status" className="px-2 whitespace-nowrap">
              {at >= 0
                ? `${at + 1} of ${count}`
                : `${count} ${count === 1 ? "suggestion" : "suggestions"}`}
            </span>
            <BarButton
              icon="arrowUp"
              label="Suggestion before"
              onClick={() => step(-1)}
            />
            <BarButton
              icon="arrowDown"
              label="Next suggestion"
              onClick={() => step(1)}
            />
            {!page.readOnly && !mayOnlySuggest(page) && (
              <DropMenu entries={forAll(editor, count)}>
                <button type="button" className="b-review-button">
                  All
                  <FaIcon name="chevronDown" className="w-2.5 h-2.5" />
                </button>
              </DropMenu>
            )}
          </>
        )}
        {mode !== "reading" && (
          <DropMenu
            entries={modesFor(page).map((id) => ({
              label: MODES[id].label,
              icon: MODES[id].icon,
              keys: keyName(MODES[id].keys),
              checked: id === mode,
              onSelect: () => setMode(page, id),
            }))}
          >
            <button
              type="button"
              className={cn("b-review-button", mode !== "editing" && "is-on")}
              aria-label={`${MODES[mode].label}. Change how you work in this page`}
            >
              <FaIcon name={MODES[mode].icon} className="w-3 h-3" />
              {MODES[mode].label}
              <FaIcon name="chevronDown" className="w-2.5 h-2.5" />
            </button>
          </DropMenu>
        )}
      </div>
    </div>,
    host,
  );
}

function BarButton({
  icon,
  label,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="b-review-button px-2"
      onClick={onClick}
    >
      <FaIcon name={icon} className="w-3 h-3" />
    </button>
  );
}

const forAll = (editor: Editor, count: number): MenuEntry[] => {
  const settle = (accept: boolean) => () => {
    settleSuggestions(editor, accept, "all");
    backToText(editor);
  };
  return [
    {
      label: count === 1 ? "Accept it" : `Accept all ${count}`,
      icon: "check",
      onSelect: settle(true),
    },
    {
      label: count === 1 ? "Reject it" : `Reject all ${count}`,
      icon: "x",
      onSelect: settle(false),
    },
  ];
};

/** The next one from the one that is open, or else from where the caret is. After the
    last one it starts again. */
function nextFrom<T extends { from: number; to: number }>(
  editor: Editor,
  changes: T[],
  at: number,
  by: number,
): T | undefined {
  if (at >= 0) return changes[(at + by + changes.length) % changes.length];
  const { from } = editor.state.selection;
  return by > 0
    ? (changes.find((c) => c.from >= from) ?? changes[0])
    : (changes.findLast((c) => c.to <= from) ?? changes.at(-1));
}

/** An element before everything else that scrolls with the page, as only there it can
    stay at the top. */
function useTopOf(editor: Editor) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const scroller = editor.view.dom.closest(".b-page-scroll");
    if (!scroller) return;
    const made = document.createElement("div");
    made.className = "contents";
    scroller.prepend(made);
    setHost(made);
    return () => made.remove();
  }, [editor]);
  return host;
}

/** The same keys as in Google Docs. Not keys of the editor, which gets none while the
    page is only viewed. */
function useModeKeys(page: OpenPage) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.altKey || !e.shiftKey) return;
      const mode = modesFor(page).find(
        // The key and not the letter, which Option changes on a Mac.
        (id) => e.code === `Key${MODES[id].keys.at(-1)}`,
      );
      if (!mode) return;
      e.preventDefault();
      setMode(page, mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page]);
}
