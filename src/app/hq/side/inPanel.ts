import { createContext, useContext } from "react";
import type { TabKey } from "./tabs";

/** What stands in a tab and can be marked up for the agent. */
export interface Markable {
  /** How the message names it. */
  of: string;
  takePicture: () => Promise<Blob>;
}

/** What every part of the panel needs to know. */
export interface InPanel {
  changeId: string;
  /** The tab in front, which the part stands in. */
  tab: TabKey;
  /** By its harness. */
  agent: string;
  /** The message box can be written in. Where it cannot, nothing offers to fill it. */
  takesWords: boolean;
  /** Told what "Mark up" takes a picture of, or null when there is nothing. */
  onMarkable: (markable: Markable | null) => void;
}

const Context = createContext<InPanel | null>(null);
export const InPanelProvider = Context.Provider;

export function useInPanel(): InPanel {
  const inPanel = useContext(Context);
  if (!inPanel) throw new Error("This only works in the panel of a change");
  return inPanel;
}
