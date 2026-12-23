import { useState } from "react";
import { HqDialog } from "../../../components/HqDialog";
import { ErrorText } from "../../../workflows/fields";
import { day, Muted, useAction } from "../../parts";
import type { Screen } from "../../types";
import { productApi } from "../../useProducts";
import { DEVICES, type Device, lookOf, type LiveTile } from "../canvas/layout";
import { OneFieldDialog } from "../OneFieldDialog";
import { PanelPart } from "./PanelPart";

/** The screen that is open, as customers have it: its pictures, its name and taking it
    off the canvas. */
export function LivePanel({
  productId,
  tile,
  mayRemove,
  addingPicture,
  onAddPicture,
}: {
  productId: string;
  tile: LiveTile;
  /** Its mock-ups go with it, so only people who decide may take it away. */
  mayRemove: boolean;
  /** A picture is on its way, so no other can be chosen. */
  addingPicture: boolean;
  onAddPicture: (device: Device) => void;
}) {
  const { screen } = tile;
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useAction();
  const pictures: Record<Device, string | null> = {
    desktop: screen.desktopPicture,
    phone: screen.phonePicture,
  };
  const stateOf = (device: Device) =>
    pictures[device]
      ? "Picture"
      : lookOf(tile, device)
        ? "Drawn from the code"
        : "No picture yet";
  return (
    <>
      <h2 className="b-h text-base break-words">{screen.name}</h2>
      <Muted className="block mt-1">
        Live now
        {screen.picturedAt && `. Picture added ${day(screen.picturedAt)}`}
      </Muted>
      <PanelPart title="How it looks today">
        <ul className="space-y-2">
          {DEVICES.map((device) => (
            <li key={device} className="flex items-center gap-1">
              <div className="flex-1 min-w-0">
                <p
                  className="text-xs font-medium capitalize"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {device}
                </p>
                <Muted>{stateOf(device)}</Muted>
              </div>
              {pictures[device] && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Remove the ${device} picture`}
                  onClick={() =>
                    run(() =>
                      productApi.updateScreen(
                        productId,
                        screen.id,
                        device === "desktop"
                          ? { desktopPicture: null }
                          : { phonePicture: null },
                      ),
                    )
                  }
                  className="b-btn b-btn-ghost"
                >
                  Remove
                </button>
              )}
              <button
                type="button"
                disabled={addingPicture}
                aria-label={`${pictures[device] ? "Change" : "Add"} the ${device} picture`}
                onClick={() => onAddPicture(device)}
                className="b-btn b-btn-secondary"
              >
                {pictures[device] ? "Change" : "Add a picture"}
              </button>
            </li>
          ))}
        </ul>
        <Muted className="block">
          HQ does not take these pictures itself. Change them when the screen
          changes.
        </Muted>
        <ErrorText>{error}</ErrorText>
      </PanelPart>
      <div className="mt-3 -mx-2 flex gap-1">
        <button
          type="button"
          onClick={() => setRenaming(true)}
          className="b-btn b-btn-ghost"
        >
          Rename
        </button>
        {mayRemove && (
          <button
            type="button"
            onClick={() => setRemoving(true)}
            className="b-btn b-btn-ghost"
          >
            Remove this screen
          </button>
        )}
      </div>
      {renaming && (
        <OneFieldDialog
          title="Rename this screen"
          label="Name"
          start={screen.name}
          button="Save"
          onAnswer={(name) =>
            productApi.updateScreen(productId, screen.id, { name })
          }
          onClose={() => setRenaming(false)}
        />
      )}
      {removing && (
        <RemoveScreen
          productId={productId}
          screen={screen}
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}

/** Asks first, because the pictures and mock-ups do not come back. */
function RemoveScreen({
  productId,
  screen,
  onClose,
}: {
  productId: string;
  screen: Screen;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <HqDialog
      title={`Remove ${screen.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(() => productApi.removeScreen(productId, screen.id))
            }
            className="b-btn b-btn-bolster"
          >
            Remove
          </button>
        </>
      }
    >
      <p className="text-sm" style={{ color: "var(--b-body)" }}>
        Its pictures and mock-ups leave the canvas for everyone. The live app
        does not change.
      </p>
      <ErrorText>{error}</ErrorText>
    </HqDialog>
  );
}
