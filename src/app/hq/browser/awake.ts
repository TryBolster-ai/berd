/** Each page is a program of its own that goes on working and takes memory. So many stay
    awake, over all changes. */
const MOST_AWAKE = 6;

/** What runs in Preview, by the id that the panel gives it. */
const isPreview = (id: string) => id.startsWith("preview:");

/** Which pages have to go to sleep, so that no more than six are awake: those that were shown
    longest ago, and what runs in Preview only when there is nothing else. It is the page
    that people come back to while they work, and it holds where they are in the app.

    What was typed into a page that sleeps is gone, and so is its way back. Its address is
    kept, and it loads again when it is shown.
    @param awake the awake pages, the one that was shown last at the end
    @param isOnScreen such a page never sleeps */
export function whoSleeps(
  awake: string[],
  isOnScreen: (id: string) => boolean,
): string[] {
  const tooMany = Math.max(0, awake.length - MOST_AWAKE);
  const may = awake.filter((id) => !isOnScreen(id));
  return [
    ...may.filter((id) => !isPreview(id)),
    ...may.filter(isPreview),
  ].slice(0, tooMany);
}
