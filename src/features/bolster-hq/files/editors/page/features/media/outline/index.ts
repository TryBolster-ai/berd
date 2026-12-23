import { putBlock } from "../../inline/common/blocks";
import type { PageFeature } from "../../types";
import { contentsView } from "./contentsView";
import { MarginOutline } from "./MarginOutline";
import "./outline.css";

export const outline: PageFeature = {
  extend: {
    contents: (extension, page) =>
      extension.extend({ addNodeView: () => contentsView(page) }),
  },
  Overlay: MarginOutline,
  slash: [
    {
      key: "contents",
      label: "Contents",
      detail: "The headings of this page",
      icon: "listBullet",
      group: "Advanced",
      aliases: ["toc", "table of contents", "outline", "headings"],
      run: (editor) => void putBlock(editor, { type: "contents" }),
    },
  ],
};
