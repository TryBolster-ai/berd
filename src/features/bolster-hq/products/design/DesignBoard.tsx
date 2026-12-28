import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import { inkOf } from "../../markup/drawMarks";
import type { Mark } from "../../markup/marks";
import { visiblePart } from "../../markup/view";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { Composer, type Outgoing } from "../Composer";
import { followNewest } from "../chat/followNewest";
import { BusyLine, Message } from "../chat/Message";
import { draftKey, editDraft, useDraft } from "../drafts";
import { Empty, Muted } from "../parts";
import { useWidth } from "../health/useWidth";
import { uploadPicture } from "../pictures";
import type { DesignSystem, Mockup, ProductDetail, Screen } from "../types";
import { productApi, useProducts } from "../useProducts";
import { Canvas } from "./canvas/Canvas";
import {
  type CanvasActions,
  CanvasFramesLayer,
  CanvasTiles,
} from "./canvas/CanvasTiles";
import { describeMarks, inWords } from "./canvas/describeMarks";
import { drawPicture } from "./canvas/drawPicture";
import { layOut, seriesOf, tilesOf } from "./canvas/layout";
import type { Tool } from "./canvas/Toolbar";
import { useAddPicture } from "./canvas/useAddPicture";
import { useCanvasView } from "./canvas/useCanvasView";
import { usePictureLoader } from "./canvas/usePictureLoader";
import { OneFieldDialog } from "./OneFieldDialog";
import { SystemSelect } from "./SystemSelect";
import { DrawingAttachment } from "./panel/DrawingAttachment";
import { LivePanel } from "./panel/LivePanel";
import { MockupPanel } from "./panel/MockupPanel";
import { useMockupFonts } from "./canvas/mockupFonts";
import { systemCss } from "./systems/systemCss";

const NO_SYSTEMS: DesignSystem[] = [];
/** Twice as large as it is shown, for sharp screens. */
const PREVIEW = 240;

/** From here on what is open stands beside the canvas, and below it otherwise. */
const ROOM_FOR_BOTH = 768;

/** Every screen of a product next to what is being drawn for it. People look, draw on it
    and say what to change. Only the product manager draws mock-ups.

    It is the same on the Design tab of a product and beside the conversation of a change,
    with one draft for both, so a sentence begun on one goes on in the other. Where a press
    leads is said by whoever shows it. It used to open the product's pages by itself, which
    beside a conversation would leave the conversation. */
export function DesignBoard({
  detail,
  seriesId,
  onOpenSeries,
  onOpenChat,
  onSendToCodingAgent,
  isBeside = false,
}: {
  detail: ProductDetail;
  /** The mock-up that is open. */
  seriesId?: string;
  /** Another one was pressed, or the empty canvas, which closes it. */
  onOpenSeries: (seriesId: string | undefined) => void;
  /** The product manager may ask something back there instead of drawing. */
  onOpenChat: () => void;
  /** Hands canvas prompts, pinned comments, and Build handoffs directly to the coding agent beside the canvas. */
  onSendToCodingAgent?: (words: string, drawing?: File) => void;
  /** Beside the conversation of a change: without "Open the change", which is this one and
      the only press that leaves the board by itself. */
  isBeside?: boolean;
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
  const [savingSystem, setSavingSystem] = useState(false);
  const messages = detail.messages ?? [];
  const chatScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => followNewest(chatScrollRef.current), []);
  const newestAbout = useMemo(
    () => new Map(messages.map((m) => [m.changeId, m.id])),
    [messages],
  );

  const { id: productId } = product;
  const activeSystemId =
    product.settings.designSystemId ||
    systems.find((s) => s.isDefault)?.id ||
    systems[0]?.id ||
    "";
  const handleCanvasSystemChange = useCallback(
    (nextSystemId: string) => {
      if (!nextSystemId || nextSystemId === activeSystemId) return;
      setSavingSystem(true);
      void productApi
        .update(productId, { settings: { designSystemId: nextSystemId } })
        .catch(() => {})
        .finally(() => setSavingSystem(false));
    },
    [activeSystemId, productId],
  );
  const draft = draftKey(productId, "design");
  const { marks } = useDraft(draft);
  const setMarks = (next: (marks: Mark[]) => Mark[]) =>
    editDraft(draft, (now) => ({ marks: next(now.marks) }));
  const openMockup = useCallback(
    (series: string | undefined) => {
      setLiveId(undefined);
      setVersionId(undefined);
      onOpenSeries(series);
    },
    [onOpenSeries],
  );
  const board = useRef<HTMLDivElement>(null);
  /* The board's own width, because beside a conversation the window says nothing about the
     room. Measured and not with container classes: a dialog opened in there would stay
     inside in some browsers. So the board is there from the start, also without screens. */
  const isWide = useWidth(board, ROOM_FOR_BOTH) >= ROOM_FOR_BOTH;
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
  // A link from the chat may open one that is out of view, and so may a canvas that got
  // another shape because the board became narrow or wide.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only then, or it could not be moved away from
  useEffect(() => {
    if (open?.kind === "mockup") show(open.box);
  }, [seriesId, isWide]);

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
    const drawnOn = pointed.flatMap(({ tile }) => tile ?? []);
    const about =
      open && (!drawnOn.length || drawnOn.includes(open)) ? open : drawnOn[0];
    if (onSendToCodingAgent) {
      let drawingFile: File | undefined;
      if (marks.length) {
        const blob = await draw().catch(() => null);
        if (blob) {
          drawingFile = new File([blob], "design-canvas.png", {
            type: "image/png",
          });
        }
      }
      onSendToCodingAgent(text.trim(), drawingFile);
      setMarks(() => []);
      return;
    }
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
          help={
            onSendToCodingAgent
              ? "Puts your request into the coding message box so your agent draws desktop and phone mock-ups onto this canvas."
              : `@${product.handle} draws it for desktop and phone. Your message is in Chat too.`
          }
          button="Ask for it"
          long
          onAnswer={async (text) => {
            if (onSendToCodingAgent) {
              onSendToCodingAgent(
                `Draw a new mock-up of screen “${askingFor.name}” (screenId: ${askingFor.id}) on the Design Canvas using design_canvas_draw for desktop and phone: ${text}`,
              );
              return;
            }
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

  const putMarksInMainChat = async () => {
    if (!onSendToCodingAgent) return;
    const drawnOn = pointed.flatMap(({ tile }) => tile ?? []);
    const about =
      open && (!drawnOn.length || drawnOn.includes(open)) ? open : drawnOn[0];
    let drawingFile: File | undefined;
    if (marks.length) {
      const blob = await draw().catch(() => null);
      if (blob) {
        drawingFile = new File([blob], "design-canvas.png", {
          type: "image/png",
        });
      }
    }
    const targetLine =
      about?.kind === "mockup"
        ? `On mock-up “${about.mockup.title}” (series ${about.mockup.seriesId}, screen ${about.screen.name}):`
        : about
          ? `On screen “${about.screen.name}”:`
          : `On the Design Canvas of ${product.name}:`;
    const markLines = marks.length
      ? pointed.map((item, index) => `${index + 1}. ${inWords(item)}`)
      : [];
    const prompt = [targetLine, ...markLines].filter(Boolean).join("\n");
    onSendToCodingAgent(prompt, drawingFile);
    setMarks(() => []);
    setTool("select");
  };

  const topBar = (systems.length > 0 ||
    (isBeside && open?.kind === "mockup" && onSendToCodingAgent)) && (
    <div className="flex flex-wrap items-center gap-2">
      {systems.length > 0 && (
        <div
          className="flex items-center gap-2 rounded-(--b-radius) px-2.5 py-1.5"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <span
            className="text-xs font-medium whitespace-nowrap"
            style={{ color: "var(--b-pitch-600)" }}
          >
            Design system
          </span>
          <SystemSelect
            label="Canvas design system"
            systems={systems}
            value={activeSystemId}
            disabled={savingSystem || !product.mayDecide}
            onChange={handleCanvasSystemChange}
          />
        </div>
      )}
      {isBeside &&
        open?.kind === "mockup" &&
        !open.mockup.turnedDown &&
        onSendToCodingAgent && (
          <button
            type="button"
            onClick={() =>
              onSendToCodingAgent(
                `Build the “${open.mockup.title}” mock-up (series ${open.mockup.seriesId}, version ${open.mockup.version}) from the Design Canvas into production code. Call design_canvas_get({ productId: "${productId}", seriesId: "${open.mockup.seriesId}", includeHtml: true }) first and implement it strictly using the product's Design System tokens, shared UI components, light/dark modes, and responsive desktop + phone layout (never hardcode raw colors or copy raw mock-up HTML).`,
              )
            }
            className="b-btn b-btn-bolster h-9 px-3 text-xs whitespace-nowrap"
          >
            Build in code
          </button>
        )}
    </div>
  );

  return (
    <div
      ref={board}
      className={cn("flex-1 min-h-0 min-w-0 flex", !isWide && "flex-col")}
    >
      <Canvas
        canvas={canvas}
        tool={tool}
        onTool={setTool}
        marks={marks}
        onMarks={setMarks}
        topBar={topBar}
        onPutMarksInMessage={
          onSendToCodingAgent ? () => void putMarksInMainChat() : undefined
        }
        underlay={
          screens.length > 0 ? (
            <CanvasFramesLayer layout={layout} view={view} cssOf={cssOf} />
          ) : undefined
        }
        notice={
          adding.busy ? (
            "Adding the picture…"
          ) : adding.error ? (
            <span role="alert">{adding.error}</span>
          ) : marks.length ? (
            onSendToCodingAgent ? (
              "Click Put in message to drop your marked-up canvas screenshot into the main chat"
            ) : (
              `Your marks and a picture of this canvas go with your next message`
            )
          ) : (
            tool === "picture" && "Press a live screen to add its picture"
          )
        }
      >
        {screens.length ? (
          <CanvasTiles
            layout={layout}
            actions={actions}
            openId={seriesId ?? liveId ?? null}
            addingPictures={tool === "picture"}
            handle={product.handle}
            changes={detail.changes}
            cssOf={cssOf}
          />
        ) : (
          <EmptyCanvasHint
            productName={product.name}
            handle={product.handle}
            onAdd={() => setAskingFor("screen")}
            onDesignWithAgent={
              onSendToCodingAgent
                ? () =>
                    onSendToCodingAgent(
                      `Design the screens of ${product.name} on the Design Canvas (desktop and phone) using design_canvas_get and design_canvas_draw.`,
                    )
                : undefined
            }
          />
        )}
      </Canvas>
      {screens.length > 0 && !isBeside && (
        <aside
          aria-label="What is open"
          className={cn(
            "shrink-0 min-h-0 flex flex-col",
            isWide ? "order-first w-[360px] border-r" : "max-h-[48%] border-t",
          )}
          style={{
            background: "var(--b-white)",
            borderColor: "var(--b-line-card)",
          }}
        >
          {/* Selected mock-up / live screen details */}
          {open && (
            <div
              className="shrink-0 max-h-[42%] overflow-y-auto b-scroll px-4 py-3.5"
              style={{ borderBottom: "1px solid var(--b-line-card)" }}
            >
              {open.kind === "mockup" ? (
                <MockupPanel
                  key={open.mockup.seriesId}
                  detail={detail}
                  versions={
                    seriesOf(mockups).find(
                      ([m]) => m.seriesId === seriesId,
                    ) ?? [open.mockup]
                  }
                  shown={open.mockup}
                  systems={systems}
                  isBeside={isBeside}
                  onShowVersion={(mockup) => setVersionId(mockup.id)}
                  onLookCloser={() => canvas.lookCloser(open.box)}
                  onBuildInCode={
                    onSendToCodingAgent
                      ? (mockup: Mockup) =>
                          onSendToCodingAgent(
                            `Build the “${mockup.title}” mock-up (series ${mockup.seriesId}, version ${mockup.version}) from the Design Canvas into production code. Call design_canvas_get({ productId: "${productId}", seriesId: "${mockup.seriesId}", includeHtml: true }) first and implement it strictly using the product's Design System tokens, shared UI components, light/dark modes, and responsive desktop + phone layout (never hardcode raw colors or copy raw mock-up HTML).`,
                          )
                      : undefined
                  }
                />
              ) : (
                <LivePanel
                  key={open.screen.id}
                  productId={productId}
                  tile={open}
                  mayRemove={product.mayDecide}
                  addingPicture={adding.busy}
                  onAddPicture={(device) => choose(open.screen.id, device)}
                />
              )}
            </div>
          )}

          {/* Standard product chat log (same Message + BusyLine + Composer as ChatTab) */}
          <div
            ref={chatScrollRef}
            className="flex-1 min-h-0 overflow-y-auto b-scroll"
          >
            <div
              role="log"
              aria-label="Design chat messages"
              className="px-4 py-3.5 space-y-4"
            >
              {messages.length === 0 && !detail.busy ? (
                <Muted className="block">
                  {open
                    ? `Ask @${product.handle} to refine this mock-up, or draw directly on the canvas.`
                    : "Select a mock-up to inspect its versions, or draw on the canvas and say what to change."}
                </Muted>
              ) : (
                messages.map((message) => (
                  <Message
                    key={message.id}
                    message={message}
                    detail={detail}
                    past={newestAbout.get(message.changeId) !== message.id}
                  />
                ))
              )}
              {detail.busy && (
                <BusyLine handle={product.handle} busy={detail.busy} />
              )}
            </div>
          </div>

          <div
            className="shrink-0 px-4 py-3 space-y-2"
            style={{
              background: "var(--b-white)",
              borderTop: "1px solid var(--b-line-card)",
            }}
          >
            {!detail.busy && sent && (
              <p role="status" className="flex items-center gap-2">
                <Muted className="flex-1">Sent</Muted>
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="text-xs font-medium hover:underline"
                  style={{ color: "var(--b-blueprint)" }}
                >
                  Open full chat
                </button>
              </p>
            )}
            <Composer
              draftKey={draft}
              placeholder={
                onSendToCodingAgent
                  ? "Pin notes on the canvas or describe a design change…"
                  : `Say what to change and @${product.handle} redraws it`
              }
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
      )}
      {adding.field}
      {dialog}
    </div>
  );
}

function EmptyCanvasHint({
  productName,
  handle,
  onAdd,
  onDesignWithAgent,
}: {
  productName: string;
  handle: string;
  onAdd: () => void;
  onDesignWithAgent?: () => void;
}) {
  return (
    <div className="absolute" style={{ left: 96, top: 112, width: 420 }}>
      <Empty
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {onDesignWithAgent && (
              <button
                type="button"
                onClick={onDesignWithAgent}
                className="b-btn b-btn-bolster"
              >
                Design screens with agent
              </button>
            )}
            <button
              type="button"
              onClick={onAdd}
              className={
                onDesignWithAgent
                  ? "b-btn b-btn-secondary"
                  : "b-btn b-btn-bolster"
              }
            >
              Add a screen
            </button>
          </div>
        }
      >
        {onDesignWithAgent
          ? `Infinite design canvas for ${productName}. Ask your coding agent to draw live desktop and phone screens here, or add a screen row.`
          : `There are no screens here yet. Add the screens of this product to see each one as it is now, next to what @${handle} draws for it.`}
      </Empty>
    </div>
  );
}
