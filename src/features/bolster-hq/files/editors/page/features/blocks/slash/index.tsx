import { FEATURES } from "../..";
import type { PageFeature } from "../../types";
import { BLOCK_ITEMS } from "./items";
import { menuOf, Slash } from "./menu";
import { SlashMenu } from "./SlashMenu";
import "./slash.css";

/** Adding anything by typing "/", whatever part of the editor it comes from. */
export const slash: PageFeature = {
  extensions: (page) =>
    page.readOnly
      ? []
      : [
          Slash.configure({
            page,
            // Read when the menu opens, because this is itself one of them.
            items: () => FEATURES.flatMap((feature) => feature.slash ?? []),
          }),
        ],
  slash: BLOCK_ITEMS,
  Overlay: ({ editor }) => {
    const menu = menuOf(editor);
    return menu ? <SlashMenu editor={editor} menu={menu} /> : null;
  },
};
