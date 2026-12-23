import {
  type ComponentType,
  type ReactNode,
  useDeferredValue,
  useId,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";
import { ImportDialog } from "../io/ImportDialog";
import type { View, ViewType, World } from "../model";
import type { Database } from "../store/snapshot";
import { useDatabase, useWorld } from "../store/useDatabase";
import { Peek } from "../peek/Peek";
import { Toolbar } from "../toolbar/Toolbar";
import { ViewContext } from "../ViewContext";
import { canDo, type HqFile } from "../../types";
import { BoardView } from "../views/board/BoardView";
import { CalendarView } from "../views/calendar/CalendarView";
import { GalleryView } from "../views/gallery/GalleryView";
import { ListView } from "../views/list/ListView";
import { TableView } from "../views/table/TableView";
import { TimelineView } from "../views/timeline/TimelineView";
import { NotSaved } from "./NotSaved";
import { useHere } from "./useHere";
import { useUndoKeys } from "./useUndoKeys";
import { useViews } from "./useViews";
import "../ui/parts.css";
import "../ui/values.css";
import "./frame.css";

const VIEWS: Record<ViewType, ComponentType> = {
  table: TableView,
  board: BoardView,
  list: ListView,
  gallery: GalleryView,
  calendar: CalendarView,
  timeline: TimelineView,
};

interface Props {
  databaseId: string;
  readOnly: boolean;
  /** The block it is shown in. Null when it is open by itself. */
  place?: string | null;
  inPage?: boolean;
  /** What stands above the views, such as the name. */
  top?: ReactNode;
  /** When it is gone, or not theirs to see. */
  missing?: ReactNode;
}

/** A database with its views, the same as a full page and in a page. */
export function DatabaseFrame({ databaseId, missing = null, ...props }: Props) {
  const database = useDatabase(databaseId);
  const world = useWorld(databaseId);
  if (!database || !world) return missing;
  // Someone may write in a page and only look at a database from elsewhere that is
  // shown in it.
  const readOnly = props.readOnly || !canDo(database.file, "editor");
  return (
    <Views {...props} readOnly={readOnly} database={database} world={world} />
  );
}

function Views({
  database,
  world,
  readOnly,
  place = null,
  inPage = false,
  top,
}: Omit<Props, "databaseId" | "missing"> & {
  database: Database;
  world: World<HqFile>;
}) {
  const frameId = useId();
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [search, setSearch] = useState("");
  // The rows follow when there is time, so that typing never waits for a long table.
  const soughtFor = useDeferredValue(search);
  const [isImporting, setImporting] = useState(false);
  const views = useViews(database, place);
  const here = useHere({
    database,
    world,
    view: views.view,
    readOnly,
    inPage,
    scroller,
    search: soughtFor,
    frameId,
  });
  useUndoKeys(database.file.id, scroller, !inPage);
  const Shown = VIEWS[here.view.type];
  const head = (
    <div className="b-db-top">
      {top}
      <Toolbar
        views={views.views}
        place={views.place}
        differs={views.differs}
        search={search}
        onOpen={(id: View["id"]) => {
          setSearch("");
          views.open(id);
        }}
        onSearch={setSearch}
        onImport={() => setImporting(true)}
      />
      <NotSaved isPending={database.pending} />
    </div>
  );
  return (
    <ViewContext.Provider value={here}>
      <div className={cn("b-db", inPage ? "is-in-page" : "is-page")}>
        <div ref={setScroller} className="b-db-scroll b-scroll">
          {head}
          {/* A view keeps nothing when another one opens. */}
          <Shown key={here.view.id} />
        </div>
        <Peek frameId={frameId} />
      </div>
      {isImporting && <ImportDialog onClose={() => setImporting(false)} />}
    </ViewContext.Provider>
  );
}
