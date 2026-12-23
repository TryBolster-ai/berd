import type { PageFeature } from "../../types";
import { Paste } from "./paste";
import { PlainPaste } from "./plain";

export const paste: PageFeature = { extensions: () => [PlainPaste, Paste] };
