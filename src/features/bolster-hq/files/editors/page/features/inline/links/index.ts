import { Extension } from "@tiptap/core";
import type { StarterKitOptions } from "@tiptap/starter-kit";
import type { PageFeature } from "../../types";
import { isAllowedAddress } from "./addresses";
import { LinkCard } from "./LinkCard";
import { LinkForm } from "./LinkForm";
import { linkEnds, linkMouse, linkPaste } from "./linkEvents";
import { editLink } from "./linkState";
import { PasteMenu } from "./PasteMenu";
import "./links.css";

/** Link behaviour comes from here. Only what a link is comes with the shared blocks. */
const LINK: Partial<StarterKitOptions> = {
  link: {
    openOnClick: false,
    linkOnPaste: false,
    markdownLinks: true,
    defaultProtocol: "https",
    isAllowedUri: isAllowedAddress,
    // "readme.md" and "Node.js" are addresses too, but nobody means them that way.
    shouldAutoLink: (url) => /^(https?:\/\/|www\.|mailto:)|@/i.test(url),
  },
};

const Links = Extension.create<{ readOnly: boolean }>({
  name: "pageLinks",
  // Before the other pasting, which would only see text.
  priority: 900,
  addOptions: () => ({ readOnly: false }),
  addKeyboardShortcuts() {
    // Without a selection it stays HQ's own search.
    const edit = () => !this.options.readOnly && editLink(this.editor);
    return { "Mod-k": edit };
  },
  addProseMirrorPlugins() {
    const mouse = linkMouse(this.editor);
    return this.options.readOnly
      ? [mouse]
      : [mouse, linkPaste(this.editor), linkEnds];
  },
});

export const links: PageFeature[] = [
  {
    extend: { starterKit: (extension) => extension.configure(LINK) },
    extensions: ({ readOnly }) => [Links.configure({ readOnly })],
    Overlay: LinkCard,
  },
  { Overlay: LinkForm },
  { Overlay: PasteMenu },
];
