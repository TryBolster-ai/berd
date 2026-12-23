import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { tellDone } from "@/features/bolster-hq/files/drive/tell";
import { fileLink } from "@/features/bolster-hq/files/links";
import { fileOf } from "@/features/bolster-hq/files/useFiles";
import type { MenuEntry } from "@/features/bolster-hq/files/ui/Menu";
import { copyToClipboard } from "@/features/bolster-hq/platform/bridge";
import type { OpenPage } from "../../types";
import { blockById, blockEl, changeBlock } from "../../inline/common/blocks";
import { embedFor } from "../../inline/common/embeds";
import { openHqFile } from "../../inline/common/files";
import { openAddress } from "../../inline/links/addresses";
import { mediaState, openPicture } from "../state";
import { hasPreview } from "../views/fileView";
import { writeCaption } from "../views/pictureView";
import { downloadBlock, fileIdOf, replaceFile } from "./files";

/* What can be done with a picture, a file or a card of a website. One list for the
   small bar on the block and for the menu of its handle. */

interface At {
  editor: Editor;
  page: OpenPage;
  id: string;
  node: ProseMirrorNode;
}

export const ALIGNS = [
  { align: "left", label: "Left", icon: "alignLeft" },
  { align: "center", label: "Center", icon: "alignCenter" },
  { align: "right", label: "Right", icon: "alignRight" },
] as const;

const SIZES = [
  ["Small", 0.33],
  ["Medium", 0.66],
  ["Full width", 1],
  ["Its own size", null],
] as const;

export const setAlign = ({ editor, id }: At, align: string) =>
  changeBlock(editor, id, { align: align === "center" ? null : align });

export const caption = ({ editor, id }: At) =>
  writeCaption(blockEl(editor, id));

const copyLink = (url: string) =>
  void copyToClipboard(url).then((ok) => ok && tellDone("Link copied"));

const ask = ({ editor, id }: At, what: "alt" | "link") =>
  mediaState.set(editor, { asking: { id, what } });

function pictureEntries(at: At): MenuEntry[] {
  const { editor, page, node, id } = at;
  const width = node.attrs.width === null ? null : Number(node.attrs.width);
  return [
    {
      label: "Full screen",
      icon: "expand",
      onSelect: () => openPicture(editor, id),
    },
    {
      label: "Download",
      icon: "download",
      onSelect: () => void downloadBlock(node),
    },
    ...(!editor.isEditable
      ? []
      : ([
          "line",
          { label: "Caption", icon: "message", onSelect: () => caption(at) },
          { label: "Alt text", icon: "eye", onSelect: () => ask(at, "alt") },
          {
            label: "Align",
            icon: "alignLeft",
            items: ALIGNS.map(({ align, label, icon }) => ({
              label,
              icon,
              checked: (node.attrs.align ?? "center") === align,
              onSelect: () => setAlign(at, align),
            })),
          },
          {
            label: "Size",
            icon: "image",
            items: SIZES.map(([label, size]) => ({
              label,
              checked: width === size,
              onSelect: () => changeBlock(editor, id, { width: size }),
            })),
          },
          {
            label: "Replace",
            icon: "upload",
            onSelect: () => void replaceFile(editor, page, id, true),
          },
        ] satisfies MenuEntry[])),
  ];
}

function fileEntries(at: At): MenuEntry[] {
  const { editor, page, node, id } = at;
  const fileId = fileIdOf(node);
  const file = fileId ? fileOf(fileId) : undefined;
  if (!file) return [];
  const isOpen = node.attrs.view === "preview";
  return [
    { label: "Open", icon: "external", onSelect: () => openHqFile(file.id) },
    {
      label: "Download",
      icon: "download",
      onSelect: () => void downloadBlock(node),
    },
    {
      label: "Copy link",
      icon: "link",
      onSelect: () => copyLink(fileLink(file.id)),
    },
    ...(!editor.isEditable
      ? []
      : ([
          "line",
          ...(hasPreview(file)
            ? [
                {
                  label: isOpen ? "Show as a line" : "Show what is in it",
                  icon: isOpen ? ("file" as const) : ("eye" as const),
                  onSelect: () =>
                    changeBlock(editor, id, {
                      view: isOpen ? "card" : "preview",
                    }),
                },
              ]
            : []),
          {
            label: "Replace",
            icon: "upload",
            onSelect: () => void replaceFile(editor, page, id, false),
          },
        ] satisfies MenuEntry[])),
  ];
}

/** Turns a card into a frame, a frame into a card, or either into a plain link. */
function become(at: At, type: "bookmark" | "embed" | "link") {
  const { editor, id } = at;
  const url = String(at.node.attrs.url);
  const now = blockById(editor.state.doc, id);
  if (!now) return;
  const { schema, tr } = editor.state;
  const range = { from: now.pos, to: now.pos + now.node.nodeSize };
  if (type === "link") {
    const link = schema.marks.link.create({ href: url });
    const text = schema.text(String(now.node.attrs.title || url), [link]);
    const line = schema.nodes.paragraph.create({ blockId: id }, text);
    editor.view.dispatch(tr.replaceWith(range.from, range.to, line));
  } else if (type === "bookmark") editor.commands.putBookmark(url, range);
  else editor.commands.putEmbed(url, range);
}

function webEntries(at: At): MenuEntry[] {
  const { editor, node } = at;
  const url = String(node.attrs.url ?? "");
  const isEmbed = node.type.name === "embed";
  return [
    { label: "Open", icon: "external", onSelect: () => openAddress(url) },
    { label: "Copy link", icon: "link", onSelect: () => copyLink(url) },
    ...(!editor.isEditable
      ? []
      : ([
          "line",
          {
            label: "Edit link",
            icon: "pencil",
            onSelect: () => ask(at, "link"),
          },
          ...(isEmbed || embedFor(url)
            ? [
                {
                  label: isEmbed ? "Show as a bookmark" : "Show in the page",
                  icon: isEmbed
                    ? ("bookmark" as const)
                    : ("codeBlock" as const),
                  onSelect: () => become(at, isEmbed ? "bookmark" : "embed"),
                },
              ]
            : []),
          {
            label: "Show as a link",
            icon: "textFormat",
            onSelect: () => become(at, "link"),
          },
        ] satisfies MenuEntry[])),
  ];
}

export const MEDIA = ["image", "fileBlock", "bookmark", "embed"];

export function mediaEntries(at: At): MenuEntry[] {
  switch (at.node.type.name) {
    case "image":
      return pictureEntries(at);
    case "fileBlock":
      return fileEntries(at);
    case "bookmark":
    case "embed":
      return webEntries(at);
    default:
      return [];
  }
}
