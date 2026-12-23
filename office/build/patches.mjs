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

const pagesOf = (file) =>
  ["documenteditor", "spreadsheeteditor", "presentationeditor"].map(
    (app) => `web-apps/apps/${app}/main/${file}`,
  );
const PAGES = pagesOf("index.html");
/** Opens in a window inside the editors, for the numbers of a chart. */
const INNER_SHEET = "web-apps/apps/spreadsheeteditor/main/index_internal.html";

/* What "About" says. The licence asks for all of it: who made the editors, under which
   terms, that they were changed, and the source code of what runs here. */
const TO_ROOT = "../../../../..";
const ABOUT = [
  "Copyright Ascensio System SIA. Built by CryptPad, and changed for HQ.",
  `Free software under the <a href="${TO_ROOT}/LICENSE.txt" target="_blank">GNU Affero General Public License</a>, without any warranty.`,
  `<a href="${TO_ROOT}/source.zip" download="office-source.zip">Get the source code</a>`,
].join("<br>");

export const PATCHES = [
  {
    why: "The page around the editor hears when a script or something else that it needs does not come. Without this a file was opening for a minute and a half, and then did not open. It has to come before the first script, see src/editor/missing.js.",
    files: PAGES,
    find: "<head>",
    replace: "<head><script>parent.APP.watchParts(window)</script>",
  },
  {
    why: "The editors look like a part of HQ, see src/editor/look.css.",
    files: PAGES,
    find: "</head>",
    replace:
      '<link rel="stylesheet" href="../../../../../hq/editor/look.css"></head>',
  },
  {
    why: "The same for the small spreadsheet behind a chart, which also came without its icons, see src/editor/inner.js.",
    files: [INNER_SHEET],
    find: "</body>",
    replace:
      '<link rel="stylesheet" href="../../../../../hq/editor/look.css"><script type="module" src="../../../../../hq/editor/inner.js"></script></body>',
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
    why: "About names everyone, the licence and the source code. As they come, the editors only name Euro-Office.",
    files: pagesOf("app.js"),
    find: 'publishername:"",publisheraddr:"",publisherurl:"https://github.com/Euro-Office",supportemail:"",phonenum:"",attribution:""',
    replace: `publishername:"Euro-Office, made from ONLYOFFICE",publisheraddr:"",publisherurl:"https://github.com/Euro-Office",supportemail:"",phonenum:"",attribution:${JSON.stringify(ABOUT)}`,
  },
  {
    why: "When somebody deletes a paragraph in a cell of a table or in a shape that another person has selected, the other editor went on pointing at it, and stopped for good when it was no longer there. For paragraphs outside of those it does this already.",
    files: ENGINES,
    find: "AscCommon.CollaborativeEditing.Update_DocumentPositionsOnRemove(oDocument,Pos,1);if(Pos>0)",
    replace:
      "AscCommon.CollaborativeEditing.Update_DocumentPositionsOnRemove(oDocument,Pos,1);oDocument.private_UpdateSelectionPosOnRemove(Pos,1);if(Pos>0)",
  },
  {
    why: "CryptPad loads every picture of the file again whenever somebody changes something bigger, and waits a tenth of a second for them. The editor takes no keys meanwhile. Now it only loads those that it does not have.",
    files: ENGINES,
    find: "arrSyncImages.push(arrImages[i]);else arrAsyncImages.push(arrImages[i]);",
    replace:
      "arrSyncImages.push(arrImages[i]);else if(!(oThis.map_image_index[arrImages[i]]?.Status===ImageLoadStatus.Complete&&oThis.map_image_index[arrImages[i]].Image))arrAsyncImages.push(arrImages[i]);",
  },
  {
    why: "CryptPad takes all pictures out of what is pasted. The editors hide whole slides and shapes in one, so these could not be pasted at all. Now only pictures from the web go, see src/editor/clipboard.js.",
    files: ENGINES,
    find: '_html_format.replace(/<img[^>]+>/g,"")',
    replace:
      '_html_format.replace(/<img(?![^>]*(?:(?:doc|xsl|ppt)Data;|src="data:image))[^>]+>/g,"")',
  },
  {
    why: 'The toolbar shows each style in its own size. A big one did not fit: all headings said "Headin", and nobody could tell which was which. Now such a name is drawn as big as fits.',
    files: ["sdkjs/word/sdk-all.js"],
    find: "var contentW=par.getRange(0,0).W;",
    replace:
      "var contentW=par.getRange(0,0).W;var room=dKoefToMM*(this.STYLE_THUMBNAIL_WIDTH-15);if(contentW>room){run.SetFontSize(Math.floor(2*textPr.FontSize*room/contentW)/2);_dc.Recalculate_Page(0,true);contentW=par.getRange(0,0).W}",
  },
  ...["Before", "After"].map((side) => ({
    why: "Space above and below the lines on a slide can be a part of their height, and in every list of PowerPoint's older standard look it is. The editors read that and showed it, but saved it as none at all, so lines moved together for good.",
    files: ENGINES,
    find: `_value=spacing.${side}/.00352777778>>0;if(_value<0)_value=0;if(_value>158400)_value=158400;oThis._WriteInt1(1,_value);`,
    replace: `if(spacing.${side}Pct&&!spacing.${side})oThis._WriteInt1(0,spacing.${side}Pct);else{_value=spacing.${side}/.00352777778>>0;if(_value<0)_value=0;if(_value>158400)_value=158400;oThis._WriteInt1(1,_value)}`,
  })),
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

/** The editors' files have a line break after every few hundred letters, wherever that is.
    So one can be in the middle of what a patch looks for. */
const inAnyLines = (find) =>
  new RegExp(
    [...find].map((letter) => RegExp.escape(letter)).join("\\n?"),
    "g",
  );

/** @returns the text with every patch for this file in it */
export function patched(name, text) {
  let changed = text;
  for (const { why, files, find, replace, times = 1 } of PATCHES) {
    if (!files.includes(name)) continue;
    const place = inAnyLines(find);
    const found = [...changed.matchAll(place)].length;
    if (found !== times)
      throw new Error(
        `${name} is not as expected: found ${found} times and not ${times}: ${find}\nIt is needed for this: ${why}`,
      );
    changed = changed.replace(place, () => replace);
  }
  return changed;
}

export const isPatched = (name) =>
  PATCHES.some(({ files }) => files.includes(name));
