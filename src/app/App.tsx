import { useEffect, useState, type ReactNode } from "react";

import { AppShell } from "@/app/AppShell";
import { TopBarActionsProvider } from "@/app/contexts/TopBarActionsContext";
import { usePreventFileNavigation } from "@/app/hooks/usePreventFileNavigation";
import { LazyCodingHost } from "@/app/hq/LazyCodingHost";
import { useSettingsRequestsOfChatWindows } from "@/app/lib/settingsInMainWindow";
import {
  readInitialShellMode,
  type ShellMode,
  storeShellMode,
} from "@/app/shellMode";
import { SelectedTextContextMenu } from "@/app/ui/SelectedTextContextMenu";
import { StartupLoadingView } from "@/app/ui/StartupLoadingView";
import { useAuthGate } from "@/features/auth/hooks/useAuthGate";
import { BolsterHqApp } from "@/features/bolster-hq/BolsterHqApp";
import { HqToaster } from "@/features/bolster-hq/components/HqToaster";
import { reportScreensCameUp } from "@/features/bolster-hq/updates/appRelease";
import { GlobalShortcutBridge } from "@/features/global-shortcut/GlobalShortcutBridge";
import { LoginView } from "@/features/auth/ui/LoginView";
import { getBuildFeatureState } from "@/shared/profile/buildProfile";
import { useZoom } from "@/shared/hooks/useZoom";
import { Toaster } from "@/shared/ui/sonner";
import { SecurityConfirmationFallback } from "@/features/security/ui/SecurityConfirmationPanel";

export function App() {
  useZoom();
  const [shellMode, setShellMode] = useState<ShellMode>(readInitialShellMode);
  const buildFeatures = getBuildFeatureState();
  const authGateEnabled = buildFeatures.authGate;
  const authGate = useAuthGate(authGateEnabled);

  const switchShellMode = (next: ShellMode) => {
    setShellMode(next);
    storeShellMode(next);
  };

  usePreventFileNavigation();
  useSettingsRequestsOfChatWindows();

  // HQ does this itself, once it is on screen. The app may also start with Berd's own screens.
  useEffect(() => {
    if (shellMode === "classic") reportScreensCameUp();
  }, [shellMode]);

  useEffect(() => {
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
  }, []);

  let content: ReactNode;
  if (authGate.status === "loading") {
    content = <StartupLoadingView />;
  } else if (authGate.status === "loggedIn") {
    content =
      shellMode === "bolster-hq" ? (
        <>
          <BolsterHqApp
            onSwitchToClassicBerd={() => switchShellMode("classic")}
          />
          <LazyCodingHost />
        </>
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
      {shellMode === "bolster-hq" ? <HqToaster /> : <Toaster />}
    </>
  );
}
