import React from "react";
import ReactDOM from "react-dom/client";

import { usePreventFileNavigation } from "@/app/hooks/usePreventFileNavigation";
import { storeShellMode } from "@/app/shellMode";
import { BolsterHqApp } from "@/features/bolster-hq/BolsterHqApp";
import { HqToaster } from "@/features/bolster-hq/components/HqToaster";
import { ThemeProvider } from "@/shared/theme/ThemeProvider";
import "@/shared/styles/globals.css";

/* Bolster HQ in a browser, by itself (see entry.ts). Whatever is imported here is
   downloaded by everyone who opens HQ, so nothing of the Berd desktop app belongs here:
   HqWeb.test.ts checks that. */

/** Berd is not on this page, so it takes a new one. Without the query, which may say to
    open HQ. */
function switchToClassicBerd() {
  storeShellMode("classic");
  window.location.assign(window.location.pathname);
}

function HqWeb() {
  usePreventFileNavigation();
  return (
    <ThemeProvider>
      <BolsterHqApp onSwitchToClassicBerd={switchToClassicBerd} />
      <HqToaster />
    </ThemeProvider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found");
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <HqWeb />
  </React.StrictMode>,
);
