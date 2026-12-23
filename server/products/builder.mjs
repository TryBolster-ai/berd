import { WRITE_HELP, lookHelp, work as runAgent } from "./agent.mjs";
import { blockText, inChat, readBlocks } from "./blocks.mjs";
import { changedLines, createChecker } from "./checking.mjs";
import { openCode } from "./code.mjs";
import { RULES, describeProduct, planWords } from "./describe.mjs";
import { ProductError, Stopped } from "./errors.mjs";
import { readable } from "./lineDiff.mjs";
import { nowIso } from "./store.mjs";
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

const slug = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** The lines a change adds and takes away in each file, without where they stand. */
const linesIn = (files) =>
  files
    .map(({ filename, patch }) => [
      filename,
      patch?.split("\n").filter((line) => /^[+-]/.test(line)) ?? null,
    ])
    .sort(([a], [b]) => (a < b ? -1 : 1));
const sameLines = (a, b) =>
  [...a, ...b].every((file) => file.patch) &&
  JSON.stringify(linesIn(a)) === JSON.stringify(linesIn(b));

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
export function createBuilder({ db, store, work, github, asker, tell }) {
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
    const row = await db.queryOne("SELECT * FROM pm_mockups WHERE id = ?", [
      change.mockupId,
    ]);
    return row
      ? [
          `# The approved mock-up: ${row.title}\nBuild it to look like this with the parts the code has. It is a drawing, not code to copy.\nDesktop:\n${row.desktop_html}\nPhone:\n${row.phone_html}`,
        ]
      : [];
  }

  /** Lets the agent change the code until it says it is done. */
  async function write({ product, change, code, mockup, task }) {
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
        if (!(await code.changes()).length)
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
  async function writeAndCheck({ product, change, code, task: first }) {
    const mockup = await mockupWords(change);
    const checking = change.deep
      ? "Three agents check it"
      : "A second agent checks it";
    const found = [];
    let task = first;
    let last = null;
    for (let round = 1; ; round++) {
      try {
        const summary = await write({ product, change, code, mockup, task });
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

  /** Takes a change back without a model, when nothing else touched its files since.
      null when that is not so. */
  async function takeBack({ client, code, change }) {
    const undone = await store.change(change.undoes);
    if (!undone.sha || undone.repo !== client.repo) return null;
    const merge = await client.commitInfo(undone.sha);
    const [before, after] = await Promise.all([
      openCode({ github: client, sha: merge.parents[0].sha }),
      openCode({ github: client, sha: undone.sha }),
    ]);
    const { files } = await client.compare(merge.parents[0].sha, undone.sha);
    // Merged commit by commit, the last one is only a part of the change. It has one
    // parent then, as a change merged in one piece may have too, so the lines decide.
    if (
      merge.parents.length < 2 &&
      !sameLines(files, await client.pullFiles(undone.prNumber))
    )
      return null;
    const back = [];
    for (const { filename: path, status, previous_filename: old } of files) {
      const text = (from) => from.whole(path);
      if (old || (await text(code)) !== (await text(after))) return null;
      const was = status === "added" ? null : await text(before);
      back.push({
        path,
        text: was,
        mode: before.modeOf(path),
      });
    }
    return back.length ? back : null;
  }

  const pullBody = ({ product, change, bug, summary, checks }) =>
    [
      summary.seen,
      `## Why\n${change.plan.why}`,
      `## What must stay\n${change.plan.mustStay.map((s) => `- ${s}`).join("\n") || "- Everything else"}`,
      summary.how && `## Try it\n${summary.how}`,
      `## Checks\n${checks.map((c) => `- ${{ ok: "OK", problem: "Problem", unknown: "Not checked" }[c.state]}: ${c.text}${c.detail ? `. ${c.detail.replaceAll("\n", " ")}` : ""}`).join("\n")}`,
      bug?.source === "github" && `Fixes ${bug.externalId}`,
      `Built by @${product.handle}, a product manager in Bolster HQ${summary.by ? `, with ${summary.by}` : ""}. Only a person can merge it.`,
    ]
      .filter(Boolean)
      .join("\n\n");

  async function build(change) {
    const product = await store.get(change.productId);
    const repo =
      product.repos.find(
        (r) => r.repo === change.repo && r.access === "change",
      ) ??
      (change.repo ? null : product.repos.find((r) => r.access === "change"));
    if (!repo)
      throw new ProductError(
        `${change.repo ?? "None of its repos"} may not be changed. Change that in the settings`,
      );
    const client = await github.open(repo);
    const again = Boolean(change.prNumber);
    if (again && !change.task) {
      // Stopped while the tests ran, and there is nothing to change.
      await waitForTests(change, change.checks);
      return;
    }
    let branch =
      change.branch ??
      `hq/${product.handle}/${slug(change.title)}-${change.id.slice(-6)}`;
    // Left by a try that ended before there was a pull request.
    while (!again && (await client.head(branch))) branch += "-again";
    const start = await client.head(again ? branch : repo.baseBranch);
    if (!start)
      throw new ProductError(
        `${repo.repo} has no branch ${again ? branch : repo.baseBranch}`,
      );
    // Somebody changed the same lines since. Then it is written again into the newest
    // code, and the commit joins the two.
    const clash = again && change.checks.some((c) => c.id === "fits");
    const newest = clash ? await client.head(repo.baseBranch) : null;
    const code = await openCode({
      github: client,
      sha: newest ?? start,
      folders: repo.folders,
    });
    await step(change, again ? "Changing it again" : "Reading the code");

    let files;
    let summary;
    let checks;
    const taken =
      change.kind === "undo" && !again
        ? await takeBack({ client, code, change })
        : null;
    if (taken) {
      files = taken;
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
      const undoing =
        change.kind === "undo" && !again
          ? await undoTask(client, change)
          : newest
            ? await joinTask(client, change)
            : change.task;
      const made = await writeAndCheck({
        product,
        change,
        code,
        task: undoing,
      });
      ({ summary, checks } = made);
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
    const sha = await client.commit({
      branch,
      isNew: !again,
      parents: newest ? [start, newest] : [start],
      baseTree: code.treeSha,
      files,
      message: again
        ? `${change.title}: another round`
        : `${change.title}\n\n${summary.seen}`,
    });
    // The whole pull request and not only this round of it, as GitHub shows it.
    const { files: changed } = await client.compare(repo.baseBranch, sha);
    const bug = change.bugId
      ? (await store.bugs(product.id)).find((b) => b.id === change.bugId)
      : null;
    const pull = again
      ? { number: change.prNumber, html_url: change.prUrl }
      : await client.openPull({
          title: change.title,
          head: branch,
          base: repo.baseBranch,
          // Nobody on GitHub is called because a text happens to hold their name.
          body: pullBody({ product, change, bug, summary, checks }).replace(
            /@(?=\w)/g,
            "@\u200b",
          ),
        });
    const kept = await work.sent(change, {
      repo: repo.repo,
      branch,
      sha,
      pr_number: pull.number,
      pr_url: pull.html_url,
      // Whoever goes on after a Stop in this moment does not check it all again.
      checks_json: JSON.stringify(checks),
      files_json: JSON.stringify(
        changed.map((f) => ({
          path: f.filename,
          added: f.additions,
          removed: f.deletions,
        })),
      ),
      ...(again
        ? {}
        : { solution: change.solution || summary.seen.slice(0, 1_000) }),
    });
    if (!kept) {
      // Left open, somebody could merge what was dropped.
      if (!again) await client.closePull(pull.number);
      throw new Stopped();
    }
    await waitForTests(change, checks);
  }

  const waitForTests = (change, checks) =>
    step(change, "GitHub runs the tests", {
      checks_json: JSON.stringify([
        { id: "tests", text: "Tests on GitHub", detail: "", state: "waiting" },
        ...checks.filter((c) => c.id !== "tests"),
      ]),
      ready_at: null,
      // When the wait began, for giving up on tests that never come.
      heartbeat_at: nowIso(),
    });

  /** The lines of a pull request, for an agent. */
  const pullLines = async (client, number) =>
    readable(
      (await client.pullFiles(number))
        .map((f) => `--- ${f.filename}\n${f.patch ?? "(not shown)"}`)
        .join("\n\n"),
    );

  async function undoTask(client, change) {
    const undone = await store.change(change.undoes);
    return `Other changes touched the same files since, so this cannot simply be reversed. Take back what these lines did, and keep what came later:\n${await pullLines(client, undone.prNumber)}`;
  }

  const joinTask = async (client, change) =>
    `${change.task}\n\nSomebody else changed the same lines since this change was written. You see the newest code, without this change in it. Put the change into it again, and keep what the others did. These were its lines:\n${await pullLines(client, change.prNumber)}`;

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

/** Built and pushed, and nothing is asked of the agent now. */
export const waitsForTests = (change) =>
  change.status === "building" &&
  Boolean(change.sha) &&
  !change.task &&
  change.checks.some((c) => c.id === "tests" && c.state === "waiting");
