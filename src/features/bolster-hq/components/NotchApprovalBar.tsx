import { useMemo } from "react";
import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useGovernanceStore } from "../store/useGovernanceStore";
import { Badge, Btn } from "../ui";
import { FaIcon } from "./FaIcon";

/**
 * Floating top-center Notch quick-approval & voice bar (⌘⇧Space or topbar pill).
 *
 * Surfaces only the signed-in user's bubbled-up Needs you queue for 1-second
 * Approve / Don't ask again / Voice capture without switching pages.
 */
export function NotchApprovalBar({
  activeVoiceTarget,
  onToggleVoice,
}: {
  activeVoiceTarget: VoiceTarget | null;
  onToggleVoice: (target: VoiceTarget) => void;
}) {
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const switchView = useBolsterHqStore((s) => s.switchView);

  const notchOpen = useGovernanceStore((s) => s.notchOpen);
  const setNotchOpen = useGovernanceStore((s) => s.setNotchOpen);
  const pending = useGovernanceStore((s) => s.pending);
  const decideEscalation = useGovernanceStore((s) => s.decideEscalation);

  const mine = useMemo(
    () => pending.filter((i) => !i.ownerId || i.ownerId === currentUserId),
    [pending, currentUserId],
  );

  if (!notchOpen) return null;
  const top = mine[0] ?? null;
  const listening = activeVoiceTarget === "canvas";

  return (
    <div
      className="fixed top-[58px] left-1/2 -translate-x-1/2 z-50 w-[min(480px,calc(100vw-24px))] rounded-2xl p-3.5 space-y-2.5 text-xs"
      style={{
        background: "#1c1a1b",
        color: "#f4f3f4",
        border: "1px solid #443f41",
        boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
      }}
      role="dialog"
      aria-label="Quick approvals and voice"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-5 h-5 rounded-full inline-flex items-center justify-center text-xs font-medium tabular-nums shrink-0"
            style={{ background: "#fbff00", color: "#1c1a1b" }}
          >
            {mine.length}
          </span>
          <span className="font-medium truncate">
            {top
              ? top.escalationPath.map((h) => h.name).join(" → ")
              : "Needs you · All caught up"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onToggleVoice("canvas")}
            className="px-2 py-1 rounded-(--b-radius-control) inline-flex items-center gap-1 transition"
            style={{
              background: listening ? "#fbff00" : "rgba(255,255,255,0.1)",
              color: listening ? "#1c1a1b" : "#f4f3f4",
            }}
            title="Toggle voice capture (⌘⇧Space)"
          >
            <FaIcon name="mic" className="w-3 h-3" />
            <span>{listening ? "Listening" : "Voice"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setNotchOpen(false);
              switchView("myday");
            }}
            className="px-2 py-1 rounded-(--b-radius-control) hover:bg-white/10"
            style={{ color: "#c3bec1" }}
          >
            Open My day
          </button>
          <button
            type="button"
            onClick={() => setNotchOpen(false)}
            className="p-1 rounded hover:bg-white/10"
            style={{ color: "#9e979b" }}
            aria-label="Close quick bar"
          >
            <FaIcon name="x" className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {top ? (
        <>
          <div
            className="rounded-(--b-radius) p-2.5 space-y-1"
            style={{ background: "#242123", border: "1px solid #363335" }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-white">{top.title}</span>
              <Badge tone={top.financial ? "danger" : "info"}>{top.kind}</Badge>
            </div>
            <div style={{ color: "#c3bec1" }}>{top.meta}</div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setNotchOpen(false)}
              className="px-2.5 py-1 rounded-(--b-radius-control) hover:bg-white/10"
              style={{ color: "#c3bec1" }}
            >
              Not now
            </button>
            <div className="flex items-center gap-1.5">
              {!top.financial && (
                <Btn
                  severity="secondary"
                  size="xs"
                  action={() => decideEscalation(top.id, "approve", true)}
                >
                  Yes, don&apos;t ask in {top.scope}
                </Btn>
              )}
              <Btn
                severity="bolster"
                size="xs"
                action={() => decideEscalation(top.id, "approve", false)}
              >
                Approve
              </Btn>
            </div>
          </div>
        </>
      ) : (
        <div className="py-1" style={{ color: "#c3bec1" }}>
          Everything bubbled up to you is handled. Press Voice or ⌘K to ask
          Bolton.
        </div>
      )}
    </div>
  );
}
