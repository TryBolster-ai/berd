import type { OfficeTheme } from "./conversation";

/* HQ's look for the editors. They cannot see HQ's page, so they are told which colours
   it has at this moment. Where each one goes is in office/src/editor/look.css. */

const COLORS = {
  page: "--b-page",
  surface: "--b-white",
  soft: "--b-pitch-50",
  line: "--b-line-card",
  control: "--b-line-input",
  hover: "--b-hover-wash",
  pressed: "--b-nav-active-bg",
  selected: "--b-selected-bg",
  text: "--b-pitch",
  quiet: "--b-pitch-600",
  faint: "--b-pitch-400",
  accent: "--b-blueprint",
  action: "--b-btn-primary-bg",
  "action-text": "--b-btn-primary-fg",
};

/** @param root the element of HQ that the colours are set on */
export function readTheme(root: Element, dark: boolean): OfficeTheme {
  const style = getComputedStyle(root);
  return {
    dark,
    // HQ's own font is a file on HQ's address, which the frame cannot load.
    font: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    colors: Object.fromEntries(
      Object.entries(COLORS).map(([name, variable]) => [
        name,
        style.getPropertyValue(variable).trim(),
      ]),
    ),
  };
}
