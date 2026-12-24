import { useState } from "react";
import { PageNeeds } from "../apps/AppNeeds";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../workflows/fields";
import { useAction } from "./parts";
import { openProduct, productApi } from "./useProducts";

export function AddProductDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded?: (productId: string) => void;
}) {
  const [name, setName] = useState("");
  const [covers, setCovers] = useState("");
  const { busy, error, run } = useAction();
  const add = () =>
    run(async () => {
      const { product } = await productApi.create({ name, covers });
      onClose();
      onAdded?.(product.id);
      openProduct(product.id);
    });
  return (
    <HqDialog
      title="Add a product"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            onClick={add}
            disabled={busy || !name.trim()}
            className="b-btn b-btn-bolster"
          >
            Add product
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* The product can be added all the same, and connected later. */}
        <PageNeeds page="product" />
        <Labelled label="Name">
          <input
            value={name}
            data-start-here
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled
          label="What it covers"
          help="The screens and jobs that belong to it. Bugs are sorted by these words."
        >
          <textarea
            rows={3}
            value={covers}
            onChange={(e) => setCovers(e.target.value)}
            placeholder="Schedule, calendar, tasks, appointments"
            className={INPUT_CLASS}
          />
        </Labelled>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
