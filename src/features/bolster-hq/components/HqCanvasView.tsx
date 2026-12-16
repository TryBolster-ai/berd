import { useEffect, useRef, useState } from "react";
import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import {
  type AiUsageSummary,
  fetchAiUsage,
  fetchRoutineRuns,
  type RoutineRunRecord,
} from "../platform/bridge";
import { canUserSeeAgent, useBolsterHqStore } from "../store/useBolsterHqStore";
import { AgentDollSvg, HumanDollSvg } from "./DollArtwork";
import { FaIcon } from "./FaIcon";
import { VoiceMicButton } from "./VoiceMicButton";

interface HqCanvasViewProps {
  activeVoiceTarget: VoiceTarget | null;
  onToggleVoice: (target: VoiceTarget) => void;
}

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.2;

export function HqCanvasView({
  activeVoiceTarget,
  onToggleVoice,
}: HqCanvasViewProps) {
  const theme = useBolsterHqStore((s) => s.theme);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const tasks = useBolsterHqStore((s) => s.tasks);
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const canvasWidgets = useBolsterHqStore((s) => s.canvasWidgets);
  const canvasFilter = useBolsterHqStore((s) => s.canvasFilter);
  const canvasZoom = useBolsterHqStore((s) => s.canvasZoom);
  const selectedDollId = useBolsterHqStore((s) => s.selectedDollId);
  const canvasComposerDraft = useBolsterHqStore((s) => s.canvasComposerDraft);

  const setCanvasFilter = useBolsterHqStore((s) => s.setCanvasFilter);
  const adjustCanvasZoom = useBolsterHqStore((s) => s.adjustCanvasZoom);
  const setSelectedDollId = useBolsterHqStore((s) => s.setSelectedDollId);
  const moveDoll = useBolsterHqStore((s) => s.moveDoll);
  const moveCanvasWidget = useBolsterHqStore((s) => s.moveCanvasWidget);
  const setCanvasComposerDraft = useBolsterHqStore(
    (s) => s.setCanvasComposerDraft,
  );
  const tagOnCanvasComposer = useBolsterHqStore((s) => s.tagOnCanvasComposer);
  const submitCanvasComposer = useBolsterHqStore((s) => s.submitCanvasComposer);
  const openDm = useBolsterHqStore((s) => s.openDm);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const joinPersonView = useBolsterHqStore((s) => s.joinPersonView);

  const viewportRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [showWidgets, setShowWidgets] = useState(false);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary | null>(null);
  const [latestRun, setLatestRun] = useState<RoutineRunRecord | null>(null);

  // Keep refs fresh for smooth native wheel zoom/pan handler
  const panRef = useRef(pan);
  panRef.current = pan;
  const zoomRef = useRef(canvasZoom);
  zoomRef.current = canvasZoom;

  useEffect(() => {
    if (!showWidgets) return;
    void fetchAiUsage(controlPlaneUrl).then(setAiUsage);
    void fetchRoutineRuns(controlPlaneUrl).then((runs) =>
      setLatestRun(runs[0] ?? null),
    );
  }, [controlPlaneUrl, showWidgets]);

  // Smooth infinite trackpad pan + pinch/Cmd+wheel cursor-anchored zoom
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const oldZoom = zoomRef.current;
        const factor = Math.exp(-e.deltaY * 0.004);
        const nextZoom = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, Number((oldZoom * factor).toFixed(3))),
        );
        const ratio = nextZoom / oldZoom;
        const curPan = panRef.current;
        setPan({
          x: cursorX - (cursorX - curPan.x) * ratio,
          y: cursorY - (cursorY - curPan.y) * ratio,
        });
        useBolsterHqStore.setState({ canvasZoom: nextZoom });
      } else {
        setPan((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, []);

  const openTaskCount = tasks.filter((t) => t.status !== "done").length;
  const visibleAgents = agents.filter((a) => canUserSeeAgent(a, currentUserId));
  const showPeople = canvasFilter === "all" || canvasFilter === "people";
  const showAgents = canvasFilter === "all" || canvasFilter === "agents";

  const selectedPerson = selectedDollId?.startsWith("person:")
    ? people.find((p) => p.id === selectedDollId.split(":")[1])
    : null;
  const selectedAgent = selectedDollId?.startsWith("agent:")
    ? visibleAgents.find((a) => a.id === selectedDollId.split(":")[1])
    : null;

  // Click-and-drag empty infinite canvas to pan freely in any direction
  const startCanvasPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (
      (e.target as HTMLElement).closest("[data-canvas-item], button, input")
    ) {
      return;
    }
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setIsPanning(true);
    const startX = e.clientX;
    const startY = e.clientY;
    const originPan = panRef.current;
    let moved = false;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      setPan({ x: originPan.x + dx, y: originPan.y + dy });
    };
    const handleUp = () => {
      setIsPanning(false);
      el.removeEventListener("pointermove", handleMove);
      el.removeEventListener("pointerup", handleUp);
      el.removeEventListener("pointercancel", handleUp);
      if (!moved) setSelectedDollId(null);
    };
    el.addEventListener("pointermove", handleMove);
    el.addEventListener("pointerup", handleUp);
    el.addEventListener("pointercancel", handleUp);
  };

  // Drag any character or widget freely anywhere in infinite world coordinates
  const startItemDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    initialX: number,
    initialY: number,
    onMovePos: (x: number, y: number) => void,
    onClickSelect?: () => void,
  ) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const handleMove = (ev: PointerEvent) => {
      const z = zoomRef.current;
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      onMovePos(initialX + dx, initialY + dy);
    };
    const handleUp = () => {
      el.removeEventListener("pointermove", handleMove);
      el.removeEventListener("pointerup", handleUp);
      el.removeEventListener("pointercancel", handleUp);
      if (!moved && onClickSelect) onClickSelect();
    };
    el.addEventListener("pointermove", handleMove);
    el.addEventListener("pointerup", handleUp);
    el.addEventListener("pointercancel", handleUp);
  };

  const resetCamera = () => {
    setPan({ x: 0, y: 0 });
    useBolsterHqStore.setState({ canvasZoom: 1 });
  };

  const gridStep = Math.max(12, 24 * canvasZoom);

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Infinite Pannable & Zoomable Dot-Grid Canvas */}
      <div
        ref={viewportRef}
        onPointerDown={startCanvasPan}
        className={`relative flex-1 min-h-0 overflow-hidden touch-none select-none b-canvas-grid ${
          isPanning ? "cursor-grabbing" : "cursor-grab"
        }`}
        style={{
          backgroundSize: `${gridStep}px ${gridStep}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {/* World Origin Layer (transforms infinitely in X, Y & Zoom) */}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${canvasZoom})`,
          }}
        >
          {/* Optional Tabletop Widgets (toggled cleanly from bottom-right pill) */}
          {showWidgets &&
            canvasWidgets.map((w) => (
              <div
                key={w.id}
                data-canvas-item="widget"
                onPointerDown={(e) =>
                  startItemDrag(e, w.x, w.y, (nx, ny) =>
                    moveCanvasWidget(w.id, nx, ny),
                  )
                }
                className="absolute b-card p-3 cursor-grab active:cursor-grabbing select-none"
                style={{
                  left: `${w.x}px`,
                  top: `${w.y}px`,
                  width: w.type === "brief" ? "220px" : "280px",
                  boxShadow: "var(--b-shadow-sm)",
                }}
              >
                {w.type === "sticky" && (
                  <>
                    <div
                      className="text-xs font-medium mb-1"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {w.title ?? "Workspace note"}
                    </div>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {w.body}
                    </p>
                  </>
                )}
                {w.type === "runway" && (
                  <>
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className="text-[11px]"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        Live telemetry
                      </span>
                      <button
                        type="button"
                        onClick={() => openSettings("subscriptions")}
                        className="text-[11px] font-medium hover:underline"
                        style={{ color: "var(--b-blueprint)" }}
                      >
                        Open
                      </button>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="b-h text-base leading-none">
                          {openTaskCount}
                        </div>
                        <div
                          className="text-[11px] mt-0.5"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          Open tasks
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="b-h text-base leading-none">
                          ${(aiUsage?.totalUsd ?? 0).toFixed(2)}
                        </div>
                        <div
                          className="text-[11px] mt-0.5"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          Tracked AI spend
                        </div>
                      </div>
                    </div>
                  </>
                )}
                {w.type === "brief" && (
                  <>
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className="text-xs font-medium"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {latestRun ? latestRun.routineName : "Latest brief"}
                      </span>
                      <span
                        className="text-[11px]"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {latestRun
                          ? new Date(latestRun.finishedAt).toLocaleTimeString(
                              [],
                              { hour: "numeric", minute: "2-digit" },
                            )
                          : "Idle"}
                      </span>
                    </div>
                    <p
                      className="text-xs leading-snug line-clamp-3"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {latestRun
                        ? latestRun.summary
                        : "No routine runs yet. Schedule one in Settings → Routines."}
                    </p>
                  </>
                )}
              </div>
            ))}

          {/* Draggable Human Employee 3D Characters */}
          {showPeople &&
            people.map((p) => {
              const isSelected = selectedDollId === `person:${p.id}`;
              return (
                <div
                  key={p.id}
                  data-canvas-item="person"
                  onPointerDown={(e) =>
                    startItemDrag(
                      e,
                      p.x,
                      p.y,
                      (nx, ny) => moveDoll("person", p.id, nx, ny),
                      () =>
                        setSelectedDollId(isSelected ? null : `person:${p.id}`),
                    )
                  }
                  className="group absolute flex flex-col items-center cursor-grab active:cursor-grabbing select-none"
                  style={{
                    left: `${p.x}px`,
                    top: `${p.y}px`,
                    width: "120px",
                  }}
                >
                  <div
                    className={`pointer-events-none absolute -top-7 whitespace-nowrap max-w-[170px] truncate px-2.5 py-1 rounded-full text-[11px] transition-opacity duration-150 ${
                      isSelected
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100"
                    }`}
                    style={{
                      background: "var(--b-white)",
                      border: "1px solid var(--b-pitch-200)",
                      color: "var(--b-pitch-600)",
                      boxShadow: "var(--b-shadow-sm)",
                    }}
                  >
                    {p.activity}
                  </div>

                  <div
                    className="transition-transform duration-150 group-hover:-translate-y-1"
                    style={
                      isSelected
                        ? {
                            filter:
                              "drop-shadow(0 0 10px rgba(251,255,0,0.45))",
                          }
                        : undefined
                    }
                  >
                    <HumanDollSvg person={p} size={104} />
                  </div>

                  <div
                    className="mt-1 text-xs font-medium flex items-center gap-1.5"
                    style={{
                      color: isSelected ? "var(--b-yellow)" : "var(--b-pitch)",
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: "var(--b-yellow)" }}
                    />
                    <span>{p.name.split(" ")[0]}</span>
                  </div>
                </div>
              );
            })}

          {/* Draggable AI Agent 3D Gloopies */}
          {showAgents &&
            visibleAgents.map((a) => {
              const isSelected = selectedDollId === `agent:${a.id}`;
              return (
                <div
                  key={a.id}
                  data-canvas-item="agent"
                  onPointerDown={(e) =>
                    startItemDrag(
                      e,
                      a.x,
                      a.y,
                      (nx, ny) => moveDoll("agent", a.id, nx, ny),
                      () =>
                        setSelectedDollId(isSelected ? null : `agent:${a.id}`),
                    )
                  }
                  className="group absolute flex flex-col items-center cursor-grab active:cursor-grabbing select-none"
                  style={{
                    left: `${a.x}px`,
                    top: `${a.y}px`,
                    width: "120px",
                  }}
                >
                  <div
                    className={`pointer-events-none absolute -top-7 whitespace-nowrap max-w-[170px] truncate px-2.5 py-1 rounded-full text-[11px] transition-opacity duration-150 ${
                      isSelected
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100"
                    }`}
                    style={{
                      background: "var(--b-white)",
                      border: "1px solid var(--b-pitch-200)",
                      color: "var(--b-pitch-600)",
                      boxShadow: "var(--b-shadow-sm)",
                    }}
                  >
                    {a.task}
                  </div>

                  <div
                    className="transition-transform duration-150 group-hover:-translate-y-1"
                    style={
                      isSelected
                        ? {
                            filter:
                              "drop-shadow(0 0 10px rgba(251,255,0,0.45))",
                          }
                        : undefined
                    }
                  >
                    <AgentDollSvg agent={a} theme={theme} size={104} />
                  </div>

                  <div
                    className="mt-1 text-xs font-medium"
                    style={{
                      color: isSelected
                        ? "var(--b-yellow)"
                        : "var(--b-pitch-600)",
                    }}
                  >
                    {a.handle}
                  </div>
                </div>
              );
            })}
        </div>

        {/* Selected Doll Quick Inspector */}
        {(selectedPerson || selectedAgent) && (
          <div
            data-canvas-item="inspector"
            className="absolute top-4 right-4 z-20 w-72 b-card p-4 space-y-3"
            style={{ boxShadow: "var(--b-shadow-md)" }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="b-h text-sm">
                  {selectedPerson ? selectedPerson.name : selectedAgent?.name}
                </div>
                <div
                  className="text-xs"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {selectedPerson
                    ? `${selectedPerson.role} · ${selectedPerson.zone}`
                    : `${selectedAgent?.handle} · ${selectedAgent?.harness}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDollId(null)}
                className="p-1 rounded-lg b-hover-btn"
                aria-label="Close inspector"
              >
                <FaIcon name="x" className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs" style={{ color: "var(--b-body)" }}>
              {selectedPerson ? selectedPerson.activity : selectedAgent?.task}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {selectedPerson ? (
                <>
                  <button
                    type="button"
                    onClick={() => openDm(`person:${selectedPerson.id}`)}
                    className="b-btn b-btn-secondary flex-1"
                  >
                    Direct message
                  </button>
                  <button
                    type="button"
                    onClick={() => joinPersonView(selectedPerson.id)}
                    className="b-btn b-btn-bolster flex-1"
                  >
                    Join screen
                  </button>
                </>
              ) : selectedAgent ? (
                <>
                  <button
                    type="button"
                    onClick={() => openDm(`agent:${selectedAgent.id}`)}
                    className="b-btn b-btn-bolster flex-1"
                  >
                    Direct message
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      tagOnCanvasComposer(selectedAgent.handle);
                      composerRef.current?.focus();
                    }}
                    className="b-btn b-btn-secondary"
                  >
                    Tag {selectedAgent.handle}
                  </button>
                  <button
                    type="button"
                    onClick={() => openSettings("brain")}
                    className="b-btn b-btn-ghost w-full"
                  >
                    Open memory
                  </button>
                </>
              ) : null}
            </div>
          </div>
        )}

        {/* Minimal Floating Bottom-Right Canvas Controls */}
        <div
          data-canvas-item="controls"
          className="fixed md:absolute bottom-20 md:bottom-4 right-4 z-20 b-card px-2 py-1.5 flex items-center gap-1.5"
          style={{
            boxShadow: "var(--b-shadow-md)",
            border: "1px solid var(--b-pitch-200)",
          }}
        >
          {(
            [
              ["all", "All"],
              ["people", "People"],
              ["agents", "Agents"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCanvasFilter(id)}
              className={`b-btn px-2.5 py-1.5 ${canvasFilter === id ? "b-btn-primary" : "b-btn-ghost"}`}
            >
              {label}
            </button>
          ))}
          <span
            className="h-4 w-px mx-0.5"
            style={{ background: "var(--b-pitch-200)" }}
          />
          <button
            type="button"
            onClick={() => setShowWidgets((v) => !v)}
            className={`b-btn px-2.5 py-1.5 ${showWidgets ? "b-btn-primary" : "b-btn-ghost"}`}
            title="Toggle canvas widgets"
          >
            Widgets
          </button>
          <span
            className="h-4 w-px mx-0.5"
            style={{ background: "var(--b-pitch-200)" }}
          />
          <button
            type="button"
            onClick={() => adjustCanvasZoom(-0.1)}
            className="b-btn b-btn-ghost px-1.5 py-1.5"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <FaIcon name="zoomOut" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetCamera}
            className="b-btn b-btn-ghost px-2 py-1 text-xs font-medium tabular-nums"
            title="Reset zoom & recenter canvas"
          >
            {Math.round(canvasZoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => adjustCanvasZoom(0.1)}
            className="b-btn b-btn-ghost px-1.5 py-1.5"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <FaIcon name="zoomIn" className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Home Composer (No star icon, universal Voice Transcription + Send) */}
      <div
        className="px-4 py-3 flex justify-center shrink-0"
        style={{
          background: "var(--b-cement-100)",
          borderTop: "1px solid var(--b-cement-300)",
        }}
      >
        <div
          className="w-full max-w-2xl b-card p-2 flex items-center gap-2 transition"
          style={
            activeVoiceTarget === "canvas"
              ? {
                  borderColor: "var(--b-yellow)",
                  boxShadow: "var(--b-shadow-yellow)",
                }
              : undefined
          }
        >
          <input
            ref={composerRef}
            type="text"
            value={canvasComposerDraft}
            onChange={(e) => setCanvasComposerDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submitCanvasComposer();
            }}
            placeholder={
              activeVoiceTarget === "canvas"
                ? "Listening… speak to transcribe"
                : "Message @coder, @sarah, or anyone on the canvas…"
            }
            className="flex-1 text-xs py-1.5 pl-2.5 pr-1 bg-transparent focus:outline-none"
            style={{ color: "var(--b-pitch)" }}
          />
          <VoiceMicButton
            target="canvas"
            activeTarget={activeVoiceTarget}
            onToggle={onToggleVoice}
          />
          <button
            type="button"
            onClick={() => void submitCanvasComposer()}
            className="b-btn b-btn-bolster"
          >
            <FaIcon name="send" className="w-3 h-3" />
            <span>Send</span>
          </button>
        </div>
      </div>
    </div>
  );
}
