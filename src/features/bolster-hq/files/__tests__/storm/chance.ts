/** The same numbers each time for a seed. When things happen still differs. */
export function chance(seed: number) {
  let state = seed;
  const random = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  return {
    random,
    below: (n: number) => Math.floor(random() * n),
    from: <T>(list: T[]) => list[Math.floor(random() * list.length)],
  };
}
export type Chance = ReturnType<typeof chance>;

export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Resolves once `is` holds. Throws what it last said when that takes too long. */
export async function until(is: () => Promise<unknown>, ms: number) {
  const end = Date.now() + ms;
  for (;;)
    try {
      return await is();
    } catch (err) {
      if (Date.now() > end) throw err;
      await wait(100);
    }
}
