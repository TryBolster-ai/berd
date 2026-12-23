import { together } from "./agents.mjs";
import { planWords } from "./describe.mjs";

/* Where each agent starts and what it holds most important. Three that look the same way
   would write one plan three times. */
const WAYS = [
  "Look for the smallest change that solves all of the problem. Start at the screen where people meet it, and build on what is there.",
  "Look for the change that cannot break anything customers have today. Start with everything else that uses this code and its data, and with its tests.",
  "Look for what would serve the customer best, even when more has to change for it. Start with how people do this job today from beginning to end, and with how similar screens work.",
];

const suggestRules = (way, planHelp) => `# Your answer
You are one of three agents who study this apart from each other. Another agent compares the three plans and writes the one that people see.
${way}
Read the code until you know what is there now and what has to change. Then answer with:
<notes>What you found in the code that decides between one way and another: which files, what else uses them, what could go wrong. File names and line numbers, 40 lines at most</notes>
${planHelp}
If it cannot be done well, or is there already, answer with <cannot>why, in plain words</cannot>.`;

export const COMPARE_INTRO = `Three agents studied this apart from each other. You get their plans and what they found. Look up in the code what decides between them, above all where they disagree or where one of them saw a risk that the others did not. Then write one plan: the best of the three, with what is better in the others taken into it. Do not make an average of them.`;

export const OTHERS_HELP = `<other>A way you decided against and why, in one plain sentence</other> for each real alternative, two at most
`;

/** One agent's plan, for the one that compares. */
const suggestion = ({ title, plan, cannot, notes }, i) =>
  [
    `# Agent ${i + 1}`,
    cannot
      ? `It says that this should not be done: ${cannot}`
      : planWords({ title, plan }),
    notes && `What it found:\n${notes}`,
  ]
    .filter(Boolean)
    .join("\n");

/**
 * Plans a large change: three agents each write a plan without seeing the others', and
 * a fourth compares them in the code and writes the one a person gets. One agent alone
 * tends to stay with the first way it thinks of.
 *
 * `suggest(rules, onLook)` lets one agent write a plan, and `decide(task, onLook)` lets
 * one write the plan that counts. Each time an agent looks at the code it calls `onLook`,
 * so that people see what is going on.
 */
export async function planDeep({ planHelp, step, suggest, decide }) {
  const planning = () => step("Three agents each write a plan");
  await planning();
  const plans = await together(
    WAYS.map((way) => () => suggest(suggestRules(way, planHelp), planning)),
  );
  const comparing = () => step("One agent compares their plans");
  await comparing();
  return decide(plans.filter(Boolean).map(suggestion), comparing);
}
