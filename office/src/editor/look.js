/* Makes the editor look like a part of HQ. look.css, which the build adds to each of the
   three editors, says which of HQ's colours goes where. The colours themselves come from
   HQ's page, so a change there shows here without a change in this folder. */

/** The two of the editors' own themes that come closest, for everything HQ says nothing
    about. */
export const themeId = ({ dark }) => (dark ? "theme-night" : "theme-white");

/** @param frame the window that the editor runs in
    @param theme {dark, font, colors}, see src/features/bolster-hq/files/editors/office/theme.ts */
export function dress(frame, { font, colors }) {
  const { style } = frame.document.documentElement;
  for (const [name, color] of Object.entries(colors))
    style.setProperty(`--hq-${name}`, color);
  style.setProperty("--hq-font", font);
}
