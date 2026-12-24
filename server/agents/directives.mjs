/* What an agent can do besides talking, written on lines of their own in its answer:

     [[tasks]]   [[brain: words]]   [[remember: file.md | Title | Text]]

   Plain text and not the tools of a provider, because HQ answers with whichever company
   someone connected, and they all write text. */

/** What it looks up. It gets the result and goes on. */
export const LOOKS = [
  "brain",
  "files",
  "open",
  "tasks",
  "messages",
  "web",
  "call",
];
/** What it does when it has its answer. */
const DEEDS = ["remember", "quiet"];
const NAMES = [...LOOKS, ...DEEDS];

const DIRECTIVE = new RegExp(
  `\\[\\[(${NAMES.join("|")})(?::\\s*([\\s\\S]*?))?\\]\\]`,
  "gi",
);
/** One that begins, or that may still become one. "[[1, 2]]" is not. */
const BEGINS = new RegExp(
  `\\[\\[(?:${NAMES.join("|")})\\b|\\[(?:\\[[a-z]*)?$`,
  "i",
);

/** An answer in its words and what it wants done. */
export function readAnswer(answer) {
  const directives = [...String(answer ?? "").matchAll(DIRECTIVE)].map(
    ([, name, body = ""]) => ({
      name: name.toLowerCase(),
      parts: body.split("|").map((p) => p.trim()),
    }),
  );
  return {
    text: String(answer ?? "")
      .replace(DIRECTIVE, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    looks: directives.filter((d) => LOOKS.includes(d.name)),
    remember: directives.filter((d) => d.name === "remember"),
    quiet: directives.some((d) => d.name === "quiet"),
  };
}

/** Passes an answer on while it is written, up to where the agent starts to do
    something. People used to see that being written, and vanish again. */
export function createSpeech(say) {
  let heard = "";
  let said = 0;
  return (part) => {
    heard += part;
    const at = heard.search(BEGINS);
    const end = at < 0 ? heard.length : at;
    if (end <= said) return;
    say(heard.slice(said, end));
    said = end;
  };
}
