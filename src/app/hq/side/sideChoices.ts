import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SideChoices {
  /** Of the panel, as the person dragged it. null is half of the room. */
  width: number | null;
  /** The products whose app starts by itself when a change of theirs is opened, because
      somebody pressed "Show it" once. By their id. */
  previewOn: Record<string, true>;
  /** Links in the conversation open in the panel. Otherwise in the person's own browser. */
  linksHere: boolean;
  /** Whether the one-line reload hint for servers without live reload was dismissed. */
  reloadHintDismissed?: boolean;
}

/** What is kept of the panel on this computer, over a restart. Nothing else of it is: the
    addresses that are open can hold sign-ins. */
export const useSideChoices = create<SideChoices>()(
  persist(
    (): SideChoices => ({ width: null, previewOn: {}, linksHere: true }),
    { name: "bolster-hq:code-panel:v1" },
  ),
);

export const keepWidth = (width: number | null) =>
  useSideChoices.setState({ width });

export const openLinksHere = (linksHere: boolean) =>
  useSideChoices.setState({ linksHere });

export const dismissReloadHint = () =>
  useSideChoices.setState({ reloadHintDismissed: true });

/** Whether the app of a product starts by itself from now on, on this computer. */
export const turnPreview = (productId: string, isOn: boolean) =>
  useSideChoices.setState(({ previewOn: { [productId]: _, ...others } }) => ({
    previewOn: isOn ? { ...others, [productId]: true } : others,
  }));
