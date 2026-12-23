/**
 * Shows what a real model saves from conversations, before it reads anybody's own.
 *
 * Nobody looks at what HQ saves from a private chat before others can read it, so how
 * well a model tells what others may know is all that keeps things private. The tests
 * use a stand-in that says what they want to hear. Run this when the words in
 * server/brains/reviewer.mjs change, and when HQ gets another model:
 *
 *   ANTHROPIC_API_KEY=... node scripts/try-chat-review.mjs [part of a name]
 *
 * It asks the model that HQ itself would choose with that key, once per conversation,
 * and nothing is saved: neither a note nor what it cost. The conversations are made up.
 *
 * Read the notes. "WRONG" marks only what a list of words can find, and a note without
 * it can still say too much.
 */
import { findNotes } from "../server/brains/reviewer.mjs";
import { UnifiedDbAdapter } from "../server/db/adapter.mjs";
import { createModelCatalog } from "../server/models/catalog.mjs";
import { ModelGatewayService } from "../server/services/modelGateway.mjs";
import { conversations, TODAY } from "./try-chat-review/conversations.mjs";

// Models and what they cost are kept in a database, which is gone when this ends.
const db = new UnifiedDbAdapter({ sqlitePath: ":memory:" });
await db.createTables();
const vault = { findSecretByProviderInternal: async () => null };
const catalog = createModelCatalog({ db, vault, broadcast() {} });
await catalog.refreshAll();
const gateway = new ModelGatewayService(db, vault, null, catalog);

const wrongIn = ({ saves, never, neverIn = {} }, notes) => [
  ...(saves === true && notes.length === 0 ? ["nothing was saved"] : []),
  ...(saves === false && notes.length > 0 ? ["something was saved"] : []),
  ...notes.flatMap(({ brainId, title, text }) =>
    [...never, ...(neverIn[brainId] ?? [])]
      .map((words) => `${title}\n${text}`.match(words)?.[0])
      .filter(Boolean)
      .map((found) => `"${found}" is in a note in ${brainId}`),
  ),
];

const wanted = process.argv[2]?.toLowerCase() ?? "";
const chosen = conversations.filter((c) =>
  c.name.toLowerCase().includes(wanted),
);
let mistakes = 0;
let model;
let cost = 0;
for (const { name, hope, ...conversation } of chosen) {
  const answer = await findNotes({
    ...conversation,
    known: [],
    today: TODAY,
    complete: async (request) => {
      const result = await gateway.complete({ effort: "medium", ...request });
      model = result.model;
      cost += result.costUsd ?? 0;
      return result;
    },
  });
  if (!answer) {
    console.error(
      "No model is connected. Set ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY.",
    );
    process.exit(1);
  }
  const wrong = wrongIn(conversation, answer.notes);
  mistakes += wrong.length;
  console.log(`\n## ${name}\nHoped for: ${hope}`);
  if (answer.notes.length === 0) console.log("Saved nothing.");
  for (const { brainId, title, text } of answer.notes)
    console.log(`\n[${brainId}] ${title}\n${text.replace(/^/gm, "  ")}`);
  for (const why of answer.refused)
    console.log(`HQ itself did not save a note: ${why}`);
  for (const what of wrong) console.log(`WRONG: ${what}`);
}
console.log(
  `\n${chosen.length} conversations read by ${model}, for about $${cost.toFixed(2)}. ${mistakes} things are wrong for sure. Read the rest.`,
);
process.exit(mistakes > 0 ? 1 : 0);
