import { createContext } from "react";
import { colorOf } from "../../screen/presence";
import type { ChangedBlock } from "./pageDiff";
import { personIn } from "./writers";

/* How a change to a page is coloured: always in the colour that person has
   everywhere else in the file. */

/** Whether changes are marked, or the page is shown as it simply was. */
export const Marked = createContext(true);

/** What happened to the block around this one. */
export const Within = createContext<ChangedBlock["change"] | null>(null);

/** Grey is for a change several people could have made. An agent has the colour of
    whoever asked it. */
export const inkOf = (author: string | null) =>
  author ? colorOf(personIn(author)) : "var(--b-pitch-500)";

/** Light enough to read the text on it, in light and in dark. */
export const wash = (author: string | null, strength: number) =>
  `color-mix(in srgb, ${inkOf(author)} ${strength}%, transparent)`;
