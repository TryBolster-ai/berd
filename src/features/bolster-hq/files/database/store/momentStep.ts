import type { Moment } from "../api";
import { sendPutBack } from "./send";
import type { Step } from "./undo";

/**
 * Everything in a database as it was at an earlier moment. Every answer of the server is
 * the way back again, so taking it back and doing it again are the same thing.
 *
 * When somebody has changed the database since, the server refuses and says so: their
 * changes would go too. The history still has the way back then, with what goes.
 */
export function momentStep(databaseId: string, moment: Moment): Step {
  let next = moment;
  const go = async () => {
    const back = await sendPutBack(databaseId, next);
    if (back) next = back;
    return Boolean(back);
  };
  return { redo: go, undo: go };
}
