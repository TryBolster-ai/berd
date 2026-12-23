import { WRITE_HELP, lookHelp, work as runAgent } from "./agent.mjs";
import { blockText, inChat, readBlocks } from "./blocks.mjs";
import { openCode } from "./code.mjs";
import { RULES, describeProduct } from "./describe.mjs";
import { ProductError } from "./errors.mjs";
import { showDiff } from "./lineDiff.mjs";
import { nowIso } from "./store.mjs";
import { goneSince } from "./work.mjs";

const MOST_RESTARTS = 2;
const MOST_DIFF = 250_000;

/** Somebody stopped or dropped it while it was being built. Nothing went wrong. */
class Stopped extends Error {}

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

const planWords = ({ title, plan }) =>
  [
    `# The change: ${title}`,
    `Why: ${plan.why}`,
    `What changes: ${plan.what}`,
    `What must stay:\n${plan.mustStay.map((s) => `- ${s}`).join("\n") || "- Everything else"}`,
    `It worked if: ${plan.workedIf}`,
  ].join("\n");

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

const REVIEW_RULES = `You review a change to Bolster, software for contractors, before a person looks at it. Another agent made it. You see what the product must keep, what was approved and the changed lines, and you can read the code. Your work is to find what it breaks, not to be kind.
Look for: a must-keep that is gone, harder to reach or works in fewer cases; something done that nobody approved; a mistake that shows wrong data, loses data or stops a page; a screen that breaks on a phone or in dark mode; a typed-in colour; text a customer cannot understand.
Report only what you checked in the code. Do not report style or taste.
Answer with:
<review>
<problem file="path">what goes wrong, for whom, and why, in one or two plain sentences</problem>
<keep id="the id of a must-keep" state="ok|problem|unknown">one short sentence</keep>
</review>
Leave out <problem> when there is none. Give a <keep> line for each must-keep this change could touch. "unknown" is the right answer when the code alone cannot show it.`;

/**
 * Turns an approved change into a pull request, and later rounds into more commits on
 * it. It can never merge.
 *
 * Nothing runs here. The code is read and changed as text, a second agent that did not
 * see the reasons reviews the result, and GitHub runs the tests, as for anybody's pull
 * request. So a change can only be as sure as those tests are, and what no test covers
 * is told to the person who decides.
 */
export function createBuilder({ db, store, work, github, asker, tell }) {
  const step = async (change, words, state = "now") => {
    const row = await db.queryOne(
      "SELECT status, steps_json FROM pm_changes WHERE id = ?",
      [change.id],
    );
    if (row?.status !== "building") throw new Stopped();
    const steps = JSON.parse(row.steps_json).map((s) =>
      s.state === "now" ? { ...s, state: "done" } : s,
    );
    // Reading twenty files is one step to whoever watches.
    if (steps.at(-1)?.text === words) steps.pop();
    steps.push({ text: words, state });
    await work.set(change.id, { steps_json: JSON.stringify(steps.slice(-40)) });
    store.announce(change.productId);
  };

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
  async function write({ product, change, code, task }) {
    const { text: summary } = await runAgent({
      ask: (request) =>
        asker.ask(
          product.id,
          { ...request, effort: "high", maxTokens: 32_000 },
          change.id,
        ),
      system: [RULES, BUILD_RULES].join("\n\n"),
      parts: [
        await context(product, change),
        lookHelp([code]),
        WRITE_HELP,
        planWords(change),
        ...(await mockupWords(change)),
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
    return summary;
  }

  /** A second pair of eyes. It is told what was approved and not why the code came out
      as it did, so that it has to find its own reasons. */
  async function review({ product, change, code }) {
    const keeps = (await store.keeps(product.id)).filter((k) => !k.droppedAt);
    const diff = (await code.changes())
      .map((f) => showDiff(f.path, f.before, f.after))
      .join("\n\n");
    const found = await runAgent({
      ask: (request) =>
        asker.ask(product.id, { ...request, effort: "high" }, change.id),
      system: REVIEW_RULES,
      parts: [
        `# What the product must keep\n${keeps.map((k) => `[${k.id}] ${k.text} (${k.place})`).join("\n") || "Nothing is written down yet"}`,
        planWords(change),
        lookHelp([code]),
        `# The changed lines\n${diff.slice(0, MOST_DIFF)}${diff.length > MOST_DIFF ? "\n(the rest is too long to show)" : ""}`,
      ],
      code: [code],
      mostTurns: 12,
      finish: (answer) => {
        const [block] = readBlocks(answer, ["review"]);
        if (!block) return null;
        if (block.open) throw new ProductError("The review was cut off");
        return { blocks: readBlocks(block.body, ["problem", "keep"]) };
      },
    });
    const ids = new Map(keeps.map((k) => [k.id, k]));
    return {
      problems: found.blocks
        .filter((b) => b.tag === "problem" && b.body.trim())
        .map(
          (b) => `${b.body.trim()}${b.attrs.file ? ` (${b.attrs.file})` : ""}`,
        ),
      keeps: found.blocks
        .filter((b) => b.tag === "keep" && ids.has(b.attrs.id))
        .map((b) => ({
          id: `keep:${b.attrs.id}`,
          text: ids.get(b.attrs.id).text,
          detail: b.body.trim(),
          state: ["ok", "problem"].includes(b.attrs.state)
            ? b.attrs.state
            : "unknown",
        })),
    };
  }

  const reviewChecks = ({ problems, keeps }) => [
    {
      id: "review",
      text: "Checked by a second agent",
      detail: problems.join("\n") || "It found nothing wrong",
      state: problems.length ? "problem" : "ok",
    },
    ...keeps,
  ];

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
      `Built by @${product.handle}, a product manager in Bolster HQ. Only a person can merge it.`,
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
      summary = await write({ product, change, code, task: undoing });
      await step(change, "A second agent checks it");
      let found = await review({ product, change, code });
      const wrong = [
        ...found.problems,
        ...found.keeps
          .filter((k) => k.state === "problem")
          .map((k) => `Must-keep "${k.text}": ${k.detail}`),
      ];
      if (wrong.length) {
        await step(change, "Putting right what the check found");
        summary = await write({
          product,
          change,
          code,
          task: `The change is written. These are its lines so far:\n${(
            await code.changes()
          )
            .map((f) => showDiff(f.path, f.before, f.after))
            .join("\n\n")
            .slice(
              0,
              MOST_DIFF,
            )}\n\nAn agent that checked it found this. Put right what is really wrong, and leave alone what is not:\n${wrong.map((p) => `- ${p}`).join("\n")}`,
        });
        await step(change, "A second agent checks it");
        found = await review({ product, change, code });
      }
      checks = reviewChecks(found);
      files = (await code.changes()).map((f) => ({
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
    // The whole pull request and not only this round of it, as GitHub shows it.
    const { files: changed } = await client.compare(repo.baseBranch, sha);
    await work.set(change.id, {
      repo: repo.repo,
      branch,
      sha,
      pr_number: pull.number,
      pr_url: pull.html_url,
      task: "",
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
    await waitForTests(change, checks);
  }

  async function waitForTests(change, checks) {
    await work.set(change.id, {
      checks_json: JSON.stringify([
        { id: "tests", text: "Tests on GitHub", detail: "", state: "waiting" },
        ...checks.filter((c) => c.id !== "tests"),
      ]),
      ready_at: null,
      // When the wait began, for giving up on tests that never come.
      heartbeat_at: nowIso(),
    });
    await step(change, "GitHub runs the tests");
  }

  /** The lines of a pull request, for an agent. */
  const pullLines = async (client, number) =>
    (await client.pullFiles(number))
      .map((f) => `--- ${f.filename}\n${f.patch ?? "(not shown)"}`)
      .join("\n\n")
      .slice(0, MOST_DIFF);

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
        await work.keepAlive(change.id, () => build(change));
      } catch (err) {
        if (err instanceof Stopped) return;
        if (!err.statusCode) console.error("[products]", err);
        const now = await store.change(change.id).catch(() => null);
        if (now?.status !== "building") return;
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
