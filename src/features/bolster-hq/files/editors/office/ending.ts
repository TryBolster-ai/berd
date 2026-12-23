import { toast } from "sonner";
import type { StoreApi } from "zustand";
import { type HqFile, titleOf } from "../../types";
import type { Run } from "./run";
import type { OfficeView } from "./session";

/* How an open file comes to its end without anything of what was typed getting lost. */

const RETRY_MS = 1_500;
/** How long the last words may take when it has to end now, and how often it looks. */
const LAST_WORDS_MS = 1_500;
const LOOK_MS = 50;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createEnding({
  file,
  readOnly,
  view,
  now,
}: {
  file: HqFile;
  readOnly: boolean;
  view: StoreApi<OfficeView>;
  /** The editor that runs at the moment. */
  now: () => Run | null;
}) {
  const sayLost = () =>
    void toast.error(
      `Your last changes to ${titleOf(file)} could not be saved.`,
    );

  return {
    /** Resolves when nothing here is still needed. That can take as long as HQ cannot be
        reached, because until then this tab has the only copy of what was typed last. */
    async finish() {
      for (;;) {
        const { saver, list } = now() ?? {};
        const { phase, notice } = view.getState();
        if (!saver || !list || phase !== "open") return;
        if (notice === "stranded") return sayLost();
        let isThere = false;
        try {
          await saver.handOver();
          isThere = true;
          // Others can write the file, but what was typed here has to get to them.
          if (!readOnly && !list.hasOtherEditors()) await saver.flush();
          return;
        } catch (err) {
          console.error("[files]", err);
          // The server has it, and the next one who opens the file writes it.
          if (isThere) return;
        }
        await wait(RETRY_MS);
      }
    },

    /** Leaves the list to the editor that takes its place. What is on its way gets there
        first, if HQ still takes it. */
    async handOverList() {
      const { list, saver, frame } = now() ?? {};
      if (!list || !saver || !frame) return;
      frame.tell("setReadOnly", true);
      const end = Date.now() + LAST_WORDS_MS;
      while (saver.isUnsent() && !list.isOver() && Date.now() < end)
        await wait(LOOK_MS);
      list.stop();
    },

    /** What did not get there becomes a file of its own. */
    async saveRest() {
      if (view.getState().phase !== "open") return;
      await now()
        ?.saver?.rescue()
        .catch((err) => {
          console.error("[files]", err);
          sayLost();
        });
    },
  };
}
