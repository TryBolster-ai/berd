import { create } from "zustand";
import { canDo } from "../../../../../types";
import type { OpenPage } from "../../types";

/**
 * How someone works in a page, as in Google Docs: they change it, they suggest
 * changes for others to accept, or they read it as it will be when every suggestion
 * is accepted.
 */
export type Mode = "editing" | "suggesting" | "viewing";

/** Kept until HQ is closed, and only for this person. */
export const useModes = create<Record<string, Mode>>(() => ({}));

/** Someone who may comment but not change. The server refuses anything from them that
    is not a suggestion, see server/files/suggestedOnly.mjs. */
export const mayOnlySuggest = (page: OpenPage) =>
  !page.readOnly && !canDo(page.file(), "editor");

export const modesFor = (page: OpenPage): Mode[] =>
  page.readOnly
    ? []
    : mayOnlySuggest(page)
      ? ["suggesting", "viewing"]
      : ["editing", "suggesting", "viewing"];

/** "reading" is for a page they may only look at. It shows what is suggested, as what
    they read may still change. */
export const pickMode = (
  page: OpenPage,
  chosen: Mode | undefined,
): Mode | "reading" => {
  const modes = modesFor(page);
  if (modes.length === 0) return "reading";
  return chosen && modes.includes(chosen) ? chosen : modes[0];
};
export const modeOf = (page: OpenPage) =>
  pickMode(page, useModes.getState()[page.id]);

export const setMode = (page: OpenPage, mode: Mode) =>
  useModes.setState({ [page.id]: mode });
