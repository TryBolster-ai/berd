import type { PageFeature } from "../types";
import { asking } from "./asking";
import { comments } from "./comments";
import { suggesting } from "./suggesting";

/** Working in a page with others, and with an agent. */
export const together: PageFeature[] = [asking, ...suggesting, comments];
