import type { PageFeature } from "../../types";
import { inTheirColour } from "./looks";
import { ReviewBar } from "./ReviewBar";
import { ShowSuggestions } from "./ShowSuggestions";
import { SuggestionCard } from "./SuggestionCard";
import { SuggestMode } from "./SuggestMode";
import "./suggesting.css";

export const suggesting: PageFeature[] = [
  {
    extend: { insertion: inTheirColour, deletion: inTheirColour },
    extensions: (page) => [SuggestMode(page), ShowSuggestions(page)],
    Overlay: ReviewBar,
  },
  { Overlay: SuggestionCard },
];
