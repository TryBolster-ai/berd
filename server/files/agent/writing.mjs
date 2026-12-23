import { FileError } from "../errors.mjs";
import { MAX_TOKENS } from "./answering.mjs";
import { SUGGEST_PROMPT, suggestPrompt } from "./prompt.mjs";
import { cut, MAX_OTHER } from "./reading.mjs";

const MAX_WISH = 8_000;

/** The agent that writes right in the text of a page. It has no conversation and reads
    nothing but what the page sends along. */
export const createWriting =
  ({ lookup, complete, now }) =>
  /**
   * Writes something in place of selected text, for the editor to show as a proposal.
   * Changes nothing itself.
   *
   * @param write called with each piece as the model writes it
   */
  async (userId, fileId, { instruction, text, around }, write) => {
    await lookup.open(userId, fileId, "commenter");
    const wish = String(instruction ?? "")
      .trim()
      .slice(0, MAX_WISH);
    if (!wish) throw new FileError("Say what you want to change");
    const result = await complete({
      userId,
      agentId: "file-editor",
      systemPrompt: SUGGEST_PROMPT,
      prompt: suggestPrompt({
        wish,
        text: text && cut(String(text), MAX_OTHER),
        around: around && cut(String(around), MAX_OTHER),
        today: now().slice(0, 10),
      }),
      maxTokens: MAX_TOKENS,
      // Someone is looking at an empty box until the first word comes.
      effort: "low",
      onChunk: write,
    });
    if (!result.live) throw new FileError(result.reason);
  };
