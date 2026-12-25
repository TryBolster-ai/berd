import { waitsForTests } from "../shared/products/changes.mjs";
import { WRITE_HELP, lookHelp, work as runAgent } from "./agent.mjs";
import { blockText, inChat, readBlocks } from "./blocks.mjs";
import { branchOf } from "./branch.mjs";
import { changedLines, createChecker } from "./checking.mjs";
import { openCode } from "./code.mjs";
import { changedSince, sameLines } from "./compared.mjs";
import {
  RULES,
  describeMockup,
  describeProduct,
  planWords,
} from "./describe.mjs";
import { ProductError, Stopped } from "./errors.mjs";
import { addsKey } from "./offLimits.mjs";
import { linesOf, undoWords } from "./pull.mjs";
import { mustBeChangeable } from "./repos.mjs";
import { goneSince } from "./work.mjs";

const MOST_RESTARTS = 2;
/** How often it is checked before a person gets it, whatever is still wrong. Each round
    but the last is followed by putting right what it found. */
const ROUNDS = { usual: 2, deep: 4 };

/** The agent says that it cannot do this and why. Not a ProductError, because that
    would go back to the agent as something to put right. */
class GaveUp extends Error {
  statusCode = 409;
}

/** Whoever checks the agent's work sees only what it did itself. Without this beside it,
    "Checked by a second agent" would promise too much. */
const NOT_LOOKED_AT = {
  id: "begun",
  text: "What was there before HQ's agent went on",
  detail: "HQ's agents did not check all of those lines. Look at them closely",
  state: "unknown",
};
/** Whether HQ's agents checked all of a change as it was sent last. What a person sent has
    no check of theirs. Lines that one round did not look at are not looked at in a later
    one either, so what was said about them stays. */
const wasLookedAt = ({ checks }) =>
  checks.some((c) => c.id.startsWith("review")) &&
  !checks.some((c) => c.id === NOT_LOOKED_AT.id);

const BUILD_RULES = `# Building
You are building an approved change. Do what the plan says and nothing else: no tidying up, no renaming, no other fixes.
- Follow the code around it: its names, its parts, its way of testing. Use what is there before you write something new.
- Colours, sizes and parts come from the design system in the code. Never type a colour in by hand.
- Screens have to work on a phone and in dark mode.
- Add a test for what you change when the code near it has tests.
- When customers may see an unfinished part, or the change needs work on another repo or server, stop and say so.
When everything is in place, answer with:
<done>
<summary>What customers see now that they did not before, in one to three plain sentences</summary>
<try>How a person can try it, step by step</try>
</done>`;

/**
 * Turns an approved change into a pull request, and later rounds into more commits on
 * it. It can never merge.
 *
 * Nothing runs here. The code is read and changed as text, by one agent, because two at
 * once would write over each other. Others that did not see its reasons check the
 * result, and GitHub runs the tests, as for anybody's pull request. So a change can only
 * be as sure as those tests are, and what no test covers is told to the person who
 * decides.
 */
export function createBuilder({
  db,
  store,
  work,
  design,
  github,
  pulls,
  asker,
  tell,
}) {
  const { step } = work;
  const check = createChecker({ store, asker });

  const context = async (product, change) =>
    describeProduct({
      product,
      strangers: Boolean(change.approvedBy),
      keeps: await store.keeps(product.id),
      bugs: await store.bugs(product.id),
      changes: await store.changes(product.id),
      usage: await store.usage(product.id),
      lessons: await store.lessons(product.id),
    });

  /** The mock-up a change was approved with is part of what was approved. One that was
      drawn or turned down since makes no difference. */
  async function mockupWords(change) {
    const row = await design.drawing(change.mockupId);
    return row ? [describeMockup(row)] : [];
  }

  /** Lets the agent change the code until it says it is done. */
  async function write({ product, change, code, mockup, task, isBegun }) {
    let by = "";
    const { text: summary } = await runAgent({
      ask: async (request) => {
        const answer = await asker.ask(
          product.id,
          { ...request, role: "build", effort: "high", maxTokens: 32_000 },
          change,
        );
        by = answer.modelName;
        return answer;
      },
      system: [RULES, BUILD_RULES].join("\n\n"),
      parts: [
        await context(product, change),
        lookHelp([code]),
        WRITE_HELP,
        planWords(change),
        ...mockup,
        task,
      ].filter(Boolean),
      code: [code],
      writes: true,
      mostTurns: 40,
      onLook: () => step(change, "Reading the code"),
      finish: async (answer, { cutOff, failed }) => {
        const [stuck] = readBlocks(answer, ["stuck"]);
        if (stuck) throw new GaveUp(stuck.body.trim().slice(0, 1_000));
        const [done] = readBlocks(answer, ["done"]);
        if (!done) {
          if ((await code.changes()).length)
            await step(change, "Changing the code");
          return null;
        }
        if (cutOff || done.open)
          throw new ProductError("The answer was cut off");
        if (failed)
          throw new ProductError(
            "Not every edit worked. Put that right, then say you are done",
          );
        // What somebody began can be all there is to do.
        if (!isBegun && !(await code.changes()).length)
          throw new ProductError("Nothing has changed yet");
        return {
          text: {
            seen: blockText(done.body, "summary"),
            how: blockText(done.body, "try"),
          },
        };
      },
    });
    return { ...summary, by };
  }

  /**
   * Has it written, checked and put right until a check finds nothing, or for as many
   * rounds as there are.
   *
   * What was checked last is kept. When a later round cannot go on, because the money is
   * used up or a model stays away, a person gets that with what is wrong with it. It
   * used to be thrown away, and pressing Go on paid for all of it again.
   */
  async function writeAndCheck({
    product,
    change,
    code,
    task: first,
    isBegun,
  }) {
    const mockup = await mockupWords(change);
    const checking = change.deep
      ? "Three agents check it"
      : "A second agent checks it";
    const found = [];
    let task = first;
    let last = null;
    for (let round = 1; ; round++) {
      try {
        const summary = await write({
          product,
          change,
          code,
          mockup,
          task,
          isBegun,
        });
        await step(change, checking);
        const { checks, wrong } = await check({
          product,
          change,
          code,
          mockup,
          found,
          step: () => step(change, checking),
        });
        last = { summary, checks, files: await code.changes() };
        if (
          !wrong.length ||
          round === (change.deep ? ROUNDS.deep : ROUNDS.usual)
        )
          return last;
        found.push(...wrong);
        await step(change, "Putting right what the check found");
        task = `The change is written. These are its lines so far:\n${await changedLines(code)}\n\nA check found this. Put right what is really wrong, and leave alone what is not:\n${wrong.map((p) => `- ${p}`).join("\n")}`;
      } catch (err) {
        if (!last || err instanceof Stopped || err instanceof GaveUp) throw err;
        if (!err.statusCode) console.error("[products]", err);
        return {
          ...last,
          checks: [
            ...last.checks,
            {
              id: "rounds",
              text: "Putting right what the check found",
              detail: err.statusCode
                ? err.message
                : "Something went wrong in HQ",
              state: "problem",
            },
          ],
        };
      }
    }
  }

  /**
   * Takes a change back without a model, when nothing else touched its files since: the
   * `files` as they were before it, or `why` it cannot.
   *
   * It goes by what GitHub says is in each file and reads none of them. So a picture comes
   * back exactly as it was. It used to be read as text, which broke it, and a change with
   * one in it, or with a file that moved, mostly could not be taken back at all.
   */
  async function takeBack({ client, code, change }) {
    const cannot = { why: "HQ cannot take this one back by itself" };
    const undone = await store.change(change.undoes);
    if (!undone.sha || undone.repo !== client.repo) return cannot;
    const { parents } = await client.commitInfo(undone.sha);
    // Merged commit by commit, the last one is only a part of the change. It has one
    // parent then, as a change merged in one piece may have too, so the lines decide.
    if (parents.length < 2) {
      const { files } = await client.compare(parents[0].sha, undone.sha);
      if (!sameLines(files, await client.pullFiles(undone.prNumber)))
        return cannot;
    }
    const all = await Promise.all(
      [parents[0].sha, undone.sha, code.sha].map((sha) => client.filesAt(sha)),
    );
    if (all.includes(null)) return cannot;
    const [before, after, now] = all;
    const isSame = (a, b) => a?.sha === b?.sha && a?.mode === b?.mode;
    // A file that moved is two of these: gone from one place, and new in the other.
    const paths = [...new Set([...before.keys(), ...after.keys()])].filter(
      (path) => !isSame(before.get(path), after.get(path)),
    );
    if (!paths.length) return cannot;
    if (paths.some((path) => !isSame(after.get(path), now.get(path))))
      return {
        why: "Something else changed the same files since, so HQ cannot simply take it back",
      };
    return {
      files: paths.map((path) => ({
        path,
        ...(before.get(path) ?? { ...after.get(path), sha: null }),
      })),
    };
  }

  /** All that is different on the branch of a change, before HQ's agent goes on from
      there. Anybody who may push to the repo can have put something in, and Send refuses a
      key only for what is sent. So it is refused here as well: HQ's agents may not open a
      file with a key in it, so none could take it out, and under a commit of theirs nobody
      would see any more that it is there. */
  async function filesOn(client, repo, sha) {
    const found = await client.compare(repo.baseBranch, sha);
    const leak = addsKey(found.files);
    if (leak)
      throw new ProductError(
        `There is a key or password in ${leak}, and it is on GitHub now. Replace it with a new one where it comes from. Then a person has to take it out of the file on their computer`,
      );
    return found;
  }

  /** The files that somebody changed since a change was sent last, or all of them when it
      never was. `now` is what `filesOn` found on its branch. HQ used to look only while
      there was no pull request, and what was pushed later went on to customers without a
      word. */
  const begunIn = async (client, repo, { sha }, now) =>
    sha
      ? changedSince(await client.compare(repo.baseBranch, sha), now)
      : now.files;
  const begunTask = (change, files) =>
    `${change.task}\n\nThis change was begun already, and you see the code with that in it. Go on from there. When nothing is missing, change nothing and say that you are done. Somebody else changed these files of it, and this is what is different in them so far:\n${linesOf(files)}`;

  async function build(change) {
    const product = await store.get(change.productId);
    const repo = product.repos.find((r) =>
      change.repo ? r.repo === change.repo : r.access === "change",
    );
    mustBeChangeable(repo);
    const client = await github.open(repo);
    const again = change.prNumber !== null;
    if (again && !change.task) {
      // Stopped while the tests ran, and there is nothing to change.
      await work.waitForTests(change, change.checks);
      return;
    }
    let branch = branchOf(product, change);
    // It keeps the branch it has, also when a person pushed there and it never got a pull
    // request. Their computer has that branch and could not send another one. Any other of
    // this name was left by a try that ended before there was a pull request.
    if (!change.branch) while (await client.head(branch)) branch += "-again";
    const [there, newest] = await Promise.all([
      client.head(branch),
      client.head(repo.baseBranch),
    ]);
    if (!newest || (again && !there))
      throw new ProductError(
        `${repo.repo} has no branch ${newest ? branch : repo.baseBranch}`,
      );
    const isUndo = change.kind === "undo" && !again;
    // Somebody changed the same lines since. Then it is written again into the newest
    // code, and the commit joins the two. An undo as well, whatever somebody began on its
    // branch: only from the newest code is it exactly the reverse.
    const joins =
      Boolean(there) && (isUndo || change.checks.some((c) => c.id === "fits"));
    const parents = joins ? [there, newest] : [there ?? newest];
    const code = await openCode({
      github: client,
      sha: parents.at(-1),
      folders: repo.folders,
    });
    await step(change, again ? "Changing it again" : "Reading the code");
    // An undo begins with the newest code alone, so nothing on its branch gets into it.
    const onBranch =
      there && !isUndo ? await filesOn(client, repo, there) : { files: [] };
    // What is joined is written into the newest code again, and all of it is checked.
    const begun = joins ? [] : await begunIn(client, repo, change, onBranch);

    let files;
    let summary;
    let checks;
    const taken = isUndo ? await takeBack({ client, code, change }) : {};
    if (taken.files) {
      files = taken.files;
      summary = {
        seen: `Takes back "${change.title.replace(/^Undo: /, "")}". Everything it changed is as it was.`,
        how: "",
      };
      checks = [
        {
          id: "review",
          text: "Exactly the reverse of that change",
          detail:
            "Nothing else touched those files since, so no agent wrote code",
          state: "ok",
        },
      ];
    } else {
      // It got this far because an undo needs no agent when nothing is in the way. Where
      // nobody set one up, none may start here and cost money.
      if (isUndo && product.stage !== "on")
        throw new ProductError(
          `${taken.why}. A person has to do it on their computer`,
        );
      let task = change.task;
      if (isUndo)
        task = await undoWords(client, await store.change(change.undoes));
      else if (joins) task = joinTask(change, onBranch.files);
      else if (begun.length) task = begunTask(change, begun);
      const made = await writeAndCheck({
        product,
        change,
        code,
        task,
        isBegun: begun.length > 0,
      });
      ({ summary, checks } = made);
      if (begun.length || (again && !joins && !wasLookedAt(change)))
        checks.push(NOT_LOOKED_AT);
      files = made.files.map((f) => ({
        path: f.path,
        mode: f.mode,
        text: f.after,
      }));
    }

    await step(
      change,
      again ? "Adding it to the pull request" : "Opening the pull request",
    );
    // The last look at whether it is still wanted, before anything leaves HQ.
    const sha = files.length
      ? await client.commit({
          branch,
          isNew: !there,
          parents,
          baseTree: code.treeSha,
          files,
          message: again
            ? `${change.title}: another round`
            : `${change.title}\n\n${summary.seen}`,
        })
      : there;
    // The whole pull request and not only this round of it, as GitHub shows it.
    const { files: changed } = await client.compare(repo.baseBranch, sha);
    await pulls.offer(change, {
      client,
      repo,
      branch,
      sha,
      files: changed,
      known: again ? { number: change.prNumber, html_url: change.prUrl } : null,
      summary,
      checks: [...checks, ...pulls.toKnow(repo, changed)],
      by: `Built by @${product.handle}, a product manager in Bolster HQ${summary.by ? `, with ${summary.by}` : ""}`,
      more: again
        ? {}
        : { solution: change.solution || summary.seen.slice(0, 1_000) },
    });
  }

  const joinTask = (change, files) =>
    `${change.task}\n\nSomebody else changed the same lines since this change was written. You see the newest code, without this change in it. Put the change into it again, and keep what the others did. These were its lines:\n${linesOf(files)}`;

  return {
    /** Builds what was claimed, to the end or until it says why it stopped. */
    async run(change) {
      try {
        await work.keepAlive(change, () => build(change));
      } catch (err) {
        if (err instanceof Stopped) return;
        if (!err.statusCode) console.error("[products]", err);
        const now = await work.mine(change);
        if (!now) return;
        const stuck = await work.move(now, "stuck", {
          note: err.statusCode
            ? err.message
            : "Something went wrong in HQ. Press Go on to try again",
          steps_json: JSON.stringify(
            now.steps.map((s) =>
              s.state === "now" ? { ...s, state: "problem" } : s,
            ),
          ),
        });
        await tell(
          stuck,
          `I stopped working on "${inChat(stuck.title)}". ${stuck.note}`,
        );
      }
    },

    /** Puts back in line what a server was building when it stopped. */
    async rescue() {
      const rows = await db.queryAll(
        "SELECT id FROM pm_changes WHERE status = 'building' AND heartbeat_at < ?",
        [goneSince()],
      );
      for (const { id } of rows) {
        const change = await store.change(id);
        // It is on GitHub and only waits for the tests, which `follow` watches.
        if (waitsForTests(change)) continue;
        const tooOften = change.restarts >= MOST_RESTARTS;
        await work
          .move(change, tooOften ? "stuck" : "queued", {
            restarts: change.restarts + 1,
            ...(tooOften
              ? { note: "HQ was restarted while building it, more than once" }
              : {}),
          })
          .catch(() => {});
      }
    },
  };
}
