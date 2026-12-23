import { tellProblem } from "../../drive/tell";
import { fileActions } from "../../useFiles";
import type { Moment, NewRow, RowEdit } from "../api";
import type { Change, NewColumn } from "../model";
import { cellsStep } from "./cellsStep";
import type { HowToAdd } from "./drafts";
import { momentStep } from "./momentStep";
import { propsWith } from "./pending";
import { databaseNow } from "./snapshot";
import { copyStep, rowsStep, settingsStep, together, trashStep } from "./steps";
import { typeStep } from "./typeStep";
import { perform, type Step, takeBack } from "./undo";

/* What people do with a database. Everything shows at once. */

export const databaseActions = {
  /**
   * Changes columns, views and cells and makes rows, as one thing that can be taken
   * back.
   *
   * @param changes come first, such as a new option that a cell then has
   * @param made new rows
   * @returns the ids the new rows have until the server gives them others, see ids.ts.
   *   They are on screen before this returns
   */
  save(
    databaseId: string,
    {
      changes = [],
      edits = [],
      made = [],
      how = {},
    }: {
      changes?: Change[];
      edits?: RowEdit[];
      made?: NewRow[];
      how?: HowToAdd;
    },
  ): { ids: string[]; saved: Promise<boolean> } {
    const now = databaseNow(databaseId);
    const steps: Step[] = [];
    let ids: string[] = [];
    if (now && changes.length) steps.push(settingsStep(now, changes));
    if (now && edits.length)
      steps.push(cellsStep(now, edits, propsWith(now.props, changes).columns));
    if (now && made.length) {
      const step = rowsStep(now, made, how);
      ids = step.ids;
      steps.push(step);
    }
    return {
      ids,
      saved: steps.length
        ? perform(databaseId, together(steps))
        : Promise.resolve(false),
    };
  },

  change: (databaseId: string, ...changes: Change[]) =>
    databaseActions.save(databaseId, { changes }).saved,

  edit: (databaseId: string, ...edits: RowEdit[]) =>
    databaseActions.save(databaseId, { edits }).saved,

  addRows: (databaseId: string, made: NewRow[], how?: HowToAdd) =>
    databaseActions.save(databaseId, { made, how }),

  /** Another type for a column, with what can be read of its values. */
  async convert(databaseId: string, id: string, to: NewColumn) {
    const now = databaseNow(databaseId);
    const column = now?.props.columns.find((c) => c.id === id);
    if (now && column) await perform(databaseId, typeStep(now, column, to));
  },

  /** Everything as it was before an entry of the history.
      @returns takes it back, or null when the server refused */
  async putBack(databaseId: string, moment: Moment) {
    const step = momentStep(databaseId, moment);
    return (await perform(databaseId, step))
      ? () => void takeBack(databaseId, step)
      : null;
  },

  duplicate: (databaseId: string, ids: string[]) =>
    perform(databaseId, copyStep(databaseId, ids)),

  /** @returns takes it back, also after they went on to do something else */
  trash(databaseId: string, ids: string[]) {
    const step = trashStep(databaseId, ids);
    void perform(databaseId, step);
    return () => void takeBack(databaseId, step);
  },

  /** The name and icon of the database itself. */
  rename: (
    databaseId: string,
    change: { title?: string; icon?: string | null },
  ) => fileActions.update(databaseId, change).catch(tellProblem),
};
