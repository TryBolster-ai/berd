import { useEffect, useState, type ReactNode } from "react";

import { AppShell } from "@/app/AppShell";
import { TopBarActionsProvider } from "@/app/contexts/TopBarActionsContext";
import { SelectedTextContextMenu } from "@/app/ui/SelectedTextContextMenu";
import { StartupLoadingView } from "@/app/ui/StartupLoadingView";
import { useAuthGate } from "@/features/auth/hooks/useAuthGate";
import { BolsterHqApp } from "@/features/bolster-hq/BolsterHqApp";
import { GlobalShortcutBridge } from "@/features/global-shortcut/GlobalShortcutBridge";
import { LoginView } from "@/features/auth/ui/LoginView";
import { getBuildFeatureState } from "@/shared/profile/buildProfile";
import { useZoom } from "@/shared/hooks/useZoom";
import { Toaster } from "@/shared/ui/sonner";
import { SecurityConfirmationFallback } from "@/features/security/ui/SecurityConfirmationPanel";

const SHELL_MODE_STORAGE_KEY = "bolster-hq:shell-mode";

type ShellMode = "bolster-hq" | "classic";

function readInitialShellMode(): ShellMode {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "classic") return "classic";
    if (params.get("mode") === "hq") return "bolster-hq";
    const stored = window.localStorage.getItem(SHELL_MODE_STORAGE_KEY);
    if (stored === "classic" || stored === "bolster-hq") return stored;
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return import.meta.env.MODE === "test" ? "classic" : "bolster-hq";
}

export function App() {
  useZoom();
  const [shellMode, setShellMode] = useState<ShellMode>(readInitialShellMode);
  const buildFeatures = getBuildFeatureState();
  const authGateEnabled = buildFeatures.authGate;
  const authGate = useAuthGate(authGateEnabled);

  const switchShellMode = (next: ShellMode) => {
    setShellMode(next);
    try {
      window.localStorage.setItem(SHELL_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors.
    }
  };

  useEffect(() => {
    const preventWindowFileNavigation = (event: DragEvent) => {
      event.preventDefault();
    };

    window.addEventListener("dragover", preventWindowFileNavigation);
    window.addEventListener("drop", preventWindowFileNavigation);

    // Dynamic import to avoid crash in non-Tauri environments (e.g., Playwright E2E)
    if (window.__TAURI_INTERNALS__) {
      void Promise.all([
        import("@tauri-apps/api/window"),
        import("@tauri-apps/plugin-deep-link"),
      ]).then(async ([{ getCurrentWindow }, { getCurrent }]) => {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const urls = await Promise.race([
          getCurrent().catch(() => null),
          new Promise<null>((resolve) => {
            timeout = setTimeout(() => resolve(null), 1000);
          }),
        ]);
        clearTimeout(timeout);
        const updateOnly =
          urls?.length &&
          urls.every(
            (url) =>
              url === "berd://update-check" || url === "berd://update-check/",
          );
        if (!updateOnly)
          await getCurrentWindow()
            .show()
            .catch(() => {});
      });
    }

    return () => {
      window.removeEventListener("dragover", preventWindowFileNavigation);
      window.removeEventListener("drop", preventWindowFileNavigation);
    };
  }, []);

  let content: ReactNode;
  if (authGate.status === "loading") {
    content = <StartupLoadingView />;
  } else if (authGate.status === "loggedIn") {
    content =
      shellMode === "bolster-hq" ? (
        <BolsterHqApp
          onSwitchToClassicBerd={() => switchShellMode("classic")}
        />
      ) : (
        <TopBarActionsProvider>
          <GlobalShortcutBridge />
          <AppShell
            authStatus={authGate.authStatus}
            onLoggedOut={authGate.completeLogin}
          />
          {import.meta.env.MODE !== "test" && (
            <button
              type="button"
              onClick={() => switchShellMode("bolster-hq")}
              className="fixed bottom-3 right-3 z-50 px-3 py-1.5 rounded text-xs font-medium shadow-md"
              style={{ background: "#fbff00", color: "#1c1a1b" }}
            >
              Return to Bolster HQ
            </button>
          )}
        </TopBarActionsProvider>
      );
  } else {
    content = (
      <LoginView
        authStatus={authGate.authStatus}
        statusError={authGate.error}
        onRetryStatus={authGate.retry}
        onAuthenticated={authGate.completeLogin}
      />
    );
  }

  return (
    <>
      {content}
      {authGate.status === "loggedIn" ? <SelectedTextContextMenu /> : null}
      <SecurityConfirmationFallback />
      <Toaster
        position={shellMode === "bolster-hq" ? "top-right" : undefined}
        offset={shellMode === "bolster-hq" ? { top: 56, right: 16 } : undefined}
      />
    </>
  );
}
