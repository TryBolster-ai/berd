import type { Asks, FrameSays, LiveItem } from "./conversation";

/* What HQ accepts from the editors' frame.

   The frame shows files that anybody may have made, with a large program by others. If a
   file ever gets code of its own to run in there, that code can say anything here. So
   everything is looked at before it is used: whether it is of the kind that is meant to
   come, and not too long. What it can then do is what the person could do in this one
   file, and nothing else. A message that makes no sense is dropped. */

const LONGEST_NAME = 120;
/** A sentence for the person, or a place in the file. */
const LONGEST_TEXT = 10_000;
/** What is selected, which the panels quote. */
const LONGEST_QUOTE = 100_000;
/** Keys that belong to HQ while the editor has the keyboard, see office/src/editor/keys.js.
    With any other the frame could press a button of HQ for somebody. */
const KEYS = new Set(["j", "\\", "p"]);

type Check = (what: unknown) => boolean;
const isText =
  (longest: number): Check =>
  (what) =>
    typeof what === "string" && what.length <= longest;
const isObject = (what: unknown): what is Record<string, unknown> =>
  typeof what === "object" && what !== null;
/** An object with these in it. */
const has =
  (checks: Record<string, Check>): Check =>
  (what) =>
    isObject(what) &&
    Object.entries(checks).every(([name, isRight]) => isRight(what[name]));
const maybe =
  (isRight: Check): Check =>
  (what) =>
    what == null || isRight(what);
const isNumber: Check = (what) => Number.isInteger(what) && Number(what) >= 0;
const isYesOrNo: Check = (what) => typeof what === "boolean";
const isBytes: Check = (what) => what instanceof Uint8Array;
/** A place is only good for the frame itself. But a comment keeps it, so it has to be
    something that can be written down. */
const isPlace: Check = (what) => {
  try {
    return (JSON.stringify(what) ?? "").length <= LONGEST_TEXT;
  } catch {
    return false;
  }
};
const isNothing: Check = (what) => what === undefined;

const SAID: Record<keyof FrameSays, Check> = {
  putBase: isBytes,
  mayWrite: isNumber,
  putMedia: has({ name: isText(LONGEST_NAME), bytes: isBytes }),
  getMedia: isText(LONGEST_NAME),
  send: has({
    kind: (kind) => ["changes", "lock", "release"].includes(String(kind)),
    seen: maybe(isNumber),
    done: maybe(isYesOrNo),
  }),
  doneWriting: isNothing,
  unsent: isYesOrNo,
  cursor: isText(LONGEST_TEXT),
  selection: maybe(
    has({
      text: isText(LONGEST_QUOTE),
      about: isText(LONGEST_QUOTE),
      place: isPlace,
    }),
  ),
  comment: isNothing,
  presenting: isYesOrNo,
  openLink: isText(LONGEST_TEXT),
  press: (key) => KEYS.has(String(key)),
  problem: has({ code: isText(LONGEST_NAME), text: isText(LONGEST_TEXT) }),
};

const ANSWERED: Record<keyof Asks, Check> = {
  hello: () => true,
  warm: () => true,
  open: has({
    losses: (names) =>
      Array.isArray(names) && names.every(isText(LONGEST_NAME)),
  }),
  handOver: () => true,
  exportFile: has({ bytes: isBytes, seq: isNumber }),
  rescue: maybe(isBytes),
  run: (said) =>
    Array.isArray(said) && said.every((line) => typeof line === "string"),
  read: (said) => typeof said === "string",
  undo: () => true,
  goTo: isYesOrNo,
  pdf: isBytes,
};

/** Whether the frame may say this. */
export const mayBeSaid = (say: string, what: unknown): say is keyof FrameSays =>
  Object.hasOwn(SAID, say) && SAID[say as keyof FrameSays](what);

/** Whether this is an answer to what HQ asked. */
export const isAnswerTo = (say: keyof Asks, answer: unknown) =>
  ANSWERED[say](answer);

/** Only what belongs in the list, whatever else is in there. */
export const itemFrom = ({ kind, seen, done, body }: LiveItem): LiveItem => ({
  kind,
  seen,
  done,
  body,
});

const LINK = /^(https?|mailto):/i;
/** Where a link in a file goes, or null for one that HQ does not open: it may lead to
    another place and never be a script. */
export function linkFrom(url: string) {
  try {
    const { protocol, href } = new URL(url.trim());
    return LINK.test(protocol) ? href : null;
  } catch {
    return null;
  }
}
