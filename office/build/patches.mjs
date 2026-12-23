/* What HQ changes in the editors, and why. Each `find` has to be there exactly as often
   as `times` says, once when it says nothing. A new version of the editors where that is
   not so stops the build, instead of going out half changed. */

const ENGINES = [
  "sdkjs/word/sdk-all.js",
  "sdkjs/cell/sdk-all.js",
  "sdkjs/slide/sdk-all.js",
];

/* Fonts that many files ask for and HQ has not, with the one that comes closest. The
   first group is exactly as wide as the real one, so nothing moves. Without this the
   engine compares numbers inside the fonts and picks DejaVu Sans for Times New Roman. */
const LOOKS_LIKE = {
  Arial: "Arimo",
  Helvetica: "Arimo",
  "Liberation Sans": "Arimo",
  "Times New Roman": "Tinos",
  Times: "Tinos",
  "Liberation Serif": "Tinos",
  "Courier New": "Cousine",
  Courier: "Cousine",
  "Liberation Mono": "Cousine",
  Calibri: "Carlito",
  Cambria: "Caladea",

  "Helvetica Neue": "Arimo",
  "Arial Narrow": "Roboto Condensed",
  Inter: "Arimo",
  Aptos: "Noto Sans",
  "Aptos Display": "Noto Sans",
  "Segoe UI": "Noto Sans",
  Tahoma: "Noto Sans",
  Verdana: "DejaVu Sans",
  Georgia: "Noto Serif",
  Lato: "Carlito",
  Consolas: "Cousine",
};
/** The engine's own table has this many groups. Ours come after them. */
const OWN_GROUPS = 7;
const drawn = [...new Set(Object.values(LOOKS_LIKE))];
const groups = drawn.map((font) => JSON.stringify([font])).join(",");
const wanted = Object.entries(LOOKS_LIKE)
  .map(
    ([name, font]) =>
      `${JSON.stringify(name)}:${OWN_GROUPS + drawn.indexOf(font)}`,
  )
  .join(",");

const PAGES = ["documenteditor", "spreadsheeteditor", "presentationeditor"].map(
  (app) => `web-apps/apps/${app}/main/index.html`,
);

export const PATCHES = [
  {
    why: "The editors look like a part of HQ, see src/editor/look.css.",
    files: PAGES,
    find: "</head>",
    replace:
      '<link rel="stylesheet" href="../../../../../hq/editor/look.css"></head>',
  },
  {
    why: "No service worker. It would keep a second copy of everything in the browser, and the browser keeps these files for good already.",
    files: PAGES,
    find: 'registerServiceWorker(){if("serviceWorker"in navigator&&',
    replace: "registerServiceWorker(){if(false&&",
  },
  {
    why: "The editors may use the clipboard and the whole screen, but not the camera, the microphone or a picture of the screen.",
    files: ["web-apps/apps/api/documents/api-orig.js"],
    find: '"autoplay; camera; microphone; display-capture; clipboard-write;"',
    replace: '"clipboard-read; clipboard-write; fullscreen"',
  },
  {
    why: "An older way to allow the whole screen, about which browsers complain.",
    files: ["web-apps/apps/api/documents/api-orig.js"],
    find: 'iframe.setAttribute("allowfullscreen",""); // for IE11',
    replace: "",
  },
  {
    why: "The same.",
    files: ["web-apps/apps/api/documents/api-orig.js"],
    find: "iframe.allowFullscreen = true;",
    replace: "",
  },
  {
    why: "Fonts that HQ has not are drawn with the closest one it has.",
    files: ENGINES,
    find: '["Cambria","Caladea"]];this.FD_Ascii_Font_Like_Main={',
    replace: `["Cambria","Caladea"],${groups}];this.FD_Ascii_Font_Like_Main={`,
  },
  {
    why: "The same table, from the name in the file to the group.",
    files: ENGINES,
    find: '"Cambria":6,"Caladea":6};',
    replace: `"Cambria":6,"Caladea":6,${wanted}};`,
  },
];

/** @returns the text with every patch for this file in it */
export function patched(name, text) {
  let changed = text;
  for (const { why, files, find, replace, times = 1 } of PATCHES) {
    if (!files.includes(name)) continue;
    const found = changed.split(find).length - 1;
    if (found !== times)
      throw new Error(
        `${name} is not as expected: found ${found} times and not ${times}: ${find}\nIt is needed for this: ${why}`,
      );
    changed = changed.replaceAll(find, () => replace);
  }
  return changed;
}

export const isPatched = (name) =>
  PATCHES.some(({ files }) => files.includes(name));
