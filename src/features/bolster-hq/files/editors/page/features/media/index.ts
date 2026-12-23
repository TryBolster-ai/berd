import type { AnyExtension } from "@tiptap/core";
import type { NodeViewRenderer } from "@tiptap/core";
import type { OpenPage, PageFeature, SlashItem } from "../types";
import { AddPanel, openAdd } from "./actions/AddPanel";
import { AskForm } from "./actions/AskForm";
import { mediaEntries } from "./actions/entries";
import { Lightbox } from "./actions/Lightbox";
import { MediaBar } from "./actions/MediaBar";
import { FileDrops } from "./drop/FileDrops";
import { formulas } from "./formula";
import { Media } from "./Media";
import { putNewPage } from "./newPage";
import { outline } from "./outline";
import type { AddKind } from "./state";
import { bookmarkView } from "./views/bookmarkView";
import { embedView } from "./views/embedView";
import { fileView } from "./views/fileView";
import { pageLinkView } from "./views/pageLinkView";
import { pictureView } from "./views/pictureView";

const shownBy =
  (view: (page: OpenPage) => NodeViewRenderer) =>
  (extension: AnyExtension, page: OpenPage) =>
    extension.extend({ addNodeView: () => view(page) });

/** TipTap draws a page once before the views are there. A browser would then look for
    a picture at its address by itself, where a file of HQ cannot be found and a
    website would see who reads the page. */
const withoutAddress = (extension: AnyExtension) =>
  extension.extend({
    renderHTML: ({
      HTMLAttributes: { src: _, ...rest },
    }: {
      HTMLAttributes: Record<string, unknown>;
    }) => ["img", rest],
  });

const add = (
  key: AddKind,
  item: Omit<SlashItem, "key" | "run" | "group">,
): SlashItem => ({
  ...item,
  key,
  group: "Media",
  run: (editor) => openAdd(editor, key),
});

const slash: SlashItem[] = [
  {
    key: "page",
    label: "Page",
    detail: "A new page inside this one",
    icon: "fileText",
    group: "Basic",
    aliases: ["subpage", "new page", "child"],
    run: (editor, page) => void putNewPage(editor, page),
  },
  add("image", {
    label: "Image",
    detail: "From this computer or a link",
    icon: "image",
    aliases: ["picture", "photo", "img", "gif"],
  }),
  add("video", {
    label: "Video",
    detail: "A file, YouTube, Vimeo or Loom",
    icon: "video",
    aliases: ["movie", "youtube", "vimeo", "loom", "mp4"],
  }),
  add("audio", {
    label: "Audio",
    detail: "Sound with a player",
    icon: "music",
    aliases: ["sound", "mp3", "recording", "music"],
  }),
  add("file", {
    label: "File",
    detail: "From this computer or HQ",
    icon: "paperclip",
    aliases: ["upload", "attachment", "pdf", "document"],
  }),
  add("bookmark", {
    label: "Bookmark",
    detail: "A link with its title and picture",
    icon: "bookmark",
    aliases: ["link", "website", "url", "card"],
  }),
  add("embed", {
    label: "Embed",
    detail: "Figma, Google Maps, Docs and more",
    icon: "codeBlock",
    aliases: [
      "iframe",
      "figma",
      "maps",
      "google",
      "miro",
      "codepen",
      "gist",
      "spotify",
      "airtable",
      "typeform",
      "calendly",
    ],
  }),
];

export const media: PageFeature[] = [
  {
    extend: {
      image: (extension, page) =>
        withoutAddress(shownBy(pictureView)(extension, page)),
      fileBlock: shownBy(fileView),
      bookmark: shownBy(bookmarkView),
      embed: shownBy(embedView),
      pageLink: shownBy(pageLinkView),
    },
    extensions: (page) => [Media.configure({ page })],
    slash,
    blockMenu: ({ editor, page, node }) =>
      mediaEntries({ editor, page, node, id: node.attrs.blockId }),
    Overlay: MediaBar,
  },
  { Overlay: AddPanel },
  { Overlay: AskForm },
  { Overlay: Lightbox },
  { Overlay: FileDrops },
  formulas,
  outline,
];
