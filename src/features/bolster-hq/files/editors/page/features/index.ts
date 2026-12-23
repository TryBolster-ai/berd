import { blocks } from "./blocks";
import { database } from "./database";
import { inline } from "./inline";
import { media } from "./media";
import { tables } from "./tables";
import { together } from "./together";
import type { PageFeature } from "./types";

/** Everything the page editor can do. Where two answer the same key, the one with the
    higher `priority` in its extension goes first, not the one that is first here. */
export const FEATURES: PageFeature[] = [
  ...blocks,
  ...inline,
  ...media,
  ...tables,
  ...database,
  ...together,
];
