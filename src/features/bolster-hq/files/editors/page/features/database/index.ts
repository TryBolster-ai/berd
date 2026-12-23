import { ReactNodeViewRenderer } from "@tiptap/react";
import { VIEW_TYPES, type ViewType } from "../../../../database/model";
import { VIEWS } from "../../../../database/ui/icons";
import type { PageFeature, SlashItem } from "../types";
import { DatabaseBlock } from "./DatabaseBlock";
import { putDatabase, putDatabasePage, putLinked } from "./put";

const ALIASES: Record<ViewType, string[]> = {
  table: ["database", "inline", "rows", "airtable"],
  board: ["kanban", "cards", "status", "trello"],
  list: ["rows", "simple"],
  gallery: ["cards", "pictures", "covers"],
  calendar: ["month", "dates", "schedule", "week"],
  timeline: ["gantt", "roadmap", "plan", "dates"],
};
const LABELS: Partial<Record<ViewType, string>> = { table: "Database" };

const slash: SlashItem[] = [
  ...VIEW_TYPES.map(
    (type): SlashItem => ({
      key: `database:${type}`,
      label: LABELS[type] ?? VIEWS[type].name,
      detail: VIEWS[type].hint,
      icon: VIEWS[type].icon,
      group: "Database",
      // What people who come from Notion type.
      aliases: [`${type} view`, ...ALIASES[type]],
      run: (editor, page) => void putDatabase(editor, page, type),
    }),
  ),
  {
    key: "database:linked",
    label: "Linked database",
    detail: "Show one that is there, with views of its own",
    icon: "link",
    group: "Database",
    aliases: ["existing", "view of", "source"],
    run: putLinked,
  },
  {
    key: "database:page",
    label: "Database page",
    detail: "A new database that opens by itself",
    icon: "fileText",
    group: "Database",
    aliases: ["full page"],
    run: (editor, page) => void putDatabasePage(editor, page),
  },
];

/** Databases in the text of a page. What a database is and does is in files/database,
    and here is only how one gets into a page. */
export const database: PageFeature[] = [
  {
    extend: {
      database: (extension, page) =>
        extension.extend({
          addOptions: () => ({ page }),
          addNodeView: () =>
            ReactNodeViewRenderer(DatabaseBlock, {
              className: "b-db-block",
              // It is a small app of its own: its keys and clicks are not the page's.
              stopEvent: () => true,
              ignoreMutation: () => true,
            }),
        }),
    },
    slash,
  },
];
