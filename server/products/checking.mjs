import { lookHelp, work as runAgent } from "./agent.mjs";
import { together } from "./agents.mjs";
import { readBlocks } from "./blocks.mjs";
import { planWords } from "./describe.mjs";
import { ProductError } from "./errors.mjs";
import { readable, showDiff } from "./lineDiff.mjs";

/** What each agent that checks looks for. `keeps` is the one that also answers for every
    must-keep, and `mockup` one that sees what the screens were to look like. */
const EVERYTHING = [
  {
    id: "review",
    text: "Checked by a second agent",
    keeps: true,
    look: "a must-keep that is gone, harder to reach or works in fewer cases; something done that nobody approved; a mistake that shows wrong data, loses data or stops a page; a screen that breaks on a phone or in dark mode; a typed-in colour; text a customer cannot understand.",
  },
];
/* One agent that looks for everything stops at the first few things it finds. These each
   have one kind of mistake to look for, and all the time for it. */
const DEEP = [
  {
    id: "review:keeps",
    text: "What must stay",
    keeps: true,
    look: "a must-keep that is gone, harder to reach or works in fewer cases; anything else customers can do today that they could not do after this; something done that nobody approved; something approved that is missing. Look at everything that uses the changed code, not only at the changed lines.",
  },
  {
    id: "review:data",
    text: "Wrong or lost data",
    look: "a mistake that shows wrong data, loses data, saves something twice or stops a page. Follow the data from where it is typed in to where it is stored and shown. Think of nothing there yet, very much of it, a slow or failed request, two people at once, records from before this change, and people who may not see or do this.",
  },
  {
    id: "review:screens",
    text: "Phones, dark mode and words",
    mockup: true,
    look: "a screen that breaks or cannot be used on a phone; something that cannot be read in dark mode; a colour that was typed in; something that cannot be done with a keyboard; text a customer cannot understand; and anything that is not as in the approved mock-up. When no screen changes, say that there is nothing to find.",
  },
];

const rules = ({ look, keeps }) =>
  `You review a change to Bolster, software for contractors, before a person looks at it. Another agent made it. You see what the product must keep, what was approved and the changed lines, and you can read the code. Your work is to find what it breaks, not to be kind.
Look for: ${look}
Report only what you checked in the code. Do not report style or taste.
Answer with:
<review>
<problem file="path">what goes wrong, for whom, and why, in one or two plain sentences</problem>
${keeps ? `<keep id="the id of a must-keep" state="ok|problem|unknown">one short sentence</keep>\n` : ""}</review>
Leave out <problem> when there is none.${keeps ? ` Give a <keep> line for each must-keep this change could touch. "unknown" is the right answer when the code alone cannot show it.` : ""}`;

/** The lines that are different so far, for an agent. */
export const changedLines = async (code) =>
  readable(
    (await code.changes())
      .map((f) => showDiff(f.path, f.before, f.after))
      .join("\n\n"),
  );

/**
 * A second pair of eyes on a change before a person sees it, or three for a deep one.
 * They are told what was approved and not why the code came out as it did, so that they
 * have to find their own reasons.
 */
export function createChecker({ store, asker }) {
  /** What one agent finds, and which model it was. */
  async function look(lens, { product, change, code, mockup, found, step }) {
    const keeps = (await store.keeps(product.id)).filter((k) => !k.droppedAt);
    let by = "";
    const blocks = await runAgent({
      ask: async (request) => {
        const answer = await asker.ask(
          product.id,
          { ...request, role: "check", effort: "high" },
          change,
        );
        by = answer.modelName;
        return answer;
      },
      system: rules(lens),
      parts: [
        `# What the product must keep\n${keeps.map((k) => `[${k.id}] ${k.text} (${k.place})`).join("\n") || "Nothing is written down yet"}`,
        planWords(change),
        ...(lens.mockup ? mockup : []),
        lookHelp([code]),
        `# The changed lines\n${await changedLines(code)}`,
        found.length &&
          `# Found before\nEarlier checks found this, and the agent that builds it has worked on it since. Look whether it is right now, and then for what nobody has found yet:\n${found.map((p) => `- ${p}`).join("\n")}`,
      ].filter(Boolean),
      code: [code],
      mostTurns: change.deep ? 24 : 12,
      onLook: step,
      finish: (answer) => {
        const [block] = readBlocks(answer, ["review"]);
        if (!block) return null;
        if (block.open) throw new ProductError("The review was cut off");
        return readBlocks(block.body, ["problem", "keep"]);
      },
    });
    const known = new Map(keeps.map((k) => [k.id, k]));
    return {
      by,
      problems: blocks
        .filter((b) => b.tag === "problem" && b.body.trim())
        .map(
          (b) => `${b.body.trim()}${b.attrs.file ? ` (${b.attrs.file})` : ""}`,
        ),
      keeps: blocks
        .filter((b) => lens.keeps && b.tag === "keep" && known.has(b.attrs.id))
        .map((b) => ({
          id: `keep:${b.attrs.id}`,
          text: known.get(b.attrs.id).text,
          detail: b.body.trim(),
          state: ["ok", "problem"].includes(b.attrs.state)
            ? b.attrs.state
            : "unknown",
        })),
    };
  }

  /**
   * One round. `checks` is what people are shown, and `wrong` what has to be put right,
   * empty when nothing was found. An agent that failed counts as "Not checked" and not
   * as nothing found.
   *
   * `found` is what earlier rounds came up with, and `step()` is called while they read,
   * so that people see them at it.
   */
  return async function check(about) {
    const lenses = about.change.deep ? DEEP : EVERYTHING;
    const looks = await together(lenses.map((lens) => () => look(lens, about)));
    const keeps = looks.flatMap((l) => l?.keeps ?? []);
    return {
      checks: [
        ...lenses.map(({ id, text }, i) => {
          const seen = looks[i];
          if (!seen)
            return {
              id,
              text,
              detail: "The agent for this failed",
              state: "unknown",
            };
          return {
            id,
            text,
            detail:
              seen.problems.join("\n") || `${seen.by} found nothing wrong`,
            state: seen.problems.length ? "problem" : "ok",
          };
        }),
        ...keeps,
      ],
      wrong: [
        ...looks.flatMap((l) => l?.problems ?? []),
        ...keeps
          .filter((k) => k.state === "problem")
          .map((k) => `Must-keep "${k.text}": ${k.detail}`),
      ],
    };
  };
}
