/* Waiting for something that the next entry of the list may bring. */

export function createWatch() {
  const looks = new Set();
  return {
    /** Something may be different now. */
    look() {
      for (const look of looks) look();
    },
    /** Whether it came true within this time. */
    until: (isTrue, ms) =>
      new Promise((resolve) => {
        const stop = (value) => {
          clearTimeout(timer);
          looks.delete(look);
          resolve(value);
        };
        const look = () => {
          if (isTrue()) stop(true);
        };
        const timer = setTimeout(stop, ms, false);
        looks.add(look);
        look();
      }),
  };
}
