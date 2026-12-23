import { LimitError, Stopped } from "./errors.mjs";

/**
 * What agents do for a product. A person can pick a model for each, of any AI account
 * that HQ has a key for, for the whole product or for one change:
 *
 *   plan   talks, plans, suggests and everything else that is not one of these
 *   build  writes the code
 *   check  looks for what a change breaks
 *
 * One that nobody picked is HQ's own choice, as everywhere else in HQ.
 */
export const ROLES = ["plan", "build", "check"];

/** The picks in a request, ready to be stored. A role that is null goes back to nobody's
    pick, and one that is left out stays as it is. */
export async function readPicks(input, findModel) {
  const picks = {};
  for (const role of ROLES) {
    const wanted = input?.[role];
    if (wanted === undefined) continue;
    picks[role] = wanted && (await findModel(wanted.provider, wanted.model));
  }
  return picks;
}

/** What people chose for a role, the closest first. */
export const picksFor = (role, product, change) =>
  [change?.agents[role], product.settings.agents[role]].filter(Boolean);

/**
 * Lets several agents work at the same time and gives what each made, or null for one
 * that failed. As long as one is left, the others' work is not thrown away.
 *
 * It always waits for all of them, so that none goes on spending after this is over. A
 * limit or a person who pressed Stop ends it for all.
 */
export async function together(jobs) {
  const ends = await Promise.allSettled(jobs.map((job) => job()));
  const errors = ends.flatMap((e) =>
    e.status === "rejected" ? [e.reason] : [],
  );
  const stop = errors.find(
    (err) => err instanceof Stopped || err instanceof LimitError,
  );
  if (stop) throw stop;
  if (errors.length === ends.length) throw errors[0];
  for (const err of errors) console.error("[products]", err.message);
  return ends.map((e) => (e.status === "fulfilled" ? e.value : null));
}
