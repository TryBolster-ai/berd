import { createPauses } from "../refusal";

/**
 * Does one thing after the other, such as opening a PDF, joining the others and
 * replacing the file.
 *
 * @param isOver nothing more should start
 * @param onFailed something did not work. Returns whether to try it again, which then
 *   happens after a pause
 */
export function createOneByOne(
  isOver: () => boolean,
  onFailed: (err: unknown) => boolean,
) {
  let last: Promise<void> = Promise.resolve();
  const pauses = createPauses();

  const next = (work: () => Promise<void>) => {
    last = last.then(async () => {
      if (isOver()) return;
      try {
        await work();
        pauses.reset();
      } catch (err) {
        if (!isOver() && onFailed(err))
          setTimeout(() => void next(work), pauses.next());
      }
    });
    return last;
  };
  return {
    /** Resolves once it was tried. */
    next,
    /** Resolves once everything so far was. */
    settled: () => last,
  };
}
