import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../../../components/FaIcon";
import { DropMenu } from "../../../ui/Menu";
import { useViewHere } from "../../ViewContext";
import { GroupName, groupWords } from "../GroupName";
import { groupEntries } from "../HiddenGroups";
import "./lines.css";

/** The name of a group above its rows, which opens and closes it. */
export function GroupLine({
  name,
  count,
  isClosed,
  onToggle,
  onAdd,
}: {
  name: string;
  count: number;
  isClosed: boolean;
  onToggle: () => void;
  onAdd: () => void;
}) {
  const here = useViewHere();
  const words = groupWords(here, name);
  return (
    <div data-group={name} className="b-db-group">
      <button
        type="button"
        aria-expanded={!isClosed}
        aria-label={words}
        className="b-tool"
        onClick={onToggle}
      >
        <FaIcon
          name="caretRight"
          className={cn(
            "h-3 w-3 transition-transform",
            !isClosed && "rotate-90",
          )}
        />
      </button>
      <GroupName here={here} name={name} />
      <span className="b-db-quiet text-xs">{count}</span>
      {!here.readOnly && (
        <span className="b-db-group-tools">
          <DropMenu align="start" entries={groupEntries(here, name)}>
            <button
              type="button"
              className="b-tool"
              aria-label={`More for ${words}`}
            >
              <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
            </button>
          </DropMenu>
          <button
            type="button"
            className="b-tool"
            aria-label={`Add a row to ${words}`}
            onClick={onAdd}
          >
            <FaIcon name="plus" className="h-3.5 w-3.5" />
          </button>
        </span>
      )}
    </div>
  );
}
