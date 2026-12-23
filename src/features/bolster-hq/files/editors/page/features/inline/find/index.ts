import type { PageFeature } from "../../types";
import { FindInPage } from "./FindBar";
import { Find } from "./finding";
import "./find.css";

export const find: PageFeature = {
  extensions: () => [Find],
  Overlay: FindInPage,
};
