import type { VoiceTarget } from "../hooks/useVoiceTranscription";
import { FaIcon } from "./FaIcon";

interface VoiceMicButtonProps {
  target: VoiceTarget;
  activeTarget: VoiceTarget | null;
  onToggle: (target: VoiceTarget) => void;
  compact?: boolean;
}

export function VoiceMicButton({
  target,
  activeTarget,
  onToggle,
  compact = false,
}: VoiceMicButtonProps) {
  const active = activeTarget === target;
  if (active) {
    return (
      <button
        type="button"
        onClick={() => onToggle(target)}
        className={`inline-flex items-center gap-1.5 rounded-(--b-radius) text-xs font-medium transition shrink-0 ${compact ? "px-2 py-2" : "px-2.5 py-1.5"}`}
        style={{ background: "var(--b-red)", color: "#ffffff" }}
        title="Stop voice transcription"
        aria-label="Stop voice transcription"
      >
        <span
          className="inline-flex items-center gap-[2px] h-3"
          aria-hidden="true"
        >
          <span className="hq-voice-bar" />
          <span className="hq-voice-bar" />
          <span className="hq-voice-bar" />
        </span>
        {!compact && <span>Listening</span>}
        <FaIcon name="stop" className="w-2.5 h-2.5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onToggle(target)}
      className={`inline-flex items-center justify-center rounded-(--b-radius) b-hover-btn transition shrink-0 ${compact ? "p-2" : "p-1.5"}`}
      style={{ color: "var(--b-pitch-600)" }}
      title="Voice transcription"
      aria-label="Start voice transcription"
    >
      <FaIcon name="mic" className="w-3.5 h-3.5" />
    </button>
  );
}
