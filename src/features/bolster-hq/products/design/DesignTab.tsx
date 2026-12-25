import { useCallback, useEffect, useMemo, useState } from "react";
import { inkOf } from "../../markup/drawMarks";
import type { Mark } from "../../markup/marks";
import { visiblePart } from "../../markup/view";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { Composer, type Outgoing } from "../Composer";
import { draftKey, editDraft, useDraft } from "../drafts";
import { Empty, Muted } from "../parts";
import { uploadPicture } from "../pictures";
import type { DesignSystem, ProductDetail, Screen } from "../types";
import { openProduct, productApi, useProducts } from "../useProducts";
import { Canvas } from "./canvas/Canvas";
import { type CanvasActions, CanvasTiles } from "./canvas/CanvasTiles";
import { describeMarks, inWords } from "./canvas/describeMarks";
import { drawPicture } from "./canvas/drawPicture";
import { layOut, seriesOf, tilesOf } from "./canvas/layout";
import type { Tool } from "./canvas/Toolbar";
import { useAddPicture } from "./canvas/useAddPicture";
import { useCanvasView } from "./canvas/useCanvasView";
import { usePictureLoader } from "./canvas/usePictureLoader";
import { OneFieldDialog } from "./OneFieldDialog";
import { DrawingAttachment } from "./panel/DrawingAttachment";
import { LivePanel } from "./panel/LivePanel";
import { MockupPanel } from "./panel/MockupPanel";
import { useMockupFonts } from "./canvas/mockupFonts";
import { systemCss } from "./systems/systemCss";

const NO_SYSTEMS: DesignSystem[] = [];
/** Twice as large as it is shown, for sharp screens. */
const PREVIEW = 240;

/** Every screen of a product next to what is being drawn for it. People look, draw on it
    and say what to change. Only the product manager draws mock-ups. */
export function DesignTab({
  detail,
  seriesId,
}: {
  detail: ProductDetail;
  seriesId?: string;
}) {
  const { product, screens, mockups } = detail;
  const systems = useProducts((s) => s.home?.systems) ?? NO_SYSTEMS;
  // Mock-ups follow HQ, so that both looks can be seen by switching it.
  const dark = useBolsterHqStore((s) => s.theme === "dark");

  const [tool, setTool] = useState<Tool>("select");
  const [liveId, setLiveId] = useState<string>();
  const [versionId, setVersionId] = useState<string>();
  const [turnedDownOf, setTurnedDownOf] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [askingFor, setAskingFor] = useState<Screen | "screen" | null>(null);
  const [sent, setSent] = useState(false);

  const { id: productId } = product;
  const draft = draftKey(productId, "design");
  const { marks } = useDraft(draft);
  const setMarks = (next: (marks: Mark[]) => Mark[]) =>
    editDraft(draft, (now) => ({ marks: next(now.marks) }));
  const openMockup = useCallback(
    (series: string | undefined) => {
      setLiveId(undefined);
      setVersionId(undefined);
      openProduct(productId, { tab: "design", seriesId: series });
    },
    [productId],
  );
  const canvas = useCanvasView(() => openMockup(undefined));
  const { viewport, view, size, show } = canvas;
  const adding = useAddPicture(productId);
  const loadPicture = usePictureLoader();

  const layout = useMemo(
    () =>
      layOut(screens, mockups, { turnedDownOf, seriesId, mockupId: versionId }),
    [screens, mockups, turnedDownOf, seriesId, versionId],
  );
  const open = tilesOf(layout).find((tile) =>
    seriesId
      ? tile.kind === "mockup" && tile.mockup.seriesId === seriesId
      : tile.kind === "live" && tile.screen.id === liveId,
  );
  // A link from the chat may open one that is out of view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when another one opens
  useEffect(() => {
    if (open?.kind === "mockup") show(open.box);
  }, [seriesId]);

  const fonts = useMockupFonts(systems);
  const cssOf = useMemo(() => {
    const css = new Map(
      systems.map((s) => [s.id, `${fonts}\n${systemCss(s.values, dark)}`]),
    );
    return (systemId: string) => css.get(systemId) ?? "";
  }, [systems, dark, fonts]);

  const { choose } = adding;
  const actions = useMemo<CanvasActions>(
    () => ({
      onOpenMockup: openMockup,
      onOpenLive: (screenId) => {
        openMockup(undefined);
        setLiveId(screenId);
      },
      onAddPicture: choose,
      onNewMockup: setAskingFor,
      onAddScreen: () => setAskingFor("screen"),
      onShowTurnedDown: (screenId) =>
        setTurnedDownOf((now) => {
          const next = new Set(now);
          if (!next.delete(screenId)) next.add(screenId);
          return next;
        }),
    }),
    [openMockup, choose],
  );

  const pointed = useMemo(() => describeMarks(marks, layout), [marks, layout]);
  const draw = useCallback(
    async (longest?: number) => {
      if (!viewport.current) throw new Error("The canvas is not open");
      return drawPicture(
        {
          layout,
          marks,
          visible: visiblePart(view, size()),
          cssOf,
          loadPicture,
          ink: inkOf(viewport.current),
        },
        longest,
      );
    },
    [viewport, layout, marks, view, size, cssOf, loadPicture],
  );
  const drawPreview = useCallback(() => draw(PREVIEW), [draw]);

  const send = async ({ text, pictureIds }: Outgoing) => {
    const pictures = [...pictureIds];
    if (marks.length) {
      const drawing = await draw().catch(() => {
        throw new Error(
          "HQ could not make the picture of your drawing, so nothing was sent. Try again, or remove the drawing and say it in words",
        );
      });
      // First, because the marks in words are about this one.
      pictures.unshift(await uploadPicture(drawing, "drawing.png"));
    }
    // Drawing on another one than the open one says which is meant.
    const drawnOn = pointed.flatMap(({ tile }) => tile ?? []);
    const about =
      open && (!drawnOn.length || drawnOn.includes(open)) ? open : drawnOn[0];
    await productApi.say(productId, {
      text,
      pictureIds: pictures,
      marks: marks.length ? pointed.map(inWords) : undefined,
      seriesId: about?.kind === "mockup" ? about.mockup.seriesId : undefined,
      screenId: about?.screen.id,
    });
    setSent(true);
  };

  const dialog =
    askingFor === "screen" ? (
      <OneFieldDialog
        title="Add a screen"
        label="Name"
        help="As people call it, such as the name in the menu. You add its pictures after this."
        button="Add screen"
        onAnswer={(name) => productApi.addScreen(productId, name)}
        onClose={() => setAskingFor(null)}
      />
    ) : (
      askingFor && (
        <OneFieldDialog
          title={`New mock-up of ${askingFor.name}`}
          label="What should it draw?"
          help={`@${product.handle} draws it for desktop and phone. Your message is in Chat too.`}
          button="Ask for it"
          long
          onAnswer={async (text) => {
            // Said in full, because in Chat nobody sees where it was asked.
            await productApi.say(productId, {
              text: `New mock-up of ${askingFor.name}: ${text}`,
              screenId: askingFor.id,
            });
            setSent(true);
          }}
          onClose={() => setAskingFor(null)}
        />
      )
    );

  if (!screens.length)
    return (
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-5">
        <Empty
          action={
            <button
              type="button"
              onClick={() => setAskingFor("screen")}
              className="b-btn b-btn-bolster"
            >
              Add a screen
            </button>
          }
        >
          There are no screens here yet. Add the screens of this product to see
          each one as it is now, next to what @{product.handle} draws for it.
        </Empty>
        {dialog}
      </div>
    );

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      <Canvas
        canvas={canvas}
        tool={tool}
        onTool={setTool}
        marks={marks}
        onMarks={setMarks}
        notice={
          adding.busy ? (
            "Adding the picture…"
          ) : adding.error ? (
            <span role="alert">{adding.error}</span>
          ) : marks.length ? (
            "Your marks and a picture of this canvas go with your next message"
          ) : (
            tool === "picture" && "Press a live screen to add its picture"
          )
        }
      >
        <CanvasTiles
          layout={layout}
          actions={actions}
          openId={seriesId ?? liveId ?? null}
          addingPictures={tool === "picture"}
          handle={product.handle}
          changes={detail.changes}
          cssOf={cssOf}
        />
      </Canvas>
      <aside
        aria-label="What is open"
        className="shrink-0 min-h-0 max-h-[48%] lg:max-h-none lg:w-[328px] flex flex-col border-t lg:border-t-0 lg:border-l"
        style={{
          background: "var(--b-white)",
          borderColor: "var(--b-line-card)",
        }}
      >
        <div className="flex-1 min-h-0 overflow-y-auto b-scroll px-5 pt-5 pb-3">
          {open?.kind === "mockup" ? (
            <MockupPanel
              key={open.mockup.seriesId}
              detail={detail}
              versions={
                seriesOf(mockups).find(([m]) => m.seriesId === seriesId) ?? [
                  open.mockup,
                ]
              }
              shown={open.mockup}
              systems={systems}
              onShowVersion={(mockup) => setVersionId(mockup.id)}
              onLookCloser={() => canvas.lookCloser(open.box)}
            />
          ) : open ? (
            <LivePanel
              key={open.screen.id}
              productId={productId}
              tile={open}
              mayRemove={product.mayDecide}
              addingPicture={adding.busy}
              onAddPicture={(device) => choose(open.screen.id, device)}
            />
          ) : (
            <Muted className="block">
              Open a mock-up to see its plan and its versions. Or take the pen,
              draw on the canvas and say what to change.
            </Muted>
          )}
        </div>
        <div className="shrink-0 px-5 pb-5 pt-2 space-y-2">
          {detail.busy ? (
            <p role="status">
              <Muted>
                @{product.handle}: {detail.busy}
              </Muted>
            </p>
          ) : (
            sent && (
              <p role="status" className="flex items-center gap-2">
                <Muted className="flex-1">Sent. The answer comes in Chat</Muted>
                <button
                  type="button"
                  onClick={() => openProduct(productId, { tab: "chat" })}
                  className="text-xs font-medium hover:underline"
                  style={{ color: "var(--b-blueprint)" }}
                >
                  Open the chat
                </button>
              </p>
            )
          )}
          <Composer
            draftKey={draft}
            placeholder={`Say what to change and @${product.handle} redraws it`}
            onSend={send}
            attachment={
              marks.length > 0 && (
                <DrawingAttachment
                  marks={pointed}
                  draw={drawPreview}
                  onClear={() => setMarks(() => [])}
                />
              )
            }
          />
        </div>
      </aside>
      {adding.field}
      {dialog}
    </div>
  );
}
