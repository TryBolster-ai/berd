import { showAgentColor } from "./agentColor.js";
import { addDocumentKeys } from "./documentKeys.js";
import { keepWhatOthersTyped } from "./keepOthers.js";
import { bringStylesBack, keepPageInView } from "./pageWidth.js";
import { mendSwitchingOff } from "./plainLooks.js";
import { mendWritingOn } from "./writeOn.js";

/** What a document has on top of the other kinds, once it is open.
    @param frame the window that the editor runs in */
export function setUpDocument({ core, frame, canEdit }) {
  showAgentColor(frame);
  keepPageInView(frame);
  bringStylesBack(frame);
  if (!canEdit) return;
  addDocumentKeys({ core, frame });
  keepWhatOthersTyped(frame);
  mendSwitchingOff(frame);
  mendWritingOn(frame);
}
