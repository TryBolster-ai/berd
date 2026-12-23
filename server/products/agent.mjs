import { readBlocks } from "./blocks.mjs";
import { ProductError } from "./errors.mjs";
import { OFF_LIMITS_WORDS } from "./offLimits.mjs";

const LOOKS = ["list", "search", "read"];
const WRITES = ["edit", "create"];
/** What one request may hold. Beyond it a model gets slow, dear and forgetful. */
const MOST_CHARS = 700_000;

export const lookHelp = (code) => `# Looking at the code
You can look at the code before you answer. To look, answer with nothing but these tags, as many at once as you need:
<list path="src/schedule"/>
<search>words to find</search>
<search path="src/schedule">words to find</search>
<read path="src/schedule/Board.tsx"/>
<read path="src/schedule/Board.tsx" from="900" to="1400"/>
You get what you asked for and can then look again or answer. A search looks for exactly those words, in the folders of this product or in the one you name. Do not guess what the code does when you can read it.
${
  code.length > 1
    ? `There are ${code.length} repos. Name one in each tag, like <read repo="${code[0].repo}" path="…"/>. Without a name it is the first.\n`
    : ""
}${code
  .map(
    (c) =>
      `${c.repo}: ${c.folders.length ? `this product is mostly in ${c.folders.join(", ")}` : "the whole repo may matter"}`,
  )
  .join("\n")}`;

export const WRITE_HELP = `# Changing the code
Read a file before you change it. Change it with:
<edit path="src/a.ts">
<find>
the exact lines there are now, with enough around them to be there only once
</find>
<replace>
the lines there should be
</replace>
</edit>
Make a new file with:
<create path="src/b.ts">
the whole file
</create>
Files cannot be deleted or moved. You may use several edits in one answer, and look and edit in the same answer. HQ says whether each one worked.
You may not touch ${OFF_LIMITS_WORDS}. HQ refuses it. If the change needs that, stop with <stuck>and say what a person has to do</stuck>.`;

/**
 * Lets a model look at code, change it if it may, and answer.
 *
 * What it is told only ever grows. Each request starts with the same text as the last
 * one, which providers keep and charge little for. A model that reads code is asked
 * twenty times or more, so this decides what a change costs.
 *
 * `finish(answer)` returns the result, or null when the answer is not one yet. A
 * ProductError from it goes back to the model as something to put right.
 */
export async function work({
  ask,
  system,
  parts,
  images = [],
  code = [],
  writes = false,
  finish,
  mostTurns = 16,
  onLook = () => {},
}) {
  const log = [...parts];
  const copyFor = ({ repo }) => {
    const copy = repo ? code.find((c) => c.repo === repo) : code[0];
    if (!copy)
      throw new ProductError(
        repo ? `${repo} is not tied to this product` : "There is no code here",
      );
    return copy;
  };

  async function act({ tag, attrs, body, open }) {
    const copy = copyFor(attrs);
    if (open)
      throw new ProductError(`<${tag}> was cut off. Send it again, shorter`);
    if (tag === "list") return copy.list(attrs.path);
    if (tag === "search") return copy.search(body, attrs);
    if (tag === "read") return copy.read(attrs.path, attrs);
    if (tag === "create") {
      copy.create(attrs.path, body);
      return `Made ${attrs.path}`;
    }
    const [find] = readBlocks(body, ["find"]);
    // Looked for after <find>, whose text may hold the same tag.
    const rest = body.slice(body.indexOf("</find>") + 1);
    const [replace] = readBlocks(rest, ["replace"]);
    if (!find || !replace || replace.open)
      throw new ProductError("An <edit> needs a <find> and a <replace>");
    await copy.edit(attrs.path, find.body, replace.body);
    return `Changed ${attrs.path}`;
  }

  for (let turn = 1; turn <= mostTurns; turn++) {
    const answer = await ask({ systemPrompt: system, prompt: log, images });
    log.push(`<your_answer>\n${answer.text}\n</your_answer>`);
    const results = [];
    const blocks = readBlocks(answer.text, [
      ...LOOKS,
      ...(writes ? WRITES : []),
    ]);
    for (const block of blocks.slice(0, 40)) {
      if (LOOKS.includes(block.tag)) await onLook(block);
      try {
        results.push(await act(block));
      } catch (err) {
        results.push(`Did not work: ${err.message}`);
      }
    }
    try {
      const result = await finish(answer.text, {
        cutOff: answer.cutOff,
        looked: blocks.some((b) => LOOKS.includes(b.tag)),
        // An answer that also has a failed edit is not finished.
        failed: results.some((r) => r.startsWith("Did not work")),
      });
      if (result) return result;
    } catch (err) {
      if (!(err instanceof ProductError)) throw err;
      results.push(`That is not right yet: ${err.message}`);
    }
    if (!results.length)
      results.push(
        answer.cutOff
          ? "Your answer was too long and was cut off. Send it in smaller pieces."
          : "Use one of the tags you were given.",
      );
    const left = mostTurns - turn;
    if (left === 1) results.push("Give your final answer now.");
    else if (left === 5) results.push("You have 5 answers left.");
    log.push(`<result>\n${results.join("\n\n")}\n</result>`);
    if (log.reduce((sum, part) => sum + part.length, 0) > MOST_CHARS)
      throw new ProductError(
        "It had to read more code than fits. Ask for a smaller change",
      );
  }
  throw new ProductError("It did not finish. Ask for a smaller change");
}
