import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { diffRows, type DiffRow } from "@/features/chat/lib/fileDiff";
import { writeOutHidden } from "@/features/chat/lib/writeOutHidden";
import { cn } from "@/shared/lib/cn";
import type { FileDiff } from "@/shared/types/messages";
import { Button } from "@/shared/ui/button";
import { ToolDetailsViewport } from "@/shared/ui/ai-elements/tool";

/** Enough for nearly every change. More at once makes a long chat slow. */
const FIRST_ROWS = 400;

const ROW_MARKS = { same: " ", added: "+", removed: "-" } as const;

const ROW_CLASSES = {
  same: "text-muted-foreground",
  added: "bg-status-added/10 text-foreground",
  removed: "bg-status-deleted/10 text-foreground",
} as const;

function DiffLine({ row }: { row: DiffRow }) {
  const { t } = useTranslation("chat");
  if (row.kind === "gap") {
    return (
      <div className="bg-muted/50 px-3 py-0.5 text-muted-foreground">
        {t("fileDiff.unchanged", { count: row.count })}
      </div>
    );
  }
  return (
    <div
      data-diff-row={row.kind}
      className={cn("flex gap-2 px-3", ROW_CLASSES[row.kind])}
    >
      <div
        className={cn(
          "shrink-0 select-none whitespace-pre",
          row.kind === "added" && "text-status-added",
          row.kind === "removed" && "text-status-deleted",
        )}
      >
        {ROW_MARKS[row.kind]}
      </div>
      <div className="min-w-0 whitespace-pre-wrap break-words">
        {writeOutHidden(row.text)}
      </div>
    </div>
  );
}

/**
 * What changes in one file, line by line. The same in the card of a tool call,
 * where it has happened, and in a question, where a person decides about it.
 *
 * The whole path is written out, because "index.ts" alone does not tell
 * anybody which file it is. A very long change starts with its first part and
 * says how much more there is.
 *
 * Made of divs only: the card of a tool call paints every span and code in it
 * grey, and here the colors say what came and what went.
 */
export function FileDiffView({
  diff,
  className,
}: {
  diff: FileDiff;
  className?: string;
}) {
  const { t } = useTranslation("chat");
  const [showsAll, setShowsAll] = useState(false);
  const rows = useMemo(() => diffRows(diff), [diff]);
  const added = rows.filter((row) => row.kind === "added").length;
  const removed = rows.filter((row) => row.kind === "removed").length;
  const shownRows = showsAll ? rows : rows.slice(0, FIRST_ROWS);

  return (
    <div
      data-role="file-diff"
      className={cn(
        "min-w-0 overflow-hidden rounded-md border border-border bg-background text-xs",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 border-border border-b bg-muted/50 px-3 py-1.5">
        <div className="min-w-0 break-all font-mono text-foreground">
          {writeOutHidden(diff.path)}
        </div>
        <div className="flex shrink-0 gap-2 text-muted-foreground tabular-nums">
          {diff.oldText === null ? <div>{t("fileDiff.wholeFile")}</div> : null}
          <div role="img" aria-label={t("fileDiff.count", { added, removed })}>
            {/* i18n-check-ignore: signs and numbers, read out as words. */}
            {`+${added} -${removed}`}
          </div>
        </div>
      </div>
      <ToolDetailsViewport
        aria-label={t("fileDiff.changesIn", { path: diff.path })}
        className="max-h-80 overflow-auto rounded-none py-1 font-mono leading-5"
      >
        {shownRows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the rows of one diff never move.
          <DiffLine key={index} row={row} />
        ))}
        {shownRows.length < rows.length ? (
          <div className="px-3 py-1.5 font-sans">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setShowsAll(true)}
            >
              {t("fileDiff.showAll", { count: rows.length })}
            </Button>
          </div>
        ) : null}
      </ToolDetailsViewport>
    </div>
  );
}
