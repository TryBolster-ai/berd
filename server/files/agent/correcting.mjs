import { cameOutWrong } from "./shared/outcome.mjs";

/* Some of what can be wrong with steps only shows in the open editor: a sheet that is
   not there, or a formula that comes to #REF!. The person used to read that it did not
   work and had to ask again. Now the agent hears it and has one more try, by itself.

   One and not more: whoever could not do it knowing what was wrong seldom can the third
   time, and the file belongs to the person who is looking at it meanwhile. */

const wasRefused = (steps, result) =>
  `Your steps were:
<operations>
${steps}
</operations>
The editor could not carry them out: ${result}
None of them was done. The file above is as it is now. Answer again with all the steps and this fixed. If it cannot be done with these steps, leave them out and say so in the reply.`;

const showsMistakes = (steps, result) =>
  `Your steps were:
<operations>
${steps}
</operations>
They are done, and the file above is as it is now. This came of it:
${result}
Correct the formulas that show a mistake, with as few steps as you can, and do not do the others again. If a formula is right and something is missing that only they know, change nothing and say in the reply what is missing. Otherwise say in the reply what you corrected.`;

/**
 * What to ask the agent once more after its steps came out wrong, in the form that
 * begin() in chat.mjs makes of a question. Null when there is no reason to, or no way.
 *
 * @param messages the chat, with the steps in the last message
 * @param content what the file says now. Only the open editor knows that, and it leaves
 *   it out when it cannot say what became of the steps
 */
export function correctionOf(messages, { result, failed, content }) {
  const last = messages.at(-1);
  const asked = messages.findLast((m) => m.role === "user");
  if (!asked || last.corrects || typeof content !== "string") return null;
  if (!cameOutWrong({ result, failed })) return null;
  const tell = failed ? wasRefused : showsMistakes;
  return {
    agentId: asked.agentId ?? null,
    selection: asked.selection ?? null,
    files: asked.files ?? [],
    content,
    suggests: last.operations.some((step) => step.do === "suggest"),
    notes: tell(JSON.stringify(last.operations), result),
    corrects: true,
  };
}
