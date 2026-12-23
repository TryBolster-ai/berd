import { ModError, checkManifest } from "./manifest.mjs";
import { WRITER_PROMPT } from "./prompt.mjs";

const MAX_ATTEMPTS = 3;
const MAX_TOKENS = 32_000;
const CHAT_TURNS = 12;

const block = (text, tag) =>
  text.match(new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`))?.[1];

/**
 * Tagged blocks and not JSON, so code arrives as code: a program inside a JSON
 * string is where models slip on quotes. It also works with every model provider.
 */
export function parseAnswer(text) {
  const reply = block(text, "reply")?.trim();
  if (!reply) throw new ModError("Start with a <reply>");
  const json = (tag, source) => {
    try {
      return JSON.parse(source);
    } catch (err) {
      throw new ModError(`<${tag}> is not valid JSON: ${err.message}`);
    }
  };
  for (const tag of [
    "settings",
    "code",
    "server_code",
    "css",
    "app_css",
    "workflow",
  ])
    if (text.includes(`\n<${tag}>`) && block(text, tag) === undefined)
      throw new ModError(`<${tag}> was never closed. Write a shorter mod`);
  const settings = block(text, "settings");
  const workflows = [
    ...text.matchAll(/<workflow>\n?([\s\S]*?)\n?<\/workflow>/g),
  ].map((m) => json("workflow", m[1]));
  if (settings === undefined) {
    if (block(text, "code") !== undefined || block(text, "server_code"))
      throw new ModError("Add the <settings> block for this code");
    return { reply, manifest: null, workflows };
  }
  return {
    reply,
    workflows,
    manifest: checkManifest({
      ...json("settings", settings),
      code: block(text, "code") ?? "",
      serverCode: block(text, "server_code") ?? "",
      css: block(text, "css") ?? "",
      appCss: block(text, "app_css") ?? "",
    }),
  };
}

const asBlocks = ({ code, css, appCss, server, ...rest }) => {
  const { code: serverCode = "", functions: _named, ...backend } = server ?? {};
  const settings = { ...rest, ...(server ? { server: backend } : {}) };
  return `<settings>\n${JSON.stringify(settings, null, 2)}\n</settings>\n<code>\n${code}\n</code>\n<server_code>\n${serverCode}\n</server_code>\n<css>\n${css}\n</css>\n<app_css>\n${appCss}\n</app_css>`;
};

/**
 * Asks a model for the change, checks the answer and lets it fix what is wrong.
 * `complete({ systemPrompt, prompt, maxTokens })` returns `{ live, text, reason }`.
 * `accept(answer)` may refuse too, such as for a workflow that does not save.
 */
export async function writeMod({
  complete,
  accept,
  current,
  chat,
  screen,
  workspace,
}) {
  const prompt = [
    `<workspace>\n${JSON.stringify(workspace)}\n</workspace>`,
    screen ? `<screen>\n${JSON.stringify(screen)}\n</screen>` : "",
    current
      ? `The mod as it is now:\n${asBlocks(current)}`
      : "There is no mod yet.",
    `The conversation:\n${chat
      .slice(-CHAT_TURNS)
      .map((c) => `${c.role === "user" ? "Person" : "You"}: ${c.text}`)
      .join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  let retry = "";
  for (let attempt = 1; ; attempt += 1) {
    const result = await complete({
      systemPrompt: WRITER_PROMPT,
      prompt: `${prompt}${retry}`,
      maxTokens: MAX_TOKENS,
    });
    if (!result.live) throw new ModError(result.reason);
    try {
      const answer = parseAnswer(result.text ?? "");
      await accept(answer);
      return answer;
    } catch (err) {
      if (!err.statusCode) throw err;
      if (attempt === MAX_ATTEMPTS)
        throw new ModError(`I could not get this working. ${err.message}`);
      retry = `\n\nYour last answer:\n${result.text}\n\nIt was refused: ${err.message}. Send the whole answer again with this fixed.`;
    }
  }
}
