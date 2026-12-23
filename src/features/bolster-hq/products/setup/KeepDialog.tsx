import { useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { useAction } from "../parts";
import type { MustKeep } from "../types";
import { productApi } from "../useProducts";
import { Button, EditButton } from "./pieces";

/** Writes a must-keep, or changes one. One that was confirmed can only be dropped, which
    asks why and stays on record. A line nobody confirmed yet is just removed. */
export function KeepDialog({
  productId,
  keep,
  onClose,
}: {
  productId: string;
  keep?: MustKeep;
  onClose: () => void;
}) {
  const [text, setText] = useState(keep?.text ?? "");
  const [place, setPlace] = useState(keep?.place ?? "");
  const [why, setWhy] = useState(keep?.why ?? "");
  const [dropping, setDropping] = useState(false);
  const { busy, error, run } = useAction();

  if (keep && dropping)
    return <DropDialog productId={productId} keep={keep} onClose={onClose} />;

  const save = () =>
    run(async () => {
      const written = {
        text: text.trim(),
        place: place.trim(),
        why: why.trim(),
      };
      if (keep) await productApi.updateKeep(productId, keep.id, written);
      else await productApi.addKeep(productId, written);
      onClose();
    });
  const remove = (id: string) =>
    run(async () => {
      await productApi.removeKeep(productId, id);
      onClose();
    });

  return (
    <HqDialog
      title={keep ? "Change a must-keep" : "Add a must-keep"}
      onClose={onClose}
      footer={
        <>
          {keep && (
            <Button
              kind="quiet"
              disabled={busy}
              onClick={() =>
                keep.confirmedAt ? setDropping(true) : remove(keep.id)
              }
              className="mr-auto -ml-3"
            >
              {keep.confirmedAt ? "Drop it on purpose" : "Not one, remove it"}
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button kind="main" disabled={busy || !text.trim()} onClick={save}>
            {keep ? "Save" : "Add it"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Labelled label="What customers can do">
          <textarea
            rows={2}
            maxLength={400}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="Where" optional help="The screen, and where on it.">
          <input
            maxLength={300}
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled
          label="Why it must stay"
          optional
          help="What goes wrong for them without it."
        >
          <textarea
            rows={2}
            maxLength={600}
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

function DropDialog({
  productId,
  keep,
  onClose,
}: {
  productId: string;
  keep: MustKeep;
  onClose: () => void;
}) {
  const [why, setWhy] = useState("");
  const { busy, error, run } = useAction();
  const drop = () =>
    run(async () => {
      await productApi.dropKeep(productId, keep.id, why.trim());
      onClose();
    });
  return (
    <HqDialog
      title="Drop it on purpose"
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button kind="main" disabled={busy || !why.trim()} onClick={drop}>
            Drop it
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="font-medium" style={{ color: "var(--b-pitch)" }}>
          {keep.text}
        </p>
        <p>
          Changes may take it away from then on. It moves to Dropped on purpose,
          with your name, the day and why.
        </p>
        <Labelled label="Why customers can do without it">
          <textarea
            rows={2}
            maxLength={600}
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

export function EditKeep({
  productId,
  keep,
}: {
  productId: string;
  keep: MustKeep;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <EditButton
        label={`Change: ${keep.text}`}
        onClick={() => setOpen(true)}
      />
      {open && (
        <KeepDialog
          productId={productId}
          keep={keep}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
