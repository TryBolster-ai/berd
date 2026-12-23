import { toast } from "sonner";
import { tell, tellProblem } from "./tell";

/* What Command+Z takes back in Files: moves, new names, copies and the trash. Kept
   for this visit only. Typing in a file has its own undo, in its editor. */

const MOST_STEPS = 50;
type Step = () => Promise<unknown>;
let steps: Step[] = [];

const take = (step: Step) => {
  if (!steps.includes(step)) return;
  steps = steps.filter((s) => s !== step);
  step().catch(tellProblem);
};

/**
 * Remembers how to take something back, from the moment it starts. The screen shows
 * a change before the server has it, and someone may press Command+Z in between.
 * That waits for the change and then takes it back.
 *
 * @param work gives what was really done, which can be less than what was asked
 * @param back takes that back
 * @param text says what was done, shown for a moment with an Undo button. Left out
 *   for changes that people see happen.
 */
export async function undoable<T>(
  work: Promise<T[]>,
  back: (done: T[]) => Promise<unknown>,
  text?: (done: T[]) => string,
): Promise<T[]> {
  let shown: string | number | undefined;
  const step: Step = async () => {
    if (shown !== undefined) toast.dismiss(shown);
    await back(await work);
  };
  steps = [...steps, step].slice(-MOST_STEPS);
  const done = await work;
  if (done.length === 0) steps = steps.filter((s) => s !== step);
  else if (text && steps.includes(step))
    shown = tell(text(done), {
      action: { label: "Undo", onClick: () => take(step) },
    });
  return done;
}

/** False when there is nothing left to take back. */
export function undoLast(): boolean {
  const last = steps.at(-1);
  if (last) take(last);
  return Boolean(last);
}

export const forgetUndo = () => {
  steps = [];
};
