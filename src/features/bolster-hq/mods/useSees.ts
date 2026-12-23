import { useSyncExternalStore } from "react";
import { onDataChange } from "./runtime/sdk";

/** What a mod may see, asked again when the screen, a channel or a file changes. So a
    mod leaves a page as soon as someone makes that page private. */
export const useSees = <T extends string | boolean>(ask: () => T): T =>
  useSyncExternalStore(onDataChange, ask);
