/* Keys that were pressed while the one before is still at work. Each takes its turn,
   instead of being lost. */

const LOOK_MS = 10;
/** Nobody expects a key to do something this long after they pressed it. */
const TOO_LATE_MS = 3_000;

/** Lets these functions of `target` wait for each other.
    @param isBusy whether one would do nothing if it was called now */
export function oneByOne({ target, names, isBusy }) {
  let waiting = [];
  const goOn = () => {
    waiting = waiting.filter(({ at }) => Date.now() - at < TOO_LATE_MS);
    if (waiting.length > 0 && !isBusy()) waiting.shift().press();
    if (waiting.length > 0) setTimeout(goOn, LOOK_MS);
  };
  for (const name of names) {
    const original = target[name];
    target[name] = (...args) => {
      const press = () => original.apply(target, args);
      if (waiting.length === 0 && !isBusy()) return press();
      waiting.push({ at: Date.now(), press });
      if (waiting.length === 1) setTimeout(goOn, LOOK_MS);
    };
  }
  return {
    isWaiting: () => waiting.length > 0,
    forget() {
      waiting = [];
    },
  };
}
