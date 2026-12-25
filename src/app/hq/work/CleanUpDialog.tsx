import { useQuery } from "@tanstack/react-query";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted, plural, useAction } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { openProduct } from "@/features/bolster-hq/products/useProducts";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { pathExists } from "@/shared/api/system";
import { cleanUp } from "../cleanUp";
import { wordsOf } from "../failure";
import type { LocalWork } from "../localWork";
import { linesOf, neverSent } from "../workFolder";
import type { Standing } from "./whereItStands";

/** Asks before a folder is taken away, and says what would be gone with it. When that
    cannot be found out, it says so instead of calling the folder empty. A change that is
    still coded here stops for everybody by that (`cleanUp`), so that is said too. */
export function CleanUpDialog({
  changeId,
  work,
  standing,
  baseBranch = "main",
  onClose,
}: {
  changeId: string;
  work: LocalWork;
  /** null when HQ does not show the change any more. */
  standing: Standing | null;
  baseBranch?: string;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  const { folder, productId } = work;
  const lost = useQuery({
    queryKey: ["hq-code-lost", folder, work.sent],
    enabled: Boolean(folder),
    // What was true when the dialog was open the last time is not what counts now.
    gcTime: 0,
    staleTime: 0,
    queryFn: async () => {
      if (!(await pathExists(folder))) return 0;
      const { added, removed } = linesOf(await neverSent(work, baseBranch));
      return added + removed;
    },
  });
  const looking = Boolean(folder) && lost.isPending;

  return (
    <HqDialog
      title="Take it off this computer?"
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={busy || looking}
            onClick={async () => {
              const done = await run(async () => {
                try {
                  await cleanUp(changeId);
                } catch (err) {
                  throw new Error(wordsOf(err));
                }
              });
              if (!done) return;
              onClose();
              openProduct(productId, { tab: "code", codingId: undefined });
            }}
          >
            Take it off
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          Its folder and what the agent did in it are removed from this
          computer. The change in HQ and what was sent to GitHub stay.
        </p>
        {standing === "here" && (
          <p>Nobody goes on with it then, until somebody starts it again.</p>
        )}
        {looking && <BusyLine>Looking for work that was never sent</BusyLine>}
        {lost.data === 0 && <p>Everything in it was sent.</p>}
        {Boolean(lost.data) && (
          <p role="alert" style={{ color: "var(--b-danger-ink)" }}>
            {plural(lost.data ?? 0, "changed line")} in it{" "}
            {lost.data === 1 ? "was" : "were"} never sent and will be gone.
          </p>
        )}
        {lost.error && (
          <p role="alert" style={{ color: "var(--b-danger-ink)" }}>
            HQ could not see whether something in it was never sent.{" "}
            {wordsOf(lost.error)}
          </p>
        )}
        {folder && <Muted className="block break-all">{folder}</Muted>}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
