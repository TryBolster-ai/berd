/* What GitHub's tests said about a commit, for whoever has to put it right: HQ's own
   agent, or a person who goes on with the change on their computer. */

const MOST_TOLD = 5;
const MOST_WORDS = 12_000;

export const namesOf = (checks) => checks.map((c) => c.name).join(", ");

/** The tests that fail because of a change. One that fails without it as well says nothing
    about it. */
export async function failingByItself(client, checks, baseBranch) {
  const failed = checks.filter((c) => c.failed);
  if (!failed.length) return [];
  const base = await client.head(baseBranch);
  const before = new Set(
    (base ? await client.checks(base) : [])
      .filter((c) => c.failed)
      .map((c) => c.name),
  );
  return failed.filter((c) => !before.has(c.name));
}

/** What the first few of them said, each under its name. */
export async function wordsOfTests(client, failed) {
  const all = await Promise.all(
    failed.slice(0, MOST_TOLD).map(async (check) => {
      const said = await client.failure(check).catch(() => check.words);
      return `## ${check.name}\n${said.slice(0, MOST_WORDS)}`;
    }),
  );
  return all.join("\n\n");
}
