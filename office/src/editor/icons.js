/* Icons that the editors forgot to bring.

   Most of their icons come from a set of drawings inside the page. A few still ask for
   pictures that are in no release: how text goes around a picture, where a page number
   stands, how a table lies, and what kind of chart it is. People saw empty squares to
   choose from. The set has those drawings too, so they are taken from there, in the
   colour of the words around them. */

/** What a button for one of them has beside the name of its drawing. */
const ASKING = ["options__icon", "svgicon"];
const NAMED =
  /^(btn-(wrap|table-align|page-number|drop)-|btn-(table-flow|none)$|chart-)/;
const SVG = "http://www.w3.org/2000/svg";
const ID = "hq-icons";

/** @param symbol one drawing of the set */
function ruleFor(symbol) {
  const looks = ["viewBox", "fill", "stroke", "stroke-linecap"]
    .filter((name) => symbol.hasAttribute(name))
    .map((name) => `${name}="${symbol.getAttribute(name)}"`);
  const drawing = `<svg xmlns="${SVG}" ${looks.join(" ")}>${symbol.innerHTML}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(drawing)}")`;
  const name = CSS.escape(symbol.id);
  // The editors say "no background" in several places, each in more words than this.
  return `${ASKING.map((one) => `.${one}.${name}`).join(",")}{background-color:currentColor!important;mask:${url} center/contain no-repeat}`;
}

/** @param frame the window that an editor runs in, once its page is there */
export function mendIcons(frame) {
  const { document } = frame;
  const style = document.createElement("style");
  style.id = ID;
  document.head.append(style);
  const draw = () => {
    const set = [...document.querySelectorAll("symbol")];
    style.textContent = set
      .filter(({ id }) => NAMED.test(id))
      .map(ruleFor)
      .join("\n");
  };
  draw();
  // Some of the set comes a moment later, such as the kinds of charts.
  new MutationObserver(draw).observe(document.body, { childList: true });
}
