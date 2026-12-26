import { useEffect, useRef, useState } from "react";
import {
  callHqServer,
  isTauriRuntime,
  openExternalUrl,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  ErrorText,
  errorMessage,
  INPUT_CLASS,
  Labelled,
} from "../workflows/fields";
import { refreshApps } from "./useApps";

const SUBSCRIPTION_META: Record<
  string,
  {
    buttonLabel: string;
    planLabel: string;
    fixedPort?: number;
    allowsDirectToken?: boolean;
    pasteLabel: string;
    pastePlaceholder: string;
  }
> = {
  anthropic: {
    buttonLabel: "Sign in with Claude subscription",
    planLabel: "Claude Pro, Max, or Team subscription",
    allowsDirectToken: true,
    pasteLabel: "Authorization code (or sk-ant-oat01-… setup token)",
    pastePlaceholder: "Paste the code from claude.ai (or sk-ant-oat01-…)",
  },
  openai: {
    buttonLabel: "Sign in with ChatGPT subscription",
    planLabel: "ChatGPT Plus, Pro, or Team subscription",
    fixedPort: 1455,
    pasteLabel: "Callback URL from browser",
    pastePlaceholder: "http://localhost:1455/auth/callback?code=…",
  },
  google: {
    buttonLabel: "Sign in with Google subscription",
    planLabel: "Google / Gemini subscription",
    pasteLabel: "Callback URL from browser",
    pastePlaceholder: "http://127.0.0.1:…/auth/callback?code=…",
  },
};

export function supportsSubscriptionConnect(appId: string): boolean {
  return Boolean(SUBSCRIPTION_META[appId]);
}

interface LoopbackHandle {
  listenerId: string;
  port: number;
}

async function invokeLoopback<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

/** Connects Anthropic, OpenAI, or Google Gemini using a personal/team subscription OAuth sign-in
    and stores the encrypted OAuth + refresh token in Bolster HQ's central Vault so every device
    and every AI agent shares it automatically. */
export function SubscriptionConnect({
  appId,
  onConnected,
}: {
  appId: string;
  onConnected: () => void;
}) {
  const meta = SUBSCRIPTION_META[appId];
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const [flowId, setFlowId] = useState("");
  const [waitingBrowser, setWaitingBrowser] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [manualInput, setManualInput] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(
    Boolean(meta?.allowsDirectToken),
  );
  const [error, setError] = useState("");
  const activeListenerRef = useRef<string>("");

  useEffect(() => {
    return () => {
      if (activeListenerRef.current && isTauriRuntime()) {
        void invokeLoopback("hq_cancel_oauth_loopback", {
          listenerId: activeListenerRef.current,
        }).catch(() => {});
      }
    };
  }, []);

  if (!meta) return null;

  const completeWith = async (payload: {
    flowId?: string;
    codeOrUrl?: string;
    directToken?: string;
  }) => {
    setSubmitting(true);
    setError("");
    try {
      await callHqServer(
        "POST",
        `/api/v1/ai/oauth/${encodeURIComponent(appId)}/complete`,
        payload,
        controlPlaneUrl,
      );
      await refreshApps();
      setWaitingBrowser(false);
      setFlowId("");
      setManualInput("");
      onConnected();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const startSignIn = async () => {
    setError("");
    setWaitingBrowser(true);
    let loopback: LoopbackHandle | null = null;

    try {
      const useDesktopLoopback = isTauriRuntime() && appId !== "anthropic";
      if (useDesktopLoopback) {
        try {
          loopback = await invokeLoopback<LoopbackHandle>(
            "hq_reserve_oauth_loopback",
            { port: meta.fixedPort ?? null },
          );
          activeListenerRef.current = loopback.listenerId;
        } catch {
          // Port busy or older desktop shell — fall back to manual callback paste.
          loopback = null;
        }
      }

      const started = await callHqServer<{
        flowId: string;
        authUrl: string;
        callbackMode: string;
      }>(
        "POST",
        `/api/v1/ai/oauth/${encodeURIComponent(appId)}/start`,
        { redirectPort: loopback?.port },
        controlPlaneUrl,
      );
      setFlowId(started.flowId);
      await openExternalUrl(started.authUrl);

      if (loopback) {
        const callbackUrl = await invokeLoopback<string>(
          "hq_wait_oauth_loopback",
          { listenerId: loopback.listenerId },
        );
        activeListenerRef.current = "";
        await completeWith({
          flowId: started.flowId,
          codeOrUrl: callbackUrl,
        });
      } else {
        setShowPasteBox(true);
      }
    } catch (err) {
      setError(errorMessage(err));
      setShowPasteBox(true);
      setWaitingBrowser(false);
    }
  };

  const submitManual = () => {
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    if (meta.allowsDirectToken && trimmed.startsWith("sk-ant-oat")) {
      void completeWith({ directToken: trimmed });
      return;
    }
    void completeWith({ flowId, codeOrUrl: trimmed });
  };

  return (
    <div
      className="p-3.5 rounded-(--b-radius) space-y-3"
      style={{
        background: "var(--b-page)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div className="space-y-1">
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          Connect with subscription
        </p>
        <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          Use your {meta.planLabel}. Stored encrypted in Bolster HQ's central
          Vault so it works company-wide across every device and AI agent.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void startSignIn()}
          className="b-btn b-btn-bolster"
        >
          {waitingBrowser && !showPasteBox
            ? "Waiting for browser sign-in…"
            : meta.buttonLabel}
        </button>
        {!showPasteBox && (
          <button
            type="button"
            onClick={() => setShowPasteBox(true)}
            className="b-btn b-btn-ghost text-xs"
          >
            Paste code / URL instead
          </button>
        )}
      </div>

      {showPasteBox && (
        <div className="space-y-2 pt-1">
          <Labelled
            label={meta.pasteLabel}
            help={
              appId === "anthropic"
                ? "Click Sign in above, approve in your browser, and paste the code shown — or paste a `claude setup-token` directly."
                : "Approve in your browser, then paste the redirected callback URL from the address bar."
            }
          >
            <input
              type="text"
              autoComplete="off"
              placeholder={meta.pastePlaceholder}
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              className={INPUT_CLASS}
            />
          </Labelled>
          <button
            type="button"
            disabled={
              submitting ||
              !manualInput.trim() ||
              (!flowId &&
                !(
                  meta.allowsDirectToken &&
                  manualInput.trim().startsWith("sk-ant-oat")
                ))
            }
            onClick={submitManual}
            className="b-btn b-btn-secondary"
          >
            {submitting ? "Saving to Vault…" : "Save subscription to Vault"}
          </button>
        </div>
      )}

      <ErrorText>{error}</ErrorText>
    </div>
  );
}
