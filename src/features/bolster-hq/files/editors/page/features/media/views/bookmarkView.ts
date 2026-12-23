import { iconEl } from "../../inline/common/icons";
import { el, nodeView } from "../../inline/common/nodeView";
import { showPicture } from "../../inline/common/pictures";
import { openAddress, shortAddress } from "../../inline/links/addresses";
import type { OpenPage } from "../../types";
import "./web.css";

/** A website as a card. Its title and picture were read when it was added, so opening
    the page asks that website for nothing. */
export const bookmarkView = (page: OpenPage) =>
  nodeView(page, (tools) => {
    const title = el("span", "b-bookmark-title");
    const about = el("span", "b-bookmark-about");
    const address = el("span", "b-bookmark-address");
    const picture = el("span", "b-bookmark-picture");
    const card = el(
      "a",
      "b-bookmark",
      el("span", "b-bookmark-text", title, about, address),
      picture,
    );
    card.draggable = false;
    card.addEventListener("click", (e) => {
      e.preventDefault();
      if (!e.shiftKey) openAddress(String(tools.node().attrs.url ?? ""), e);
    });
    const dom = el("div", "b-bookmark-block", card);
    let shown: string | null = null;
    let release = () => {};
    return {
      dom,
      draw({ attrs }) {
        const url = String(attrs.url ?? "");
        // An address and not a link to it, so nothing but a click here opens it.
        card.setAttribute("href", /^https?:/i.test(url) ? url : "#");
        title.textContent = String(attrs.title || shortAddress(url));
        about.textContent = String(attrs.description ?? "");
        about.hidden = !attrs.description;
        address.replaceChildren(iconEl("globe", "w-3 h-3"), shortAddress(url));
        const image = String(attrs.image ?? "");
        if (image === shown) return;
        shown = image;
        release();
        release = () => {};
        picture.replaceChildren();
        picture.hidden = !image;
        if (!image) return;
        const img = el("img");
        img.alt = "";
        img.draggable = false;
        picture.append(img);
        release = showPicture(img, image, {
          onFail: () => {
            picture.hidden = true;
          },
        });
      },
      destroy: () => release(),
    };
  });
