import { useState } from "react";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted, useAction } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type { Change } from "@/features/bolster-hq/products/types";
import { productApi } from "@/features/bolster-hq/products/useProducts";
import {
  CheckLines,
  GitHubButton,
} from "@/features/bolster-hq/products/work/changeParts";
import { passedChecks } from "@/features/bolster-hq/products/work/changes";
import { HqRelease } from "@/features/bolster-hq/products/work/HqRelease";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";

/** The yes of a person, with everything that was checked in sight. It is about the version
    that was on the screen when they pressed Merge: the server refuses when a newer one came
    in between. Where a check did not pass, the button says that it is merged anyway, and
    what it found stands below it, such as the files to look at closely. */
export function MergeDialog({
  change: now,
  isHq,
  onClose,
}: {
  change: Change;
  isHq: boolean;
  onClose: () => void;
}) {
  const [change] = useState(now);
  const { busy, error, run } = useAction();
  const passed = passedChecks(change);
  const merge = async () => {
    if (await run(() => productApi.merge(change, { anyway: !passed })))
      onClose();
  };
  return (
    <HqDialog
      title={passed ? "Merge it?" : "Merge it anyway?"}
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          {change.prUrl && (
            <GitHubButton url={change.prUrl}>Merge on GitHub</GitHubButton>
          )}
          <Button kind="main" disabled={busy} onClick={() => void merge()}>
            {passed ? "Merge" : "Merge anyway"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {change.checks.length ? (
          <CheckLines checks={change.checks} inFull />
        ) : (
          <Muted className="block">Nothing was checked</Muted>
        )}
        {isHq && <HqRelease change={change} />}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
