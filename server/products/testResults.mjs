/* What GitHub's tests said about a commit, for whoever has to put it right: HQ's own
   agent, or a person who goes on with the change on their computer. */

const MOST_TOLD = 5;
const MOST_WORDS = 12_000;
/** So many commits of the newest code are asked what a test said there. */
const MOST_COMMITS = 10;

export const namesOf = (checks) => checks.map((c) => c.name).join(", ");
/** GitHub gives them in another order once one was started again. */
const sameNames = (a, b) =>
  JSON.stringify(a.map((c) => c.name).sort()) ===
  JSON.stringify(b.map((c) => c.name).sort());

/** What a test belongs to. A run that went well does not name its parts. */
const runOf = ({ run, name }) => run ?? name;

/** Those of the `failed` tests that fail without a change as well, by what each said last
    on the commits of the newest code. `commits` has the last one first. */
async function failingWithout(client, [sha, ...older], failed) {
  if (!sha || !failed.length) return [];
  const ended = (await client.checks(sha)).filter((c) => c.passed || c.failed);
  const saidBy = (c) => ended.filter((e) => runOf(e) === runOf(c));
  return [
    ...failed.filter((c) =>
      saidBy(c).some((e) => e.failed && e.name === c.name),
    ),
    ...(await failingWithout(
      client,
      older,
      failed.filter((c) => !saidBy(c).length),
    )),
  ];
}

/** The tests that fail because of a change. One that fails without it as well says nothing
    about it.

    The newest commit of the branch it goes into often does not know: right after a merge
    its tests still run, and the next merge can cancel them. It used to be the only one that
    was asked, so what failed for everybody counted against whichever change came next, and
    HQ's agent was paid to put it right. Now it is what the last of the newest commits says
    that does know.

    A test that none of them knows counts against the change, as in a repo that tests only
    pull requests. So does one that somebody broke there a moment ago, while its tests still
    run: waiting for those could take for ever where one merge follows the other.

    `known` is the check that says what was found out before, or undefined. While the same
    tests fail, that stays. The newest code moves on meanwhile, and what fails there now says
    nothing about this change. */
export async function failingByItself(client, checks, baseBranch, known) {
  const failed = checks.filter((c) => c.failed);
  if (!failed.length) return [];
  if (known?.failed && sameNames(known.failed, failed))
    return failed.filter((c) =>
      known.failed.some((k) => k.isOwn && k.name === c.name),
    );
  const [newest, pushes] = await Promise.all([
    client.head(baseBranch),
    client.pushes(baseBranch),
  ]);
  const commits = new Set([newest, ...pushes.map((p) => p.after)]);
  const without = await failingWithout(
    client,
    [...commits].filter(Boolean).slice(0, MOST_COMMITS),
    failed,
  );
  return failed.filter((c) => !without.includes(c));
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
