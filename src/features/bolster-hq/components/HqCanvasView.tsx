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

const ZONES = [
  { id: "eng", label: "Engineering", x: 24, y: 24, w: 330, h: 368 },
  { id: "design", label: "Design & Brand", x: 374, y: 24, w: 320, h: 192 },
  { id: "mkt", label: "Marketing & Ads", x: 714, y: 24, w: 330, h: 368 },
  { id: "exec", label: "Leadership & Ops", x: 24, y: 416, w: 1020, h: 184 },
];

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

  const composerRef = useRef<HTMLInputElement>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary | null>(null);
  const [latestRun, setLatestRun] = useState<RoutineRunRecord | null>(null);

  useEffect(() => {
    void fetchAiUsage(controlPlaneUrl).then(setAiUsage);
    void fetchRoutineRuns(controlPlaneUrl).then((runs) =>
      setLatestRun(runs[0] ?? null),
    );
  }, [controlPlaneUrl]);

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

  const startDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    initialX: number,
    initialY: number,
    onMovePos: (x: number, y: number) => void,
    onClickSelect?: () => void,
  ) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const handleMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / canvasZoom;
      const dy = (ev.clientY - startY) / canvasZoom;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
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

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Freeform 2D Spatial Tabletop Viewport */}
      <div className="relative flex-1 min-h-0 overflow-auto b-scroll b-canvas-grid">
        <div
          className="relative"
          style={{
            width: `${Math.round(1070 * canvasZoom)}px`,
            height: `${Math.round(624 * canvasZoom)}px`,
            minWidth: "100%",
            minHeight: "100%",
          }}
        >
          <div
            className="relative origin-top-left"
            style={{
              width: "1070px",
              height: "624px",
              transform: `scale(${canvasZoom})`,
            }}
          >
            {/* Team Zones */}
            {ZONES.map((z) => (
              <div
                key={z.id}
                className="absolute rounded-[0.5rem] pointer-events-none"
                style={{
                  left: `${z.x}px`,
                  top: `${z.y}px`,
                  width: `${z.w}px`,
                  height: `${z.h}px`,
                  background: "var(--b-zone-bg)",
                  border: "1px dashed var(--b-pitch-300)",
                }}
              >
                <span
                  className="inline-block px-3 py-2 text-xs font-medium"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {z.label}
                </span>
              </div>
            ))}

            {/* Draggable Tabletop Widgets */}
            {canvasWidgets.map((w) => (
              <div
                key={w.id}
                onPointerDown={(e) =>
                  startDrag(e, w.x, w.y, (nx, ny) =>
                    moveCanvasWidget(w.id, nx, ny),
                  )
                }
                className="absolute b-card p-3 cursor-grab active:cursor-grabbing select-none"
                style={{
                  left: `${w.x}px`,
                  top: `${w.y}px`,
                  width: w.type === "brief" ? "214px" : "320px",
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
                        : "No routine runs yet. Run or schedule a routine in Settings → Routines & cron."}
                    </p>
                  </>
                )}
              </div>
            ))}

            {/* Draggable Human Employee Dolls */}
            {showPeople &&
              people.map((p) => {
                const isSelected = selectedDollId === `person:${p.id}`;
                return (
                  <div
                    key={p.id}
                    onPointerDown={(e) =>
                      startDrag(
                        e,
                        p.x,
                        p.y,
                        (nx, ny) => moveDoll("person", p.id, nx, ny),
                        () =>
                          setSelectedDollId(
                            isSelected ? null : `person:${p.id}`,
                          ),
                      )
                    }
                    className="absolute flex flex-col items-center cursor-grab active:cursor-grabbing select-none"
                    style={{
                      left: `${p.x}px`,
                      top: `${p.y}px`,
                      width: "120px",
                    }}
                  >
                    <div
                      className="px-2 py-0.5 rounded-[0.25rem] text-[11px] truncate max-w-[148px] mb-0.5"
                      style={{
                        background: "var(--b-white)",
                        border: "1px solid var(--b-pitch-200)",
                        color: "var(--b-pitch-600)",
                        boxShadow: "var(--b-shadow-xs)",
                      }}
                    >
                      {p.activity}
                    </div>
                    <div
                      className="transition-transform hover:-translate-y-0.5"
                      style={
                        isSelected
                          ? {
                              filter:
                                "drop-shadow(0 0 6px rgba(251,255,0,0.65))",
                            }
                          : undefined
                      }
                    >
                      <HumanDollSvg person={p} />
                    </div>
                    <div
                      className="mt-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1.5"
                      style={{
                        background: "var(--b-white)",
                        border: isSelected
                          ? "1px solid var(--b-yellow)"
                          : "1px solid var(--b-pitch-200)",
                        color: "var(--b-pitch)",
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: "var(--b-yellow)" }}
                      />
                      <span>{p.name.split(" ")[0]}</span>
                    </div>
                  </div>
                );
              })}

            {/* Draggable Agent Dolls */}
            {showAgents &&
              visibleAgents.map((a) => {
                const isSelected = selectedDollId === `agent:${a.id}`;
                return (
                  <div
                    key={a.id}
                    onPointerDown={(e) =>
                      startDrag(
                        e,
                        a.x,
                        a.y,
                        (nx, ny) => moveDoll("agent", a.id, nx, ny),
                        () =>
                          setSelectedDollId(
                            isSelected ? null : `agent:${a.id}`,
                          ),
                      )
                    }
                    className="absolute flex flex-col items-center cursor-grab active:cursor-grabbing select-none"
                    style={{
                      left: `${a.x}px`,
                      top: `${a.y}px`,
                      width: "120px",
                    }}
                  >
                    <div
                      className="px-2 py-0.5 rounded-[0.25rem] text-[11px] truncate max-w-[144px] mb-0.5"
                      style={{
                        background: "var(--b-white)",
                        border: "1px solid var(--b-pitch-200)",
                        color: "var(--b-pitch-600)",
                        boxShadow: "var(--b-shadow-xs)",
                      }}
                    >
                      {a.task}
                    </div>
                    <div
                      className={
                        a.status === "working" ? "hq-doll-working" : ""
                      }
                    >
                      <AgentDollSvg agent={a} theme={theme} />
                    </div>
                    <div
                      className="mt-0.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1.5"
                      style={{
                        background: "var(--b-ai-bg)",
                        color: "var(--b-ai-fg)",
                        border: isSelected
                          ? "1px solid var(--b-yellow)"
                          : "1px solid var(--b-ai-border)",
                      }}
                    >
                      <span>{a.handle}</span>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Selected Doll Quick Inspector */}
        {(selectedPerson || selectedAgent) && (
          <div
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
                className="p-1 rounded-[0.2rem] b-hover-btn"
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

        {/* Floating Bottom-Right Canvas Controls (Filter + Zoom) */}
        <div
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
            onClick={() => adjustCanvasZoom(-0.1)}
            className="b-btn b-btn-ghost px-1.5 py-1.5"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <FaIcon name="zoomOut" className="w-3.5 h-3.5" />
          </button>
          <span
            className="text-xs font-medium px-1 tabular-nums"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {Math.round(canvasZoom * 100)}%
          </span>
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
