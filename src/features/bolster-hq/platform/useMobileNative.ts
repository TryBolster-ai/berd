import { useEffect } from "react";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { isMobilePlatform } from "./bridge";

/**
 * Wires native iOS & Android Capacitor integrations when running inside the mobile app:
 * - Keeps the native status bar icons & background matched to HQ's dark/light theme.
 * - Routes Android's hardware Back button through HQ's drawer/views instead of exiting.
 */
export function useMobileNative(darkMode: boolean) {
  useEffect(() => {
    if (!isMobilePlatform()) return;
    let active = true;
    void (async () => {
      try {
        const { StatusBar, Style } = await import("@capacitor/status-bar");
        if (!active) return;
        await StatusBar.setStyle({
          style: darkMode ? Style.Dark : Style.Light,
        });
        await StatusBar.setBackgroundColor({
          color: darkMode ? "#131213" : "#ffffff",
        });
      } catch {
        // Ignore on platforms where status bar color isn't supported.
      }
    })();
    return () => {
      active = false;
    };
  }, [darkMode]);

  useEffect(() => {
    if (!isMobilePlatform()) return;
    let remove: (() => void) | undefined;
    void (async () => {
      try {
        const { App } = await import("@capacitor/app");
        const handle = await App.addListener("backButton", ({ canGoBack }) => {
          const state = useBolsterHqStore.getState();
          if (state.mobileSidebarOpen) {
            state.setMobileSidebarOpen(false);
            return;
          }
          if (state.commandPaletteOpen) {
            state.setCommandPaletteOpen(false);
            return;
          }
          if (state.view !== "canvas") {
            state.switchView("canvas");
            return;
          }
          if (canGoBack) {
            window.history.back();
          } else {
            void App.exitApp();
          }
        });
        remove = () => void handle.remove();
      } catch {
        // Non-native fallback.
      }
    })();
    return () => {
      remove?.();
    };
  }, []);
}
