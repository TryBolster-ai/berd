import { createShow } from "./show.js";
import { clickIntoPlaces } from "./slideClicks.js";
import { fillPlaces } from "./slideInserts.js";
import { addSlideKeys } from "./slideKeys.js";
import { keepPastedLists } from "./slideLists.js";
import { lightNotes } from "./slideNotes.js";

/* What only the editor for slides gets here. Whoever may not change the file can still
   present it.
   @returns the show, see show.js */
export function setUpSlides({ core, frame, canEdit, onShow }) {
  if (canEdit) {
    addSlideKeys({ core, frame });
    clickIntoPlaces({ frame });
    keepPastedLists({ frame });
    fillPlaces({ core, frame });
  }
  lightNotes({ core, frame });
  return createShow({ core, frame, onChange: onShow });
}
