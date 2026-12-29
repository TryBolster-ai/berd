import { cn } from "@/shared/lib/cn";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import { resolveEscalationPath, wouldCreateCycle } from "../lib/orgChart";
import {
  type AiUsageSummary,
  fetchAiUsage,
  fetchRoutineRuns,
  type RoutineRunRecord,
} from "../platform/bridge";
import { canUserSeeAgent, useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import { Badge, Btn } from "../ui";
import { AddCrewDialog } from "./AddCrewDialog";
import { AgentDollSvg, HumanDollSvg } from "./DollArtwork";
import { FaIcon } from "./FaIcon";
import { VoiceMicButton } from "./VoiceMicButton";

interface HqCanvasViewProps {
  activeVoiceTarget: VoiceTarget | null;
  onToggleVoice: (target: VoiceTarget) => void;
}

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.2;
const DOLL_WIDTH = 128;
const DOLL_HEIGHT = 136;

interface WireDragState {
  originId: string;
  originKind: "person" | "agent";
  direction: "up" | "down";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hoverTargetId: string | null;
}

/**
 * HQ Canvas — Living drag-and-drop Gloopie Org Chart on Bolster's infinite blueprint grid.
 *
 * Keeps HQ's animated 3D gloopies and freeform dragging, while adding curved SVG reporting
 * wires between people and agents so unresolved decisions bubble upward into the nearest
 * person's Needs you queue (shown in the toggleable drawer, My day, and macOS Notch).
 */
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
  const setReportsTo = useBolsterHqStore((s) => s.setReportsTo);
  const autoArrangeOrg = useBolsterHqStore((s) => s.autoArrangeOrg);
  const moveCanvasWidget = useBolsterHqStore((s) => s.moveCanvasWidget);
  const setCanvasComposerDraft = useBolsterHqStore(
    (s) => s.setCanvasComposerDraft,
  );
  const tagOnCanvasComposer = useBolsterHqStore((s) => s.tagOnCanvasComposer);
  const submitCanvasComposer = useBolsterHqStore((s) => s.submitCanvasComposer);
  const openDm = useBolsterHqStore((s) => s.openDm);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const joinPersonView = useBolsterHqStore((s) => s.joinPersonView);
  const switchView = useBolsterHqStore((s) => s.switchView);

  const pendingEscalations = useGovernanceStore((s) => s.pending);
  const createEscalation = useGovernanceStore((s) => s.createEscalation);
  const decideEscalation = useGovernanceStore((s) => s.decideEscalation);

  const viewportRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [showWidgets, setShowWidgets] = useState(false);
  const [showNeedsDrawer, setShowNeedsDrawer] = useState(false);
  const [addCrewManagerId, setAddCrewManagerId] = useState<string | null>(null);
  const [addCrewOpen, setAddCrewOpen] = useState(false);
  const [wireDrag, setWireDrag] = useState<WireDragState | null>(null);
  const [highlightedPathIds, setHighlightedPathIds] = useState<string[]>([]);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary | null>(null);
  const [latestRun, setLatestRun] = useState<RoutineRunRecord | null>(null);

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
  const visibleAgents = useMemo(
    () => agents.filter((a) => canUserSeeAgent(a, currentUserId)),
    [agents, currentUserId],
  );
  const showPeople = canvasFilter === "all" || canvasFilter === "people";
  const showAgents = canvasFilter === "all" || canvasFilter === "agents";

  const selectedPerson = selectedDollId?.startsWith("person:")
    ? people.find((p) => p.id === selectedDollId.split(":")[1])
    : null;
  const selectedAgent = selectedDollId?.startsWith("agent:")
    ? visibleAgents.find((a) => a.id === selectedDollId.split(":")[1])
    : null;

  const selectedEscalation = useMemo(() => {
    const id = selectedPerson?.id ?? selectedAgent?.id;
    return id ? resolveEscalationPath(people, visibleAgents, id) : null;
  }, [selectedPerson, selectedAgent, people, visibleAgents]);

  // Count how many pending escalations land on each person
  const personNeedsCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of pendingEscalations) {
      if (item.ownerId) {
        counts.set(item.ownerId, (counts.get(item.ownerId) ?? 0) + 1);
      }
    }
    return counts;
  }, [pendingEscalations]);

  const escalatingAgentIds = useMemo(
    () => new Set(pendingEscalations.map((i) => i.originAgentId)),
    [pendingEscalations],
  );

  // World-coordinate map of all visible nodes for curved reporting wires
  const visibleNodesMap = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        kind: "person" | "agent";
        name: string;
        reportsTo: string | null;
        x: number;
        y: number;
      }
    >();
    if (showPeople) {
      for (const p of people) {
        map.set(p.id, {
          id: p.id,
          kind: "person",
          name: p.name,
          reportsTo: p.reportsTo ?? null,
          x: p.x,
          y: p.y,
        });
      }
    }
    if (showAgents) {
      for (const a of visibleAgents) {
        map.set(a.id, {
          id: a.id,
          kind: "agent",
          name: a.handle,
          reportsTo: a.reportsTo ?? null,
          x: a.x,
          y: a.y,
        });
      }
    }
    return map;
  }, [people, visibleAgents, showPeople, showAgents]);

  const myNeeds = useMemo(
    () =>
      pendingEscalations.filter(
        (i) => !i.ownerId || i.ownerId === currentUserId,
      ),
    [pendingEscalations, currentUserId],
  );

  // Click-and-drag empty infinite canvas to pan freely
  const startCanvasPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (
      (e.target as HTMLElement).closest(
        "[data-canvas-item], [data-org-port], button, input",
      )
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

  // Drag any character or widget freely in world coordinates
  const startItemDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    initialX: number,
    initialY: number,
    onMovePos: (x: number, y: number) => void,
    onClickSelect?: () => void,
  ) => {
    if ((e.target as HTMLElement).closest("button, [data-org-port]")) return;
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
      el.removeEventListener("pointerup", handleMove);
      el.removeEventListener("pointercancel", handleUp);
      if (!moved && onClickSelect) onClickSelect();
    };
    el.addEventListener("pointermove", handleMove);
    el.addEventListener("pointerup", handleUp);
    el.addEventListener("pointercancel", handleUp);
  };

  // Drag from any doll's top/bottom Blueprint port dot to wire a reporting line
  const startWireDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    originId: string,
    originKind: "person" | "agent",
    direction: "up" | "down",
    nodeX: number,
    nodeY: number,
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const vp = viewportRef.current;
    if (!vp) return;
    const x1 = nodeX + DOLL_WIDTH / 2;
    const y1 = direction === "up" ? nodeY + 2 : nodeY + DOLL_HEIGHT - 2;

    const toWorld = (clientX: number, clientY: number) => {
      const rect = vp.getBoundingClientRect();
      return {
        wx: (clientX - rect.left - panRef.current.x) / zoomRef.current,
        wy: (clientY - rect.top - panRef.current.y) / zoomRef.current,
      };
    };

    const initial = toWorld(e.clientX, e.clientY);
    let latestTarget: string | null = null;
    setWireDrag({
      originId,
      originKind,
      direction,
      x1,
      y1,
      x2: initial.wx,
      y2: initial.wy,
      hoverTargetId: null,
    });

    const handleMove = (ev: PointerEvent) => {
      const { wx, wy } = toWorld(ev.clientX, ev.clientY);
      const under = document
        .elementsFromPoint(ev.clientX, ev.clientY)
        .map((el) => el.closest?.("[data-org-node-id]") as HTMLElement | null)
        .find(Boolean);
      const tid = under?.dataset?.orgNodeId ?? null;
      let validTarget: string | null = null;
      if (tid && tid !== originId) {
        const childId = direction === "up" ? originId : tid;
        const mgrId = direction === "up" ? tid : originId;
        if (!wouldCreateCycle(people, agents, childId, mgrId)) {
          validTarget = tid;
        }
      }
      latestTarget = validTarget;
      setWireDrag((prev) =>
        prev ? { ...prev, x2: wx, y2: wy, hoverTargetId: validTarget } : null,
      );
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      setWireDrag(null);
      if (latestTarget) {
        const childId = direction === "up" ? originId : latestTarget;
        const mgrId = direction === "up" ? latestTarget : originId;
        const childIsPerson = people.some((p) => p.id === childId);
        setReportsTo(childIsPerson ? "person" : "agent", childId, mgrId);
        const childLabel =
          people.find((p) => p.id === childId)?.name ??
          agents.find((a) => a.id === childId)?.handle ??
          childId;
        const mgrLabel =
          people.find((p) => p.id === mgrId)?.name ??
          agents.find((a) => a.id === mgrId)?.handle ??
          mgrId;
        toast.success(`Wired ${childLabel} → ${mgrLabel}`);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const resetCamera = () => {
    setPan({ x: 0, y: 0 });
    useBolsterHqStore.setState({ canvasZoom: 1 });
  };

  const simulateBubbleUp = async (agentId: string, handle: string) => {
    const resolved = resolveEscalationPath(people, visibleAgents, agentId);
    setHighlightedPathIds(resolved.path.map((h) => h.id));
    await createEscalation({
      originAgentId: agentId,
      title: `${handle} needs sign-off before sending external update`,
      meta: `Bubbled along ${resolved.path.map((p) => p.name).join(" → ")}`,
      kind: "Approval gate",
      scope: "#general",
      toolName: "hq.outbound_send",
      appName: "Bolster HQ",
    });
    setShowNeedsDrawer(true);
    toast.success(`Bubbled up to ${resolved.ownerName}'s Needs you`);
  };

  const gridStep = Math.max(16, 32 * canvasZoom);

  return (
    <div className="h-full flex flex-col min-h-0">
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
        {/* Top-Left Org Chart Hint & Quick Actions */}
        <div
          data-canvas-item="org-toolbar"
          className="absolute top-3 left-3 z-20 b-card px-2.5 py-1.5 flex flex-wrap items-center gap-2 text-xs"
          style={{ boxShadow: "var(--b-shadow-md)" }}
        >
          <span className="b-h text-xs">Org chart</span>
          <span style={{ color: "var(--b-pitch-500)" }}>
            Drag gloopies or drag blue dots to wire reporting lines
          </span>
          <Btn
            severity="bolster"
            size="xs"
            icon="plus"
            onClick={() => {
              setAddCrewManagerId(
                selectedPerson?.id ?? selectedAgent?.id ?? currentUserId,
              );
              setAddCrewOpen(true);
            }}
          >
            Add agent or crew
          </Btn>
          <Btn
            severity="secondary"
            size="xs"
            onClick={() => setShowNeedsDrawer((v) => !v)}
          >
            Needs you ({pendingEscalations.length})
          </Btn>
        </div>

        {/* World Origin Layer (transforms infinitely in X, Y & Zoom) */}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${canvasZoom})`,
          }}
        >
          {/* Curved SVG Reporting-Lines Layer behind the animated 3D gloopies */}
          <svg
            className="absolute top-0 left-0 pointer-events-none"
            width="2400"
            height="1600"
            style={{ overflow: "visible" }}
            aria-label="Org chart reporting lines"
          >
            {[...visibleNodesMap.values()].map((child) => {
              if (!child.reportsTo) return null;
              const parent = visibleNodesMap.get(child.reportsTo);
              if (!parent) return null;
              const x1 = child.x + DOLL_WIDTH / 2;
              const y1 = child.y + 4;
              const x2 = parent.x + DOLL_WIDTH / 2;
              const y2 = parent.y + DOLL_HEIGHT - 2;
              const dy = Math.max(42, Math.abs(y1 - y2) * 0.55);
              const d = `M ${x1} ${y1} C ${x1} ${y1 - dy}, ${x2} ${y2 + dy}, ${x2} ${y2}`;
              const idx = highlightedPathIds.indexOf(child.id);
              const isHighlighted =
                idx >= 0 && highlightedPathIds[idx + 1] === parent.id;
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              return (
                <g key={`${child.id}->${parent.id}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke={
                      isHighlighted
                        ? "var(--b-blueprint)"
                        : "var(--b-line-input)"
                    }
                    strokeWidth={isHighlighted ? 2.5 : 1.6}
                    strokeDasharray={isHighlighted ? "7 5" : undefined}
                  />
                  <circle
                    cx={x2}
                    cy={y2 + 2}
                    r={3.2}
                    fill={
                      isHighlighted
                        ? "var(--b-blueprint)"
                        : "var(--b-pitch-500)"
                    }
                  />
                  {/* biome-ignore lint/a11y/useSemanticElements: SVG <g> cannot use HTML <button> inside <svg> */}
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={`Unlink ${child.name.replace(/^@/, "")} from ${parent.name.replace(/^@/, "")}`}
                    className="pointer-events-auto cursor-pointer opacity-60 hover:opacity-100"
                    transform={`translate(${mx}, ${my})`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        setReportsTo(child.kind, child.id, null);
                        toast.message(
                          `Unlinked ${child.name} from ${parent.name}`,
                        );
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setReportsTo(child.kind, child.id, null);
                      toast.message(
                        `Unlinked ${child.name} from ${parent.name}`,
                      );
                    }}
                  >
                    <title>
                      Click to unlink {child.name.replace(/^@/, "")} from{" "}
                      {parent.name.replace(/^@/, "")}
                    </title>
                    <circle
                      r={8}
                      fill="var(--b-white)"
                      stroke="var(--b-line-input)"
                      strokeWidth={1.2}
                    />
                    <path
                      d="M -2.5 -2.5 L 2.5 2.5 M 2.5 -2.5 L -2.5 2.5"
                      stroke="var(--b-pitch-600)"
                      strokeWidth={1.3}
                      strokeLinecap="round"
                    />
                  </g>
                </g>
              );
            })}

            {wireDrag && (
              <path
                d={`M ${wireDrag.x1} ${wireDrag.y1} C ${wireDrag.x1} ${
                  wireDrag.y1 + (wireDrag.y2 > wireDrag.y1 ? 45 : -45)
                }, ${wireDrag.x2} ${
                  wireDrag.y2 - (wireDrag.y2 > wireDrag.y1 ? 45 : -45)
                }, ${wireDrag.x2} ${wireDrag.y2}`}
                fill="none"
                stroke="var(--b-blueprint)"
                strokeWidth={2.2}
                strokeDasharray="6 4"
              />
            )}
          </svg>

          {/* Optional Tabletop Widgets */}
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
                className="absolute b-card p-4 cursor-grab active:cursor-grabbing select-none"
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
                        className="text-xs"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        Live telemetry
                      </span>
                      <button
                        type="button"
                        onClick={() => openSettings("subscriptions")}
                        className="text-xs font-medium hover:underline"
                        style={{ color: "var(--b-blueprint)" }}
                      >
                        Open
                      </button>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="b-h text-base leading-none tabular-nums">
                          {openTaskCount}
                        </div>
                        <div
                          className="text-xs mt-0.5"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          Open tasks
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="b-h text-base leading-none tabular-nums">
                          ${(aiUsage?.totalUsd ?? 0).toFixed(2)}
                        </div>
                        <div
                          className="text-xs mt-0.5"
                          style={{ color: "var(--b-pitch-500)" }}
                        >
                          AI spend
                        </div>
                      </div>
                    </div>
                  </>
                )}
                {w.type === "brief" && (
                  <div className="space-y-1">
                    <div
                      className="text-xs font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {latestRun ? latestRun.routineName : "Latest brief"}
                    </div>
                    <p
                      className="text-xs leading-relaxed line-clamp-3"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {latestRun
                        ? latestRun.summary
                        : "No routine runs yet. Schedule one in channel Workflows."}
                    </p>
                  </div>
                )}
              </div>
            ))}

          {/* Draggable Human Employee 3D Characters */}
          {showPeople &&
            people.map((p) => {
              const isSelected = selectedDollId === `person:${p.id}`;
              const isDropTarget = wireDrag?.hoverTargetId === p.id;
              const inPath = highlightedPathIds.includes(p.id);
              const needsCount = personNeedsCounts.get(p.id) ?? 0;
              return (
                <div
                  key={p.id}
                  data-canvas-item="person"
                  data-org-node-id={p.id}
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
                  className={cn(
                    "group absolute flex flex-col items-center cursor-grab active:cursor-grabbing select-none rounded-xl transition-colors",
                    isDropTarget && "ring-2 ring-[var(--b-blueprint)]",
                  )}
                  style={{
                    left: `${p.x}px`,
                    top: `${p.y}px`,
                    width: `${DOLL_WIDTH}px`,
                    height: `${DOLL_HEIGHT}px`,
                    background: isDropTarget
                      ? "var(--b-blueprint-50)"
                      : undefined,
                  }}
                >
                  {/* Top Reporting Port (Drag to manager) */}
                  <button
                    type="button"
                    data-org-port="up"
                    aria-label={`Set who ${p.name} reports to`}
                    title={`Drag to set who ${p.name} reports to`}
                    onPointerDown={(e) =>
                      startWireDrag(e, p.id, "person", "up", p.x, p.y)
                    }
                    className="w-3.5 h-3.5 rounded-full -mb-1 z-20 cursor-crosshair opacity-75 group-hover:opacity-100 hover:scale-125 transition-transform"
                    style={{
                      background: "var(--b-white)",
                      border: "2px solid var(--b-blueprint)",
                    }}
                  />

                  <div
                    className={`pointer-events-none absolute -top-7 whitespace-nowrap max-w-[175px] truncate px-2.5 py-1 rounded-full text-xs transition-opacity duration-150 ${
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
                    className="relative transition-transform duration-150 group-hover:-translate-y-1"
                    style={
                      isSelected
                        ? {
                            filter:
                              "drop-shadow(0 0 10px rgba(251,255,0,0.45))",
                          }
                        : inPath
                          ? {
                              filter:
                                "drop-shadow(0 0 10px rgba(8,75,255,0.45))",
                            }
                          : undefined
                    }
                  >
                    <HumanDollSvg person={p} size={88} />
                    {needsCount > 0 && (
                      <span
                        className="absolute top-0 right-0 px-1.5 py-0.5 rounded-full text-[11px] font-medium tabular-nums"
                        style={{
                          background: "var(--b-blueprint)",
                          color: "#ffffff",
                        }}
                      >
                        {needsCount}
                      </span>
                    )}
                  </div>

                  <div
                    className="mt-0.5 px-2 py-0.5 rounded-(--b-radius) text-center max-w-full"
                    style={{
                      background: "var(--b-white)",
                      border: `1px solid ${
                        isSelected
                          ? "var(--b-pitch)"
                          : inPath
                            ? "var(--b-blueprint)"
                            : "var(--b-line-card)"
                      }`,
                    }}
                  >
                    <div
                      className="text-xs font-medium flex items-center justify-center gap-1 truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ background: "var(--b-yellow)" }}
                      />
                      <span className="truncate">{p.name.split(" ")[0]}</span>
                    </div>
                    <div
                      className="text-[11px] truncate"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {p.role}
                    </div>
                  </div>

                  {/* Bottom Direct Reports Port */}
                  <button
                    type="button"
                    data-org-port="down"
                    aria-label={`Drag onto someone who reports to ${p.name}`}
                    title={`Drag onto a gloopie so they report to ${p.name}`}
                    onPointerDown={(e) =>
                      startWireDrag(e, p.id, "person", "down", p.x, p.y)
                    }
                    className="w-3.5 h-3.5 rounded-full -mt-1 z-20 cursor-crosshair opacity-75 group-hover:opacity-100 hover:scale-125 transition-transform"
                    style={{
                      background: "var(--b-white)",
                      border: "2px solid var(--b-blueprint)",
                    }}
                  />
                </div>
              );
            })}

          {/* Draggable AI Agent 3D Gloopies */}
          {showAgents &&
            visibleAgents.map((a) => {
              const isSelected = selectedDollId === `agent:${a.id}`;
              const isDropTarget = wireDrag?.hoverTargetId === a.id;
              const inPath = highlightedPathIds.includes(a.id);
              const isEscalating = escalatingAgentIds.has(a.id);
              return (
                <div
                  key={a.id}
                  data-canvas-item="agent"
                  data-org-node-id={a.id}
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
                  className={cn(
                    "group absolute flex flex-col items-center cursor-grab active:cursor-grabbing select-none rounded-xl transition-colors",
                    isDropTarget && "ring-2 ring-[var(--b-blueprint)]",
                  )}
                  style={{
                    left: `${a.x}px`,
                    top: `${a.y}px`,
                    width: `${DOLL_WIDTH}px`,
                    height: `${DOLL_HEIGHT}px`,
                    background: isDropTarget
                      ? "var(--b-blueprint-50)"
                      : undefined,
                  }}
                >
                  <button
                    type="button"
                    data-org-port="up"
                    aria-label={`Set who ${a.name} reports to`}
                    title={`Drag to set who ${a.handle} reports to`}
                    onPointerDown={(e) =>
                      startWireDrag(e, a.id, "agent", "up", a.x, a.y)
                    }
                    className="w-3.5 h-3.5 rounded-full -mb-1 z-20 cursor-crosshair opacity-75 group-hover:opacity-100 hover:scale-125 transition-transform"
                    style={{
                      background: "var(--b-white)",
                      border: "2px solid var(--b-blueprint)",
                    }}
                  />

                  <div
                    className={`pointer-events-none absolute -top-7 whitespace-nowrap max-w-[175px] truncate px-2.5 py-1 rounded-full text-xs transition-opacity duration-150 ${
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
                    className="relative transition-transform duration-150 group-hover:-translate-y-1"
                    style={
                      isSelected
                        ? {
                            filter:
                              "drop-shadow(0 0 10px rgba(251,255,0,0.45))",
                          }
                        : inPath
                          ? {
                              filter:
                                "drop-shadow(0 0 10px rgba(8,75,255,0.45))",
                            }
                          : undefined
                    }
                  >
                    <AgentDollSvg agent={a} theme={theme} size={88} />
                    {isEscalating && (
                      <span
                        className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full"
                        style={{
                          background: "var(--b-orange)",
                          border: "1.5px solid var(--b-white)",
                        }}
                        title="Waiting on human approval"
                      />
                    )}
                  </div>

                  <div
                    className="mt-0.5 px-2 py-0.5 rounded-(--b-radius) text-center max-w-full"
                    style={{
                      background: "var(--b-white)",
                      border: `1px solid ${
                        isSelected
                          ? "var(--b-pitch)"
                          : inPath
                            ? "var(--b-blueprint)"
                            : "var(--b-line-card)"
                      }`,
                    }}
                  >
                    <div
                      className="text-xs font-medium truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {a.handle}
                    </div>
                    <div
                      className="text-[11px] truncate"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {a.name}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-org-port="down"
                    aria-label={`Drag onto someone who reports to ${a.name}`}
                    title={`Drag onto a gloopie so they report to ${a.handle}`}
                    onPointerDown={(e) =>
                      startWireDrag(e, a.id, "agent", "down", a.x, a.y)
                    }
                    className="w-3.5 h-3.5 rounded-full -mt-1 z-20 cursor-crosshair opacity-75 group-hover:opacity-100 hover:scale-125 transition-transform"
                    style={{
                      background: "var(--b-white)",
                      border: "2px solid var(--b-blueprint)",
                    }}
                  />
                </div>
              );
            })}
        </div>

        {/* Toggleable Right Needs You Drawer */}
        {showNeedsDrawer && (
          <aside
            data-canvas-item="needs-drawer"
            className="absolute top-3 right-3 bottom-16 z-30 w-80 b-card flex flex-col overflow-hidden"
            style={{ boxShadow: "var(--b-shadow-md)" }}
          >
            <div
              className="px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0"
              style={{
                background: "var(--b-cement-100)",
                borderBottom: "1px solid var(--b-line-card)",
              }}
            >
              <div className="flex items-center gap-2">
                <span className="b-h text-sm">Needs you</span>
                <Badge tone="info">{pendingEscalations.length}</Badge>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => switchView("myday")}
                  className="text-xs font-medium hover:underline px-1.5"
                  style={{ color: "var(--b-blueprint)" }}
                >
                  Open My day
                </button>
                <button
                  type="button"
                  onClick={() => setShowNeedsDrawer(false)}
                  className="b-icon-btn b-icon-btn-sm b-hover-btn"
                  aria-label="Close Needs you drawer"
                >
                  <FaIcon name="x" className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div
              className="flex-1 overflow-y-auto divide-y"
              style={{ borderColor: "var(--b-line-card)" }}
            >
              {pendingEscalations.length === 0 ? (
                <div
                  className="p-6 text-center text-xs"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  No pending escalations on the Org Chart.
                </div>
              ) : (
                pendingEscalations.map((item) => (
                  <article
                    key={item.id}
                    className="p-3 space-y-1.5 text-xs"
                    onMouseEnter={() =>
                      setHighlightedPathIds(
                        item.escalationPath.map((h) => h.id),
                      )
                    }
                    onMouseLeave={() => setHighlightedPathIds([])}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={item.financial ? "danger" : "plain"}>
                        {item.kind}
                      </Badge>
                      <span style={{ color: "var(--b-pitch-500)" }}>
                        For {item.ownerName}
                      </span>
                    </div>
                    <div
                      className="font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {item.title}
                    </div>
                    <div style={{ color: "var(--b-blueprint)" }}>
                      {item.escalationPath.map((h) => h.name).join(" → ")}
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      {!item.financial && (
                        <Btn
                          severity="secondary"
                          size="xs"
                          action={() =>
                            decideEscalation(item.id, "approve", true)
                          }
                        >
                          Trust {item.scope}
                        </Btn>
                      )}
                      <Btn
                        severity={item.financial ? "secondary" : "info"}
                        size="xs"
                        action={() =>
                          decideEscalation(item.id, "approve", false)
                        }
                      >
                        Approve
                      </Btn>
                    </div>
                  </article>
                ))
              )}
            </div>
            {myNeeds.length > 0 && (
              <div
                className="px-3.5 py-2 text-xs shrink-0"
                style={{
                  background: "var(--b-cement-100)",
                  borderTop: "1px solid var(--b-line-card)",
                  color: "var(--b-pitch-600)",
                }}
              >
                {myNeeds.length} bubbled up to you personally
              </div>
            )}
          </aside>
        )}

        {/* Selected Doll Quick Inspector */}
        {!showNeedsDrawer && (selectedPerson || selectedAgent) && (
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
                className="b-icon-btn b-icon-btn-sm b-hover-btn"
                aria-label="Close inspector"
              >
                <FaIcon name="x" className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs" style={{ color: "var(--b-body)" }}>
              {selectedPerson ? selectedPerson.activity : selectedAgent?.task}
            </p>
            {selectedEscalation && (
              <div
                className="rounded-(--b-radius) p-2.5 text-xs space-y-0.5"
                style={{ background: "var(--b-cement-100)" }}
              >
                <div style={{ color: "var(--b-pitch-500)" }}>
                  Escalation path
                </div>
                <div
                  className="font-medium"
                  style={{ color: "var(--b-blueprint)" }}
                >
                  {selectedEscalation.path.map((h) => h.name).join(" → ")}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {selectedPerson ? (
                <>
                  <Btn
                    severity="secondary"
                    size="sm"
                    className="flex-1"
                    onClick={() => openDm(`person:${selectedPerson.id}`)}
                  >
                    Direct message
                  </Btn>
                  <Btn
                    severity="bolster"
                    size="sm"
                    className="flex-1"
                    onClick={() => joinPersonView(selectedPerson.id)}
                  >
                    Join screen
                  </Btn>
                </>
              ) : selectedAgent ? (
                <>
                  <Btn
                    severity="info"
                    size="sm"
                    className="w-full"
                    action={() =>
                      simulateBubbleUp(selectedAgent.id, selectedAgent.handle)
                    }
                  >
                    Simulate escalation bubble-up
                  </Btn>
                  <Btn
                    severity="bolster"
                    size="sm"
                    className="flex-1"
                    onClick={() => openDm(`agent:${selectedAgent.id}`)}
                  >
                    Direct message
                  </Btn>
                  <Btn
                    severity="secondary"
                    size="sm"
                    onClick={() => {
                      tagOnCanvasComposer(selectedAgent.handle);
                      composerRef.current?.focus();
                    }}
                  >
                    Tag {selectedAgent.handle}
                  </Btn>
                </>
              ) : null}
              <Btn
                severity="tertiary-borderless"
                size="sm"
                className="w-full"
                icon="plus"
                onClick={() => {
                  setAddCrewManagerId(
                    selectedPerson?.id ?? selectedAgent?.id ?? null,
                  );
                  setAddCrewOpen(true);
                }}
              >
                Add direct report or crew
              </Btn>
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
              className={`b-btn px-2.5 py-1.5 ${canvasFilter === id ? "b-btn-selected" : "b-btn-ghost"}`}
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
            onClick={() => {
              autoArrangeOrg();
              resetCamera();
            }}
            className="b-btn b-btn-ghost px-2.5 py-1.5"
            title="Auto-arrange org chart hierarchy"
          >
            Auto-arrange
          </button>
          <button
            type="button"
            onClick={() => setShowWidgets((v) => !v)}
            className={`b-btn px-2.5 py-1.5 ${showWidgets ? "b-btn-selected" : "b-btn-ghost"}`}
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

      {/* Bottom Home Composer */}
      <div
        className="px-4 py-3 flex justify-center shrink-0"
        style={{
          background: "var(--b-cement-100)",
          borderTop: "1px solid var(--b-cement-300)",
        }}
      >
        <div
          className={cn(
            "w-full max-w-2xl b-composer p-2 flex items-center gap-2",
            activeVoiceTarget === "canvas" && "b-composer-listening",
          )}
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
            className="flex-1 text-xs py-1.5 pl-2.5 pr-1 bg-transparent outline-none [box-shadow:none]"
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

      {addCrewOpen && (
        <AddCrewDialog
          defaultManagerId={addCrewManagerId}
          onClose={() => setAddCrewOpen(false)}
        />
      )}
    </div>
  );
}
