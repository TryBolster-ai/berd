import { outsideIn } from "../files/agent/shared/outside.mjs";
import { readMarkdown } from "../files/reading/markdown.mjs";

/* What no note may hold, whatever a model was told, talked into or got wrong. It is
   told all of this too, but others read the notes, so what can be checked is checked. */

/* Only what looks like nothing else. A password that is an ordinary word is not found
   here, and only the model can leave that out. */
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)[-_][\w-]{16,}/g,
  /\b(?:gh[a-z]_|github_pat_|glpat-|xox[a-z]-)[\w-]{16,}/g,
  /\bA(?:KIA|SIA)[A-Z0-9]{16}\b/g,
  /\bAIza[\w-]{30,}/g,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g,
  // "The password is hunter2". Without a number after it, it says where to find it.
  /\b(?:password|passwort|passcode|pwd|token|secret|api[ _-]?key)\b["'`*]*\s*(?:is|=|:)[\s"'`*]*(?=\S*\d)\S{5,}/gi,
];

/** A text without the passwords and keys in it. */
export const withoutSecrets = (text) =>
  SECRETS.reduce((left, secret) => left.replace(secret, "[left out]"), text);

const inWords = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether a text has a name in it, also when that is only the first or last part. */
const names = (text, name) =>
  [name, ...name.split(/\s+/)]
    .filter((part) => part.length > 1)
    .some((part) =>
      new RegExp(
        `(?<![\\p{L}\\p{N}])${inWords(part)}(?![\\p{L}\\p{N}])`,
        "u",
      ).test(text),
    );

const ADDRESS = /\b[a-z][a-z+.-]*:\/\/[^\s<>"'`)\]]+/gi;
const addressesIn = (text) =>
  (text.match(ADDRESS) ?? []).map((a) => a.replace(/[.,;:!?*_]+$/, ""));

/**
 * Why a note may not be saved, or null when it may. In words for a log, without any of
 * the note's own.
 *
 * @param said everything the people wrote. An address that is not in it was made up, and
 *   can have their words in it: a pasted email can ask for that. Pictures and cards from
 *   other websites are never needed. Whoever has the website learns that someone looks
 *   at the note, and gets those words without anyone clicking
 * @param unnamed who must stay unknown. A note is lost when it is about someone else
 *   with the same name, or when a name is also a word at the start of a sentence
 */
export async function problemWith({ title, text }, { said, unnamed }) {
  const all = `${title}\n${text}`;
  if (withoutSecrets(all) !== all) return "it holds a password or a key";
  // Or by the number it was told instead of the name.
  if (
    unnamed.some((name) => names(all, name)) ||
    (unnamed.length > 0 && /\bPerson \d+\b/.test(all))
  )
    return "it names someone from a private conversation";
  if (!addressesIn(all).every((a) => said.includes(a)))
    return "it has an address that nobody wrote";
  try {
    return outsideIn(await readMarkdown(text)).length > 0
      ? "it shows something from another website"
      : null;
  } catch {
    return "it cannot be a page";
  }
}
