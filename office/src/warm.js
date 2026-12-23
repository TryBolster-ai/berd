/* Fetches what the editors need before anybody opens a file, so that the first one opens
   as fast as the second. Only the large files, which are nearly all of it, and all of
   them come from the browser's cache afterwards. The rest is small and comes with them.

   The browser only finds them there under the very same address. So these are written as
   the editors ask for them, with their odd slashes and question marks. */

const VERSION = new URL("../", import.meta.url);

const EDITORS = {
  document: { sdk: "word", app: "documenteditor", isWithCode: true },
  sheet: { sdk: "cell", app: "spreadsheeteditor", isWithCode: false },
  slides: { sdk: "slide", app: "presentationeditor", isWithCode: true },
};
/** What most files are written in, and what stands in for Arial, Calibri and Times. */
const FONTS = ["Arimo", "Carlito", "Tinos"].flatMap((font) =>
  ["Regular", "Bold", "Italic", "BoldItalic"].map(
    (style) => `editors/fonts//fonts/${font}-${style}.ttf`,
  ),
);
const FOR_ALL = [
  "converter/x2t.js",
  "converter/x2t.wasm",
  "editors/sdkjs/common/libfont/engine/fonts.wasm",
];

export const largeFiles = (kinds) => [
  ...FOR_ALL,
  ...kinds.flatMap((kind) => {
    const { sdk, app, isWithCode } = EDITORS[kind];
    const main = `editors/web-apps/apps/${app}/main`;
    return [
      `editors/sdkjs/${sdk}/sdk-all-min.js`,
      `editors/sdkjs/${sdk}/sdk-all.js?`,
      `${main}/app.js`,
      ...(isWithCode ? [`${main}/code.js`] : []),
    ];
  }),
  ...FONTS,
];

/** One after the other, so that whatever the person does meanwhile goes first. */
export async function warm(kinds) {
  for (const name of largeFiles(kinds)) {
    const answer = await fetch(new URL(name, VERSION), { priority: "low" });
    // Only what was read to its end is kept.
    await answer.blob();
  }
}
