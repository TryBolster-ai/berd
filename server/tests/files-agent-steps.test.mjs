import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";
import { standInModel } from "./standInModel.mjs";

/* What an agent does in files that only their open editor can change. The tests stand in
   for that editor: they take the steps, and say what became of them. */

let model;
let hq;

before(async () => {
  model = standInModel();
  hq = await startServer();
});
beforeEach(() => model.forget());
after(async () => {
  model.leave();
  await hq.close();
});

const files = (method, path, as, body) =>
  hq.call(method, `/files${path}`, { as, body });
const done = async (...args) => {
  const res = await files(...args);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const create = async (kind, more = {}) =>
  (await done("POST", "", "ana", { kind, title: "Costs", ...more })).file.id;
const chat = async (id, as = "ana") => {
  await hq.server.files.chats.idle();
  return (await done("GET", `/${id}/agent`, as)).messages;
};
const ask = async (id, message, more = {}, as = "ana") => {
  await done("POST", `/${id}/agent`, as, {
    message,
    content: "A1 = 1",
    ...more,
  });
  return (await chat(id, as)).at(-1);
};
/** The editor says what became of the steps of a message. */
const report = (id, message, outcome, as = "ana") =>
  files("POST", `/${id}/agent/${message.id}/done`, as, outcome);
const answer = (steps, words = "Done") =>
  `<reply>${words}</reply><operations>${JSON.stringify(steps)}</operations>`;
const formula = (B1) => [{ do: "setCells", sheet: "Costs", cells: { B1 } }];
const promptOf = (request) => request.messages.at(-1).content;

test("steps that the editor refuses go back to the agent once, with the file as it is", async () => {
  const id = await create("sheet");
  model.answers = [
    answer([{ do: "setCells", sheet: "Cost", cells: { A1: "x" } }], "First"),
    answer([{ do: "setCells", sheet: "Costs", cells: { A1: "x" } }], "Second"),
  ];
  const first = await ask(id, "Write x");
  await report(id, first, {
    result: 'There is no sheet "Cost"',
    failed: true,
    content: "Sheet Costs, A1 = 5",
  });
  const [question, refused, second] = await chat(id);
  assert.equal(question.text, "Write x");
  assert.deepEqual(
    [refused.applied, refused.corrected, refused.result],
    [false, true, 'There is no sheet "Cost"'],
  );
  assert.equal(second.text, "Second");
  assert.equal(second.operations[0].sheet, "Costs");
  const prompt = JSON.stringify(promptOf(model.requests[1]));
  assert.match(prompt, /could not carry them out: There is no sheet/);
  assert.match(prompt, /Sheet Costs, A1 = 5/);
  assert.doesNotMatch(prompt, /A1 = 1/);

  // The second try fails as well, and that is the end of it.
  await report(id, second, { result: "No", failed: true, content: "A1 = 5" });
  const last = (await chat(id)).at(-1);
  assert.deepEqual([last.applied, last.corrected], [false, undefined]);
  assert.equal(model.requests.length, 2);
});

test("a formula that comes to a mistake is put right, and other results are not", async () => {
  const id = await create("sheet");
  model.answers = [
    answer(formula("=A1/A2")),
    answer(formula('=IFERROR(A1/A2,"")'), "Now it is empty without a number."),
    answer(formula("=A1")),
  ];
  const first = await ask(id, "Divide them");
  const result = "Costs!B1 shows #DIV/0!, with =A1/A2\nFilled in a cell.";
  await report(id, first, { result, content: "B1 = #DIV/0!" });
  const [, wrong, right] = await chat(id);
  assert.deepEqual([wrong.applied, wrong.corrected], [true, true]);
  assert.match(right.text, /empty/);
  assert.match(
    JSON.stringify(promptOf(model.requests[1])),
    /They are done.*shows #DIV\/0!/s,
  );
  await report(id, right, { result: "Filled in a cell.", content: "B1 = " });

  const fine = await ask(id, "And now?");
  await report(id, fine, { result: "Now B1 = 1.", content: "B1 = 1" });
  assert.equal((await chat(id)).at(-1).applied, true);
  assert.equal(model.requests.length, 3);
});

test("the agent does not try again when nobody can say what is in the file, or later", async () => {
  const id = await create("sheet");
  const failed = { result: "No", failed: true };
  model.answers = [answer(formula("=A1")), answer(formula("=A2"))];
  // The editor was closed in the middle of it.
  await report(id, await ask(id, "One"), failed);
  assert.equal((await chat(id)).length, 2);
  // They went on to something else.
  const [, old] = await chat(id);
  const newer = await ask(id, "Two");
  await report(id, old, { ...failed, content: "A1 = 1" });
  assert.equal((await chat(id)).length, 4);
  // The same is said twice, by a window that did not hear the answer.
  await report(id, newer, { result: "Done", content: "A1 = 1" });
  await report(id, newer, { ...failed, content: "A1 = 1" });
  assert.equal((await chat(id)).length, 4);
  assert.equal(model.requests.length, 2);
});

test("someone who may not edit any more starts no second try", async () => {
  const id = await create("sheet", { access: "private" });
  const share = (role) =>
    done("POST", `/${id}/people`, "ana", { people: { ben: role } });
  await share("editor");
  model.answers = [answer(formula("=A1")), answer(formula("=A2"))];
  const steps = await ask(id, "Add it", {}, "ben");
  await share("viewer");
  const said = { result: "No", failed: true, content: "A1 = 1" };
  assert.equal((await report(id, steps, said, "ben")).status, 403);
  assert.equal((await chat(id, "ben")).length, 2);
  assert.equal(model.requests.length, 1);
});

test("in a document the button makes every step a suggestion, also in a second try", async () => {
  const id = await create("document");
  const rewrite = (text) => ({ do: "rewrite", paragraph: 1, text });
  model.answers = [
    // Would count at once, so it is told to leave that out.
    answer([rewrite("Hi"), { do: "setPage", landscape: true }]),
    answer([rewrite("Hi")]),
    answer([rewrite("Hello")]),
    answer([rewrite("Hey"), { do: "setPage", landscape: true }]),
  ];
  const first = await ask(id, "Better", { suggest: true });
  const suggest = { do: "suggest" };
  assert.deepEqual(first.operations, [rewrite("Hi"), suggest]);
  assert.match(
    promptOf(model.requests[1]),
    /this "setPage" cannot be a suggestion/,
  );
  const guide = JSON.stringify(model.requests[0].system);
  assert.match(guide, /accept or reject one by one/);
  assert.match(guide, /rewrite/);
  assert.doesNotMatch(guide, /setPage|settleSuggestions/);

  await report(id, first, { result: "No", failed: true, content: "[1] Ho" });
  const second = (await chat(id)).at(-1);
  assert.deepEqual(second.operations, [rewrite("Hello"), suggest]);

  // Without the button the steps are what the agent wrote.
  await report(id, second, { result: "Rewrote it" });
  const plain = await ask(id, "Turn it as well");
  assert.deepEqual(plain.operations.at(-1), { do: "setPage", landscape: true });
  assert.equal(plain.operations.length, 2);
});

test("a spreadsheet has no suggestions, whatever a browser asks for", async () => {
  const id = await create("sheet");
  model.answers = [answer(formula("=A1"))];
  const { operations } = await ask(id, "Add it", { suggest: true });
  assert.deepEqual(operations, formula("=A1"));
});
