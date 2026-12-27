import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import { ErrorText } from "../../workflows/fields";
import {
  day,
  Empty,
  Muted,
  Pill,
  Section,
  Tabs,
  type Tone,
  useAction,
} from "../parts";
import type { Change, ProductDetail } from "../types";
import { productApi } from "../useProducts";
import { Cell, ColumnNames } from "./ColumnList";
import {
  type HistoryFilter,
  type HistoryLine,
  historyOf,
  openChange,
} from "./changes";

const COLUMNS_WITH_WHY =
  "@4xl:grid-cols-[4.5rem_minmax(0,1.6fr)_6.5rem_minmax(0,1.4fr)_minmax(0,1fr)_3.75rem]";
const COLUMNS_COMPACT =
  "@4xl:grid-cols-[4.5rem_minmax(0,2.6fr)_6.5rem_minmax(0,1fr)_3.75rem]";

const TONES: Record<HistoryLine["happened"], Tone> = {
  Changed: "info",
  Fixed: "plain",
  Undone: "warn",
  Counting: "info",
  Released: "plain",
  Dropped: "plain",
};

/** How many show at first. Years of changes would push the lessons out of reach. */
const FIRST = 20;

/** Every past change with why it was made and whether it helped, so that the same idea
    is not tried twice without knowing. */
export function History({ detail }: { detail: ProductDetail }) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const [undoing, setUndoing] = useState<Change | null>(null);

  const lines = historyOf(detail);
  const words = search.trim().toLowerCase();
  const found = lines.filter(
    (line) =>
      (filter === "all" || line.filter === filter) &&
      line.words.toLowerCase().includes(words),
  );
  const shown = all ? found : found.slice(0, FIRST);
  const hasWhy = shown.some((line) => Boolean(line.why?.trim()));
  const columns = hasWhy ? COLUMNS_WITH_WHY : COLUMNS_COMPACT;

  return (
    <Section
      title="History"
      help={`What was finished, released or dropped for ${detail.product.name}`}
      end={
        lines.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              label="Which changes to show"
              value={filter}
              onChange={setFilter}
              tabs={[
                { id: "all", name: "Everything" },
                { id: "live", name: "With customers" },
                { id: "dropped", name: "Dropped" },
              ]}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search the history"
              placeholder="Search"
              className="b-input w-36 px-2.5 py-1 text-xs"
            />
          </div>
        )
      }
    >
      {!lines.length ? (
        <Empty>
          Nothing yet. A change shows here once it is merged or dropped.
        </Empty>
      ) : !found.length ? (
        <Empty>Nothing in the history matches that.</Empty>
      ) : (
        <div className="@container">
          <ColumnNames
            className={columns}
            names={
              hasWhy
                ? ["Date", "Change", "What happened", "Why", "Did it work?"]
                : ["Date", "Change", "What happened", "Did it work?"]
            }
          />
          <ul>
            {shown.map((line) => (
              <Line
                key={line.id}
                line={line}
                hasWhy={hasWhy}
                columns={columns}
                onUndo={detail.product.mayDecide ? setUndoing : undefined}
                undoing={detail.changes.some(
                  (c) =>
                    line.change &&
                    c.undoes === line.change.id &&
                    c.status !== "dropped",
                )}
              />
            ))}
          </ul>
        </div>
      )}
      {found.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="b-btn b-btn-ghost"
        >
          Show all {found.length}
        </button>
      )}
      {undoing && (
        <UndoDialog change={undoing} onClose={() => setUndoing(null)} />
      )}
    </Section>
  );
}

function Line({
  line,
  hasWhy,
  columns,
  undoing,
  onUndo,
}: {
  line: HistoryLine;
  hasWhy: boolean;
  columns: string;
  /** Another change is taking this one out, or has. */
  undoing: boolean;
  /** Missing for people the server would refuse. */
  onUndo?: (change: Change) => void;
}) {
  const { change } = line;
  // The first count and an undo are not undone from here: the first would leave the
  // product with no numbers, and the second is asked for as a new change.
  const mayUndo =
    change &&
    !undoing &&
    (change.kind === "change" || change.kind === "fix") &&
    (change.status === "merged" || change.status === "live");
  return (
    <li
      className={`grid gap-x-4 gap-y-1.5 items-center py-3 @4xl:py-2.5 border-t border-(--b-line-card) ${columns}`}
    >
      <Muted>{day(line.at)}</Muted>
      <div className="min-w-0 text-sm font-medium break-words">
        {change ? (
          <button
            type="button"
            onClick={() => openChange(change)}
            className="text-left font-medium hover:underline"
          >
            {line.title}
          </button>
        ) : (
          line.title
        )}
      </div>
      <Cell name="What happened">
        <Pill tone={TONES[line.happened]}>{line.happened}</Pill>
      </Cell>
      {hasWhy && (
        <Cell name="Why" className="text-xs">
          {line.why}
        </Cell>
      )}
      <Cell name="Did it work?">
        {line.worked && <Muted>{line.worked}</Muted>}
      </Cell>
      {mayUndo && onUndo && (
        <button
          type="button"
          onClick={() => onUndo(change)}
          aria-label={`Undo ${line.title}`}
          className="b-btn b-btn-secondary justify-self-start @4xl:justify-self-end"
        >
          Undo
        </button>
      )}
    </li>
  );
}

function UndoDialog({
  change,
  onClose,
}: {
  change: Change;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <HqDialog
      title="Undo this change?"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Keep it
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await run(() => productApi.undo(change))) onClose();
            }}
            className="b-btn b-btn-bolster"
          >
            <FaIcon name="undo" className="w-3 h-3" />
            Undo it
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          HQ takes “{change.title}” out again and opens a new pull request for
          that. Customers see no difference until a person has merged it and it
          is released.
        </p>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
