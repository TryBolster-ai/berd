import type { AnyExtension, Editor, Extensions } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { ComponentType } from "react";
import type { FaIconName } from "../../../../components/FaIcon";
import type { HqFile } from "../../../types";
import type { MenuEntry } from "../../../ui/Menu";

/** The page a feature works in. The same object as long as the page is open. */
export interface OpenPage {
  id: string;
  /** The file as it is now, such as its name and what this person may do. */
  file: () => HqFile;
  /** They may look but not change. A page that is only read has no menus. */
  readOnly: boolean;
}

/** One line of the menu that opens with "/". */
export interface SlashItem {
  key: string;
  label: string;
  /** What it is, in a few words. */
  detail?: string;
  icon: FaIconName;
  group: "Basic" | "Media" | "Database" | "Advanced" | "In the text" | "Agent";
  /** Other words people type for it, such as "ul" for a bulleted list. */
  aliases: string[];
  /** What can be typed at the start of a line instead, such as "-". */
  typed?: string;
  /** The "/" and what was typed after it are gone already. */
  run: (editor: Editor, page: OpenPage) => void;
}

/** A whole block, as its handle or a right click chose it. */
export interface BlockAt {
  editor: Editor;
  page: OpenPage;
  node: ProseMirrorNode;
  pos: number;
}

/**
 * One thing the page editor can do, in a folder of its own. The editor knows nothing
 * of what a feature does, and features know nothing of each other: when one has to
 * start another, it calls an editor command.
 *
 * What a page can hold is not decided here but in server/shared/page, because the
 * server has to know it too.
 */
export interface PageFeature {
  /** Gives blocks and marks of the shared list their looks and behaviour, by name. */
  extend?: Record<
    string,
    (extension: AnyExtension, page: OpenPage) => AnyExtension
  >;
  /** Keys, rules and plugins that are not part of a block. */
  extensions?: (page: OpenPage) => Extensions;
  slash?: SlashItem[];
  /** More lines in the menu of a block's handle. */
  blockMenu?: (at: BlockAt) => MenuEntry[];
  /** Buttons in the toolbar that shows above selected text. */
  Tools?: ComponentType<{ editor: Editor; page: OpenPage }>;
  /** Menus, toolbars and handles. Rendered beside the text, in a box that is as wide
      as the page and moves with it, so it can be placed with `position: absolute`. */
  Overlay?: ComponentType<{ editor: Editor; page: OpenPage }>;
}
