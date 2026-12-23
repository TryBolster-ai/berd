import { mendIcons } from "./icons.js";

/* The small spreadsheet that opens in a window of its own behind a chart, or for a table
   from "Insert spreadsheet". It is a page inside the editor's page, which the build adds
   this to, see build/patches.mjs.

   It came without its icons, so its toolbar was empty, and in the colours of another
   program. The icons are in the page of the big spreadsheet editor, which the browser
   keeps for good. The colours are those of the editor around it. */

const FULL_PAGE = "index.html";
const THEME = /^theme-(white|night)$/;
const SOON_MS = 50;
const around = window.parent.document;

async function bringIcons() {
  const page = await (await fetch(FULL_PAGE)).text();
  const full = new DOMParser().parseFromString(page, "text/html");
  for (const svg of full.querySelectorAll("svg:has(> symbol)"))
    document.body.append(document.adoptNode(svg));
}

/** HQ's colours, also when somebody goes from light to dark while this is open. */
function takeColors() {
  const { style } = document.documentElement;
  const from = around.documentElement.style;
  for (const name of from)
    if (name.startsWith("--hq-"))
      style.setProperty(name, from.getPropertyValue(name));
}

/** Light or dark, once this program knows what it was opened for. */
async function takeTheme() {
  while (!window.SSE?.getController("Main")?.appOptions)
    await new Promise((resolve) => setTimeout(resolve, SOON_MS));
  const { Themes } = window.Common.UI;
  const theme = [...around.body.classList].find((name) => THEME.test(name));
  if (theme && theme !== Themes.currentThemeId()) Themes.setTheme(theme);
}

const watch = (element, attribute, work) =>
  new MutationObserver(work).observe(element, { attributeFilter: [attribute] });

takeColors();
watch(around.documentElement, "style", takeColors);
void takeTheme();
watch(around.body, "class", takeTheme);
mendIcons(window);
await bringIcons();
