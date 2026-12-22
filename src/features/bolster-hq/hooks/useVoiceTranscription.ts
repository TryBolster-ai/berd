import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isTauriRuntime } from "../platform/bridge";

export type VoiceTarget = "canvas" | "chat" | "thread";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/** The text that speech is added to. */
export interface VoiceDraft {
  read: () => string;
  write: (text: string) => void;
}

export function useVoiceTranscription(
  openDraft: (target: VoiceTarget) => VoiceDraft,
) {
  const [activeTarget, setActiveTarget] = useState<VoiceTarget | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const activeTargetRef = useRef<VoiceTarget | null>(null);

  const stop = useCallback((silent = false) => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      // A late result would put a sent message back in the box.
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if already ended.
      }
    }
    const wasActive = activeTargetRef.current !== null;
    activeTargetRef.current = null;
    setActiveTarget(null);
    if (wasActive && !silent) {
      toast.message("Voice transcription stopped");
    }
  }, []);

  useEffect(() => {
    return () => {
      stop(true);
    };
  }, [stop]);

  const toggle = useCallback(
    async (target: VoiceTarget) => {
      if (activeTargetRef.current === target) {
        stop(false);
        return;
      }
      stop(true);

      if (isTauriRuntime()) {
        try {
          const { getMicrophonePermissionStatus } = await import(
            "@/features/voice-conversation/api/microphonePermission"
          );
          const status = await getMicrophonePermissionStatus();
          if (status === "denied") {
            toast.error(
              "Microphone permission denied. Enable microphone access in System Settings.",
            );
            return;
          }
        } catch {
          // Proceed to Web Speech recognition if native helper unavailable.
        }
      }

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        toast.error(
          "Speech recognition is not supported in this browser runtime.",
        );
        return;
      }

      const draft = openDraft(target);
      const basePrefix = draft.read().trim();
      let finalTranscript = "";

      try {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language || "en-US";

        rec.onresult = (event) => {
          let interim = "";
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            const piece = result[0]?.transcript ?? "";
            if (result.isFinal) {
              finalTranscript = [finalTranscript, piece.trim()]
                .filter(Boolean)
                .join(" ");
            } else {
              interim += piece;
            }
          }
          const spoken = [finalTranscript, interim.trim()]
            .filter(Boolean)
            .join(" ");
          const combined = basePrefix ? `${basePrefix} ${spoken}` : spoken;
          draft.write(combined);
        };

        rec.onerror = (event) => {
          const code = event?.error;
          if (code === "not-allowed" || code === "service-not-allowed") {
            toast.error(
              "Microphone access was blocked. Allow microphone permission to dictate.",
            );
          } else if (code === "network") {
            toast.error(
              "Speech service needs connectivity right now. You can still type and queue offline.",
            );
          } else if (code && code !== "aborted" && code !== "no-speech") {
            toast.error(`Voice transcription error: ${code}`);
          }
          stop(true);
        };

        rec.onend = () => {
          if (recognitionRef.current === rec) {
            recognitionRef.current = null;
            activeTargetRef.current = null;
            setActiveTarget(null);
          }
        };

        recognitionRef.current = rec;
        activeTargetRef.current = target;
        setActiveTarget(target);
        rec.start();
      } catch {
        stop(true);
        toast.error("Could not start microphone transcription.");
      }
    },
    [openDraft, stop],
  );

  return {
    activeTarget,
    toggle,
    stop,
  };
}
