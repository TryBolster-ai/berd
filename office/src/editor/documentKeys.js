/* The keys of Google Docs, beside those the editor has, which are mostly Word's. Where the
   two disagree, Word's stay: Cmd+Shift+L makes a list and does not go to the left. Only
   for raised and lowered letters the editor had the two keys the other way around than
   everybody else. */

import { openReplace } from "./replacing.js";

/** What the editor's own list of keys can do, by the names it has there:
    [action, key, with what]. */
const LISTED = [
  ["ApplyListBullet", "8", { shiftKey: true }],
  ["Superscript", "."],
  ["Subscript", ","],
  ["IncreaseFontSize", ".", { shiftKey: true }],
  ["DecreaseFontSize", ",", { shiftKey: true }],
  ["CenterPara", "E", { shiftKey: true }],
  ["RightPara", "R", { shiftKey: true }],
  ["JustifyPara", "J", { shiftKey: true }],
  ["Strikeout", "X", { shiftKey: true }],
  ["InsertFootnoteNow", "F", { altKey: true }],
];
const CODES = { ".": 190, ",": 188 };
/** Where the editor keeps the keys that somebody chose, and looks for ours. */
const STORE = "de-shortcuts";
/** Only the text itself takes these, and not the fields of dialogs. */
const OF_EDITOR = "area_id";
const NUMBERS = 1;
const FIRST_KIND = 1;
const NO_LIST = -1;

export function addDocumentKeys({ core, frame }) {
  listKeys(frame);

  const isNumbered = () =>
    core.WordControl.m_oLogicDocument
      .GetCurrentParagraph()
      ?.IsNumberedNumbering();

  /** What has a button and no entry in that list. By the place on the keyboard, as Alt
      makes another sign of a number on a Mac. */
  const keyOf = (e) => {
    const [, number] = /^Digit(\d)$/.exec(e.code) ?? [];
    if (e.shiftKey) {
      if (e.altKey) return null;
      if (e.code === "KeyH") return () => openReplace(frame);
      if (number !== "7") return null;
      return () =>
        core.put_ListType(NUMBERS, isNumbered() ? NO_LIST : FIRST_KIND);
    }
    if (!e.altKey) return null;
    if (number === "0") return () => core.put_Style("Normal");
    if (number >= 4 && number <= 6)
      return () => core.put_Style(`Heading ${number}`);
    return null;
  };
  frame.addEventListener(
    "keydown",
    (e) => {
      const work =
        (e.metaKey || e.ctrlKey) && e.target.id === OF_EDITOR && keyOf(e);
      if (!work) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      work();
    },
    true,
  );
}

/** Tells the editor in the same way as when somebody changes keys in another window. So
    its hints show them, and people can still choose others in its settings: a key that
    somebody gave to something stays with it. */
function listKeys(frame) {
  const { c_oAscDocumentShortcutType: numbers } = frame.Asc;
  const { isMacOs } = frame.AscCommon.AscBrowser;
  const idOf = (one) =>
    [one.keyCode, one.ctrlKey, one.shiftKey, one.altKey, one.commandKey].join();
  let chosen = {};
  try {
    chosen = JSON.parse(frame.localStorage.getItem(STORE)) ?? {};
  } catch {
    // The browser keeps nothing for frames, or something else wrote there.
  }
  const taken = new Set(Object.values(chosen).flat().map(idOf));
  for (const [action, key, modifiers] of LISTED) {
    const one = {
      type: action,
      keyCode: CODES[key] ?? key.charCodeAt(0),
      ctrlKey: !isMacOs,
      shiftKey: false,
      altKey: false,
      commandKey: isMacOs,
      isLocked: false,
      isHidden: false,
      ...modifiers,
    };
    if (taken.has(idOf(one))) continue;
    chosen[numbers[action]] = [...(chosen[numbers[action]] ?? []), one];
  }
  const newValue = JSON.stringify(chosen);
  try {
    frame.localStorage.setItem(STORE, newValue);
  } catch {
    // Then they only count until this file is closed.
  }
  frame.dispatchEvent(new StorageEvent("storage", { key: STORE, newValue }));
}
