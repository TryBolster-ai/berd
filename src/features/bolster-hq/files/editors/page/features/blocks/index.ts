import type { PageFeature } from "../types";
import "./looks/looks.css";
import "./looks/boxes.css";
import "./code/code.css";
import { BlockCommands } from "./commands";
import { CodeColors, codeView } from "./code/view";
import { handle } from "./handle";
import { EraseText } from "./keys/eraseText";
import { BlockKeys, LastColor } from "./keys/Keys";
import { base } from "./looks/base";
import { calloutView } from "./looks/callout";
import { columnView } from "./looks/columns";
import { Hints } from "./looks/hints";
import { openToggles } from "./looks/openToggles";
import { todoView } from "./looks/todo";
import { toggleView } from "./looks/toggle";
import { Pickers } from "./looks/Pickers";
import { PasteBlocks, PlaceForPaste } from "./paste";
import { BoxSelect } from "./select/BoxSelect";
import { SelectBlocks } from "./select/plugin";
import { StayInBlock } from "./select/stay";
import { slash } from "./slash";
import { useSpots } from "./spots";
import { TypingRules } from "./typing/rules";

/** What each block looks like, also for someone who may only read. */
const looks: PageFeature = {
  extend: {
    details: (e, page) => toggleView(e, openToggles(page.id)),
    taskItem: todoView,
    callout: calloutView,
    column: columnView,
    codeBlock: codeView,
  },
  extensions: () => [CodeColors],
  Overlay: Pickers,
};
/** Someone who may only read can be sent a link to a block too. */
const links: PageFeature = {
  Overlay: ({ editor, page }) => {
    useSpots(editor, page);
    return null;
  },
};

const writing: PageFeature = {
  extensions: (page) =>
    page.readOnly
      ? []
      : [
          BlockCommands.configure({ page }),
          BlockKeys,
          LastColor,
          EraseText,
          TypingRules,
          Hints,
          SelectBlocks,
          PlaceForPaste,
          PasteBlocks,
          StayInBlock,
        ],
  Overlay: BoxSelect,
};

/** Writing and arranging blocks: the first set takes TipTap's own keys away, which the
    others then bring back as people know them from Notion. */
export const blocks: PageFeature[] = [
  base,
  looks,
  links,
  writing,
  slash,
  handle,
];
