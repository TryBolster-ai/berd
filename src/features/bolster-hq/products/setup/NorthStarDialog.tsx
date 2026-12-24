import { useState } from "react";
import { usePageMissing } from "../../apps/needs";
import { HqDialog } from "../../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { useAction } from "../parts";
import type { ProductDetail } from "../types";
import { productApi } from "../useProducts";
import { Button } from "./pieces";

/** Whether it can start reading the code: it needs an AI account, and it does one
    thing at a time. */
export function useCanRead(detail: ProductDetail) {
  const missing = usePageMissing("agents");
  return !missing.length && detail.busy === null;
}

/** Types a north star, or hands the choice to the product manager when there is one to
    replace. The old one is never overwritten: weeks it counted keep its name. */
export function NorthStarDialog({
  detail,
  onClose,
}: {
  detail: ProductDetail;
  onClose: () => void;
}) {
  const { product } = detail;
  const replaces = product.spec.northStar !== null;
  const [name, setName] = useState("");
  const [why, setWhy] = useState("");
  const { busy, error, run } = useAction();
  const canRead = useCanRead(detail);
  const set = (star?: { name: string; why: string }) =>
    run(async () => {
      await productApi.setNorthStar(product.id, star);
      onClose();
    });
  return (
    <HqDialog
      title={replaces ? "Change the north star" : "Type the north star"}
      onClose={onClose}
      footer={
        <>
          {replaces && (
            <Button
              kind="quiet"
              disabled={busy || !canRead}
              onClick={() => set()}
              className="mr-auto -ml-3"
            >
              Let it pick
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={busy || !name.trim()}
            onClick={() => set({ name: name.trim(), why: why.trim() })}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {replaces && (
          <p className="text-sm">
            The one you have now is kept, with the weeks it counted. The new one
            needs a change that counts it.
          </p>
        )}
        <Labelled
          label="The number"
          help="Something customers get done, counted each week."
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="Why this one" optional>
          <textarea
            rows={2}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
