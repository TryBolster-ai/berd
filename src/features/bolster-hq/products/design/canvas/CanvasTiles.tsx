import { memo, type ReactNode } from "react";
import { FaIcon } from "../../../components/FaIcon";
import type { View } from "../../../markup/view";
import { placed } from "../../../markup/World";
import { ChangeStatusPill, day, Muted, Picture, Pill } from "../../parts";
import type { Change, Screen } from "../../types";
import {
  DEVICES,
  type Device,
  type Layout,
  type LiveTile,
  lookOf,
  type MockupTile,
  type Row,
  type Tile,
  tilesOf,
} from "./layout";
import { MockupFrame } from "./MockupFrame";

/** What people can do with what stands on the canvas. */
export interface CanvasActions {
  onOpenLive: (screenId: string) => void;
  onOpenMockup: (seriesId: string) => void;
  onAddPicture: (screenId: string, device: Device) => void;
  onNewMockup: (screen: Screen) => void;
  onShowTurnedDown: (screenId: string) => void;
  onAddScreen: () => void;
}

interface TileContext {
  actions: CanvasActions;
  /** The mock-up series or the screen that is open in the panel. */
  openId: string | null;
  /** The picture tool is on, so a press on a live screen adds its picture. */
  addingPictures: boolean;
  handle: string;
  changes: Change[];
  cssOf: (systemId: string) => string;
}

/** Renders every mock-up iframe and live screen picture in true screen coordinates (outside
    `<World>`'s CSS scale transform) so zooming to 200%-500% stays razor-sharp vector text
    and SVG instead of stretching a downscaled GPU texture. */
export const CanvasFramesLayer = memo(function CanvasFramesLayer({
  layout,
  view,
  cssOf,
}: {
  layout: Layout;
  view: View;
  cssOf: (systemId: string) => string;
}) {
  const tiles = tilesOf(layout);
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {tiles.map((tile) =>
        DEVICES.map((device) => {
          const look = lookOf(tile, device);
          if (!look) return null;
          const rect = tile[device];
          const w = rect.width * view.zoom;
          const h = rect.height * view.zoom;
          return (
            <div
              key={`${tile.kind === "live" ? tile.screen.id : tile.mockup.id}:${device}`}
              className="absolute overflow-hidden"
              style={{
                left: view.x + rect.x * view.zoom,
                top: view.y + rect.y * view.zoom,
                width: w,
                height: h,
                borderRadius: CORNERS[device] * view.zoom,
                background: "var(--b-white)",
              }}
            >
              {"picture" in look ? (
                <Picture
                  id={look.picture}
                  alt=""
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <MockupFrame
                  html={look.html}
                  css={cssOf(look.systemId)}
                  device={device}
                  width={w}
                />
              )}
            </div>
          );
        }),
      )}
    </div>
  );
});

/** Every screen of the product in a row of its own: how it is now, then its mock-ups.
    Frame surfaces themselves render in `CanvasFramesLayer` at crisp screen resolution;
    this layer renders borders, labels, hit targets, and selection rings in canvas space. */
export const CanvasTiles = memo(function CanvasTiles({
  layout,
  ...context
}: TileContext & { layout: Layout }) {
  return (
    <>
      {layout.rows.map((row) => (
        <ScreenRow key={row.screen.id} row={row} {...context} />
      ))}
      <button
        type="button"
        onClick={context.actions.onAddScreen}
        className="b-btn b-btn-ghost whitespace-nowrap"
        style={{ ...placed(layout.free), width: "auto", marginLeft: -12 }}
      >
        <FaIcon name="plus" className="w-3 h-3" />
        Add a screen
      </button>
    </>
  );
});

function ScreenRow({ row, ...context }: TileContext & { row: Row }) {
  const { screen, turnedDown, older } = row;
  return (
    <section aria-label={screen.name}>
      <div style={placed(row.label)}>
        <h2
          className="text-sm font-medium line-clamp-3 break-words"
          style={{ color: "var(--b-pitch)" }}
        >
          {screen.name}
        </h2>
        {older > 0 && <Muted className="block mt-0.5">{older} older</Muted>}
        {turnedDown > 0 && (
          <button
            type="button"
            onClick={() => context.actions.onShowTurnedDown(screen.id)}
            aria-expanded={row.showsTurnedDown}
            title="Show or hide them"
            className="block mt-0.5 text-xs text-left hover:underline"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {turnedDown} turned down
          </button>
        )}
      </div>
      <LivePlace tile={row.live} {...context} />
      {row.mockups.map((tile) => (
        <MockupPlace key={tile.mockup.seriesId} tile={tile} {...context} />
      ))}
      <button
        type="button"
        onClick={() => context.actions.onNewMockup(screen)}
        aria-label={`New mock-up of ${screen.name}`}
        className="flex items-center justify-center gap-2 rounded-(--b-radius) text-xs font-medium b-hover-btn"
        style={{
          ...placed(row.free),
          border: "1px dashed var(--b-line-input)",
          color: "var(--b-pitch-600)",
        }}
      >
        <FaIcon name="plus" className="w-3 h-3" />
        New mock-up
      </button>
    </section>
  );
}

const CORNERS: Record<Device, number> = { desktop: 8, phone: 12 };
const frameStyle = (tile: Tile, device: Device, hasContent: boolean) => ({
  ...placed(tile[device]),
  borderRadius: CORNERS[device],
  background: hasContent ? "transparent" : "var(--b-white)",
  border: "1px solid var(--b-line-card)",
});

/** The blue line around the pair that is open. A border on a larger box, because Berd
    turns every outline off. */
function OpenRing({ tile }: { tile: Tile }) {
  const { x, y, width, height } = tile.box;
  const out = 6;
  return (
    <div
      className="pointer-events-none"
      style={{
        ...placed({
          x: x - out,
          y: y - out,
          width: width + out * 2,
          height: height + out * 2,
        }),
        border: "2px solid var(--b-blueprint)",
        borderRadius: 14,
      }}
    />
  );
}

function Caption({
  tile,
  title,
  pill,
  note,
}: {
  tile: Tile;
  title: string;
  pill?: ReactNode;
  note: string | null;
}) {
  const { x, y, width, height } = tile.box;
  return (
    <div className="absolute" style={{ left: x, top: y + height + 10, width }}>
      <div className="flex items-center gap-2 min-h-5">
        <p
          className="text-xs font-medium truncate"
          style={{ color: "var(--b-pitch)" }}
        >
          {title}
        </p>
        {pill}
      </div>
      {note && <Muted className="block">{note}</Muted>}
    </div>
  );
}

const liveNote = ({ screen, baseline }: LiveTile) => {
  const pictures = [screen.desktopPicture, screen.phonePicture];
  if (baseline && pictures.some((p) => !p))
    return "Drawn from the code. Add a picture to see the real one";
  return screen.picturedAt && pictures.some(Boolean)
    ? `Picture added ${day(screen.picturedAt)}`
    : null;
};

/** How the screen is for customers. The two places are filled one by one, because
    people take the picture on the computer and on the phone at different times. */
function LivePlace({ tile, ...context }: TileContext & { tile: LiveTile }) {
  const { screen } = tile;
  const { actions, addingPictures } = context;
  return (
    <>
      {DEVICES.map((device) => {
        const empty = !lookOf(tile, device);
        const adds = empty || addingPictures;
        return (
          <div
            key={device}
            className="overflow-hidden"
            style={{
              ...frameStyle(tile, device, !empty),
              ...(empty && {
                background: "transparent",
                border: "1px dashed var(--b-line-input)",
              }),
            }}
          >
            <button
              type="button"
              onClick={() =>
                adds
                  ? actions.onAddPicture(screen.id, device)
                  : actions.onOpenLive(screen.id)
              }
              aria-label={
                adds
                  ? `Add a ${device} picture of ${screen.name}`
                  : `${screen.name} as it is now, ${device}`
              }
              className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-1 text-xs font-medium text-center"
              style={{
                color: "var(--b-pitch-600)",
                borderRadius: "inherit",
              }}
            >
              {empty && (
                <>
                  <FaIcon name="image" className="w-4 h-4" />
                  Add a picture
                </>
              )}
            </button>
          </div>
        );
      })}
      {context.openId === screen.id && <OpenRing tile={tile} />}
      <Caption tile={tile} title="Live now" note={liveNote(tile)} />
    </>
  );
}

const mockupNote = (
  { mockup }: MockupTile,
  change: Change | undefined,
  handle: string,
) => {
  // One that was turned down is not what was built, whatever became of its change.
  const status = mockup.turnedDown ? undefined : change?.status;
  if (status === "ready") return "Built. Waiting for you to merge";
  if (status === "live") return "Built. Customers have it";
  if (status === "merged")
    return "Merged. Customers get it with the next release";
  const drawnFor = [
    mockup.desktopHtml && "desktop",
    mockup.phoneHtml && "phone",
  ].filter(Boolean);
  return `Drawn by @${handle}, for ${drawnFor.join(" and ")}`;
};

function MockupPlace({ tile, ...context }: TileContext & { tile: MockupTile }) {
  const { mockup } = tile;
  const change = context.changes.find((c) => c.id === mockup.changeId);
  return (
    <>
      {DEVICES.map((device) => {
        const hasLook = Boolean(lookOf(tile, device));
        return (
          <div
            key={device}
            className="overflow-hidden"
            style={frameStyle(tile, device, hasLook)}
          >
            {!hasLook && (
              <span className="absolute inset-0 grid place-items-center px-1 text-center">
                <Muted>Not drawn for {device}</Muted>
              </span>
            )}
          </div>
        );
      })}
      {context.openId === mockup.seriesId && <OpenRing tile={tile} />}
      {/* One button over both screens, because they are one mock-up. */}
      <button
        type="button"
        onClick={() => context.actions.onOpenMockup(mockup.seriesId)}
        aria-pressed={context.openId === mockup.seriesId}
        aria-label={`Mock-up: ${mockup.title}`}
        className="rounded-(--b-radius)"
        style={placed(tile.box)}
      />
      <Caption
        tile={tile}
        title={mockup.title}
        pill={
          mockup.turnedDown ? (
            <Pill>Turned down</Pill>
          ) : (
            change && <ChangeStatusPill change={change} />
          )
        }
        note={mockupNote(tile, change, context.handle)}
      />
    </>
  );
}
