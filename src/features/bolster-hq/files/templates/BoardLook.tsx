import type { Column } from "../database/model";
import { Pill } from "../database/ui/Pill";
import { PageLook } from "../previews/looks/PageLook";
import type { HqFile } from "../types";
import "../database/ui/values.css";

/** How many cards stand under each choice. They say nothing, so any number will do that
    looks like work going on. */
const CARDS = [3, 2, 1];

/** A database that has no rows to show yet, by the steps its rows go through. */
export function BoardLook({
  file,
  columns = [],
}: {
  file: Pick<HqFile, "cover" | "icon" | "title">;
  columns?: Column[];
}) {
  const steps =
    columns.find((c) => c.type === "status") ??
    columns.find((c) => c.type === "select");
  return (
    <PageLook file={file} lines={[]}>
      <div className="b-template-board">
        {steps?.options?.slice(0, CARDS.length).map((option, i) => (
          <div key={option.id}>
            <Pill option={option} />
            {Array.from({ length: CARDS[i] }, (_, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: they are all the same
              <span key={n} className="b-template-card-line" />
            ))}
          </div>
        ))}
      </div>
    </PageLook>
  );
}
