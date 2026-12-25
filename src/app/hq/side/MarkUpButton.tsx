import { useState } from "react";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { useHasBrowser } from "../browser/pages";
import { wordsOf } from "../failure";
import type { Markable } from "./inPanel";
import { beginMarking, useMarking } from "./marking";
import { showTab, type TabKey } from "./side";

/** Takes a picture of what is in front, to draw on and to hand to the agent. While something
    is being marked up already it leads back to that, so that nothing drawn is lost by
    pressing it on another tab. */
export function MarkUpButton({
  changeId,
  tab,
  markable,
  onProblem,
}: {
  changeId: string;
  tab: TabKey;
  /** null while there is nothing to take a picture of. */
  markable: Markable | null;
  onProblem: (words: string) => void;
}) {
  // It is the app that shows pages which also takes the pictures.
  const canTakePictures = useHasBrowser();
  const [isBusy, setBusy] = useState(false);
  const marking = useMarking(changeId);
  if (!canTakePictures) return null;

  const begin = async () => {
    if (marking) return showTab(changeId, marking.tab);
    if (!markable) return;
    setBusy(true);
    onProblem("");
    try {
      const picture = await markable.takePicture();
      // Nothing takes its place by itself while somebody draws on it.
      showTab(changeId, tab);
      beginMarking(changeId, { tab, of: markable.of }, picture);
    } catch (error) {
      onProblem(wordsOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      aria-label="Mark up"
      kind="quiet"
      icon="highlighter"
      className="shrink-0"
      disabled={isBusy || marking?.tab === tab || (!marking && !markable)}
      title={
        marking && marking.tab !== tab
          ? "Back to what you are marking up"
          : "Draw on it for the agent"
      }
      onClick={() => void begin()}
    >
      {/* A narrow panel keeps the room for its tabs. */}
      <span className="@max-lg/side:hidden">Mark up</span>
    </Button>
  );
}
