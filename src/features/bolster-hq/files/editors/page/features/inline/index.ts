import { titleKeys } from "../../header/title/titleKeys";
import type { PageFeature } from "../types";
import { AfterSpace } from "./common/afterSpace";
import { HeldText } from "./common/held";
import { find } from "./find";
import { links } from "./links";
import { marks } from "./marks";
import { mentions } from "./mentions";
import { paste } from "./paste";
import { emoji, suggest } from "./suggest";
import { toolbar } from "./toolbar";
import "./common/common.css";

/** Everything inside a line of text: its looks, links, mentions, finding and pasting. */
export const inline: PageFeature[] = [
  { extensions: () => [HeldText, AfterSpace] },
  toolbar,
  marks,
  ...links,
  suggest,
  emoji,
  mentions,
  paste,
  find,
  titleKeys,
];
