import { emitTo, listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import {
  OPEN_SETTINGS_EVENT,
  type OpenSettingsEventDetail,
  requestOpenSettings,
} from "@/features/settings/lib/settingsEvents";

const MAIN_WINDOW = "main";
const OPEN_IN_MAIN_WINDOW = "open-settings-in-main-window";

interface SettingsRequest {
  section?: string;
}

async function openInMainWindow(section?: string): Promise<void> {
  const { Window } = await import("@tauri-apps/api/window");
  const request: SettingsRequest = { section };
  await emitTo(MAIN_WINDOW, OPEN_IN_MAIN_WINDOW, request);
  const main = await Window.getByLabel(MAIN_WINDOW);
  // It can be hidden: closing it while chats have windows of their own only
  // puts it away.
  await main?.show();
  await main?.setFocus();
}

/**
 * For a window that shows one chat. Settings are only in the main window, so
 * every link to them in the chat opens them there and brings that window to the
 * front. Before, such a link did nothing here.
 *
 * Only the section goes along. Where to go back to afterwards does not: the
 * chat stays open in its own window.
 */
export function useSettingsInMainWindow(): void {
  useEffect(() => {
    const onRequest = (event: Event) => {
      const { detail } = event as CustomEvent<
        OpenSettingsEventDetail | undefined
      >;
      void openInMainWindow(detail?.section).catch((error) => {
        console.error("Failed to open settings in the main window:", error);
      });
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onRequest);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onRequest);
  }, []);
}

/**
 * For the main window: opens what such a chat asks for, in the way its shell
 * opens settings for its own chats.
 */
export function useSettingsRequestsOfChatWindows(): void {
  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    let isOver = false;
    let unlisten: (() => void) | undefined;
    void listen<SettingsRequest>(OPEN_IN_MAIN_WINDOW, ({ payload }) =>
      requestOpenSettings(payload.section),
    )
      .then((stop) => {
        if (isOver) stop();
        else unlisten = stop;
      })
      .catch((error) => {
        console.error("Failed to listen for settings requests:", error);
      });
    return () => {
      isOver = true;
      unlisten?.();
    };
  }, []);
}
