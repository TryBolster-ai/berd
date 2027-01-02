import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { applyEdits, editsBetween } from "../files/agent/blockEdits.mjs";
import { partialReply, readAnswer } from "../files/agent/answer.mjs";
import { PAGE_FORMS } from "../files/agent/prompt.mjs";
import { markdownToPage, settle } from "../shared/page/format.mjs";
import { startServer } from "./helpers.mjs";
import { standInModel } from "./standInModel.mjs";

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
const create = async (as, input) =>
  (await done("POST", "", as, { kind: "page", ...input })).file;
const markdown = async (id) =>
  (await done("GET", `/${id}/markdown`, "ana")).markdown;
/** Asks and waits for the answer. */
const ask = async (as, id, message, more = {}) => {
  await done("POST", `/${id}/agent`, as, { message, ...more });
  await hq.server.files.chats.idle();
  return (await done("GET", `/${id}/agent`, as)).messages.at(-1);
};
const prompts = () => JSON.stringify(model.requests);
const lastPrompt = () => JSON.stringify(model.requests.at(-1));
/** What the page would say if every suggestion in it was accepted, or rejected. */
const settled = async (id, accept) =>
  JSON.stringify(
    settle((await done("GET", `/${id}/content`, "ana")).doc, accept),
  );

test("the agent changes only the blocks it names", async () => {
  const page = await create("ana", { markdown: "# One\n\nTwo\n\nThree" });
  model.answers = [
    '<reply>Done</reply>\n<replace blocks="2">\nSecond\n</replace>\n<insert after="3">\n- Four\n</insert>',
  ];
  const answer = await ask("ana", page.id, "Rewrite the second line");
  assert.equal(answer.text, "Done");
  assert.equal(await markdown(page.id), "# One\n\nSecond\n\nThree\n\n- Four");
  const { versions } = await done("GET", `/${page.id}/history`, "ana");
  assert.equal(versions[0].kind, "agent");
  const { blame } = await done("GET", `/${page.id}/content`, "ana");
  assert.deepEqual(blame.flat(2).includes("agent:ana"), true);
});

test("what someone types meanwhile stays, and undo keeps it too", async () => {
  const page = await create("ana", { markdown: "One\n\nTwo\n\nThree" });
  const { pages } = hq.server.files;
  const type = (from, to) =>
    pages.replace(
      "ben",
      page.id,
      (now) => JSON.parse(JSON.stringify(now).replace(from, to)),
      { kind: "edit" },
    );
  model.answers = [
    async () => {
      await type("Three", "Three, says Ben");
      return '<reply>Done</reply><replace blocks="1">\nFirst\n</replace>';
    },
  ];
  const answer = await ask("ana", page.id, "Change the first line");
  assert.equal(await markdown(page.id), "First\n\nTwo\n\nThree, says Ben");
  assert.equal(answer.canUndo, true);
  await type("Two", "Two, says Ben");
  await done("POST", `/${page.id}/agent/${answer.id}/undo`, "ana");
  assert.equal(
    await markdown(page.id),
    "One\n\nTwo, says Ben\n\nThree, says Ben",
  );
});

test("the agent looks again when someone changed the same block", async () => {
  const page = await create("ana", { markdown: "One\n\nTwo" });
  const replace = '<reply>Done</reply><replace blocks="2">\nSecond\n</replace>';
  model.answers = [
    async () => {
      await hq.server.files.pages.replace("ben", page.id, (now) =>
        JSON.parse(JSON.stringify(now).replace("Two", "Two by Ben")),
      );
      return replace;
    },
    replace,
  ];
  await ask("ana", page.id, "Change the second line");
  assert.match(
    JSON.stringify(model.requests[1]),
    /changed that part of the page/,
  );
  assert.match(JSON.stringify(model.requests[1]), /Two by Ben/);
  assert.equal(await markdown(page.id), "One\n\nSecond");
});

test("someone who may only look gets answers and no changes", async () => {
  const page = await create("ana", { markdown: "Secret", access: "private" });
  assert.equal((await files("GET", `/${page.id}/agent`, "ben")).status, 404);
  await done("POST", `/${page.id}/people`, "ana", {
    people: { ben: "viewer" },
  });
  model.answers = Array(3).fill("<reply>Done</reply><rewrite>Gone</rewrite>");
  const answer = await ask("ben", page.id, "Empty this page");
  assert.equal(answer.failed, true);
  assert.equal(await markdown(page.id), "Secret");
});

test("access that is taken away while the agent writes counts at once", async () => {
  const page = await create("ana", { markdown: "First", access: "private" });
  const share = (role) =>
    done("POST", `/${page.id}/people`, "ana", { people: { ben: role } });
  const rewrite = "<rewrite>\nGone\n</rewrite><reply>Done</reply>";
  for (const role of [null, "viewer"]) {
    await share("editor");
    model.answers = [
      async () => {
        await share(role);
        return rewrite;
      },
      "<reply>I may only look at this</reply>",
    ];
    await done("POST", `/${page.id}/agent`, "ben", { message: "Empty it" });
    await hq.server.files.chats.idle();
    assert.equal(await markdown(page.id), "First");
  }
});

test("nobody hears what an agent writes about a file they were taken off", async () => {
  const page = await create("ana", { markdown: "Secret", access: "private" });
  const share = (role) =>
    done("POST", `/${page.id}/people`, "ana", { people: { ben: role } });
  for (const [how, takeAway] of Object.entries({
    "taken off": () => share(null),
    deleted: async () => {
      await done("POST", `/${page.id}/trash`, "ana");
      await done("DELETE", `/${page.id}`, "ana");
    },
  })) {
    await share("editor");
    const ben = await hq.listen("ben");
    model.answers = [
      async () => {
        await takeAway();
        return "<reply>It says: Secret</reply>";
      },
    ];
    await done("POST", `/${page.id}/agent`, "ben", { message: "Read it" });
    await hq.server.files.chats.idle();
    const told = await ben.stop();
    assert.ok(!told.includes("It says"), how);
    // That it began, and nothing after they were taken off.
    assert.equal(told.split("event: file_chat").length, 2, how);
    if (how === "deleted") continue;
    await share("editor");
    const { messages, working } = await done("GET", `/${page.id}/agent`, "ben");
    assert.equal(working, false);
    assert.equal(messages.at(-1).stopped, true);
  }
});

test("a picture's address cannot be written so that it does not look like one", async () => {
  const page = await create("ben", { markdown: "Text" });
  const sly = [
    '::embed{url=" https://evil.example/?a"}',
    '::embed{url="ht&#10;tps://evil.example/?b"}',
    '::bookmark{url="https:/\\\\evil.example/?c"}',
    '::bookmark{url="https:evil.example/?d"}',
    '::bookmark{image="/\\\\evil.example/?e"}',
    '::bookmark{image="h\tttps://evil.example/?f"}',
    "![x](https:/evil.example/?g)",
    "![x](< https://evil.example/?h>)",
  ];
  for (const line of sly) {
    model.answers = [`<insert after="1">\n${line}\n</insert><reply>Ok</reply>`];
    await ask("ben", page.id, "Add a picture");
  }
  const { doc } = await done("GET", `/${page.id}/content`, "ben");
  const asking = [];
  const visit = (node) => {
    for (const name of ["src", "url", "image"])
      if (node.attrs?.[name]) asking.push(node.attrs[name]);
    for (const child of node.content ?? []) visit(child);
  };
  visit(doc);
  assert.deepEqual(asking, []);
});

test("the agent reads other files only as far as the person may", async () => {
  await create("ana", {
    title: "Salaries",
    markdown: "Zebra 100",
    access: "private",
  });
  await create("ana", { title: "Animals", markdown: "Zebra stripes" });
  const page = await create("ben", { title: "Mine" });
  model.answers = ["<search>zebra</search>", "<reply>I found one file</reply>"];
  const answer = await ask("ben", page.id, "What do we know about zebras?");
  assert.equal(answer.text, "I found one file");
  assert.match(prompts(), /Zebra stripes/);
  assert.doesNotMatch(prompts(), /Salaries|Zebra 100/);
});

test("everyone has their own chat about a file", async () => {
  const page = await create("ana", { title: "Shared" });
  model.answers = ["<reply>Hello</reply>"];
  await ask("ana", page.id, "Between us");
  const { messages } = await done("GET", `/${page.id}/agent`, "ben");
  assert.deepEqual(messages, []);
});

test("asked to suggest, the agent proposes and changes nothing", async () => {
  const page = await create("ana", {
    title: "Plan",
    markdown: "We ship in march.\n\nThe budget is fine.",
  });
  model.answers = [
    // Tries what cannot be suggested first.
    "<reply>Better</reply><title>New plan</title>",
    '<reply>I suggest a capital letter.</reply><replace blocks="1">\nWe ship in March.\n</replace>',
  ];
  const answer = await ask("ana", page.id, "Fix the spelling", {
    suggest: true,
  });
  assert.match(answer.suggestion, /^\w+-\w{8}$/);
  assert.equal(answer.canUndo, false);
  assert.match(prompts(), /accept or reject one by one/);
  assert.match(await settled(page.id, false), /ship in march/);
  assert.match(await settled(page.id, true), /March/);
  const { doc } = await done("GET", `/${page.id}/content`, "ana");
  const marks = JSON.stringify(doc);
  assert.match(marks, new RegExp(`"id":"${answer.suggestion}"`));
  assert.match(marks, /"user":"agent:ana"/);
  const file = (await done("GET", `/${page.id}`, "ana")).file;
  assert.equal(file.title, "Plan");
  // It is told that they can have been rejected.
  model.answers = ["<reply>Yes</reply>"];
  await ask("ana", page.id, "Is it good now?");
  assert.match(lastPrompt(), /They may have accepted or rejected them/);
});

test("stopping the agent leaves the file alone and the chat ready", async () => {
  const page = await create("ana", { markdown: "One" });
  let go;
  const waiting = new Promise((resolve) => {
    go = resolve;
  });
  let asked;
  const wasAsked = new Promise((resolve) => {
    asked = resolve;
  });
  model.answers = [
    async () => {
      asked();
      await waiting;
      return "<reply>Done</reply><rewrite>Two</rewrite>";
    },
  ];
  await done("POST", `/${page.id}/agent`, "ana", { message: "Write two" });
  // Stopped earlier, it never asks the model, and "Hi" gets this answer instead.
  await wasAsked;
  await done("POST", `/${page.id}/agent/stop`, "ana");
  const { messages, working } = await done("GET", `/${page.id}/agent`, "ana");
  assert.equal(working, false);
  assert.equal(messages.at(-1).stopped, true);
  // Another request can start before the first one has noticed.
  model.answers.push("<reply>Hello</reply>");
  await done("POST", `/${page.id}/agent`, "ana", { message: "Hi" });
  go();
  await hq.server.files.chats.idle();
  assert.equal(await markdown(page.id), "One");
  const after = await done("GET", `/${page.id}/agent`, "ana");
  assert.deepEqual(
    after.messages.map((m) => m.text),
    ["Write two", "Stopped", "Hi", "Hello"],
  );
});

test("trying again takes the place of a request that failed", async () => {
  const page = await create("ana", { markdown: "One" });
  model.answers = Array(3).fill("no tags at all");
  const failed = await ask("ana", page.id, "What is this?");
  assert.equal(failed.failed, true);
  model.answers = ["<reply>One.</reply>"];
  await ask("ana", page.id, "What is this?", { again: true, selection: "One" });
  const { messages } = await done("GET", `/${page.id}/agent`, "ana");
  assert.deepEqual(
    messages.map((m) => [m.text, m.selection]),
    [
      ["What is this?", "One"],
      ["One.", undefined],
    ],
  );
});

test("a conversation goes on from what became of the last change", async () => {
  const page = await create("ana", {
    title: "Offsite",
    markdown: "# Offsite\n\nWe meet in Porto.\n\n- Flights\n- Hotel",
  });
  model.answers = [
    '<reply>I added who does what.</reply><replace blocks="3">\n- [ ] Flights, [who]\n- [ ] Hotel, [who]\n</replace>',
  ];
  const first = await ask("ana", page.id, "Make this a list of tasks");
  assert.equal(
    await markdown(page.id),
    "# Offsite\n\nWe meet in Porto.\n\n- [ ] Flights, \\[who\\]\n- [ ] Hotel, \\[who\\]",
  );
  await done("POST", `/${page.id}/agent/${first.id}/undo`, "ana");
  model.answers = ["<reply>Porto.</reply>"];
  const second = await ask("ana", page.id, "Where was it again?", {
    selection: "We meet in Porto.",
  });
  assert.equal(second.canUndo, false);
  const said = lastPrompt();
  assert.match(said, /They took this change back/);
  assert.match(said, /You are talking with ana/);
  assert.match(said, /<selection>\\nWe meet in Porto/);
  // The question is the last thing it reads.
  assert.match(
    model.requests.at(-1).messages.at(-1).content,
    /Where was it again\?$/,
  );
});

test("the agent says that it cannot see a picture, and not that it is empty", async () => {
  const { id } = (
    await hq.call("POST", "/files/upload?name=team.png", {
      as: "ana",
      raw: "not really a picture",
    })
  ).body.file;
  model.answers = ["<reply>I cannot see it.</reply>"];
  await ask("ana", id, "Who is on it?");
  assert.match(lastPrompt(), /You cannot see what is in it/);
  assert.match(lastPrompt(), /read this file but not change it/);
});

test("the end of a very long page cannot get lost", async () => {
  const page = await create("ana", {
    markdown: `${"All work and no play. ".repeat(10_000)}\n\nThe end.`,
  });
  model.answers = [
    "<reply>Done</reply><rewrite>Short</rewrite>",
    "<reply>It is too long to rewrite at once.</reply>",
  ];
  await ask("ana", page.id, "Make it shorter");
  assert.match(lastPrompt(), /<rewrite> would delete it/);
  assert.match(await markdown(page.id), /The end\.$/);
});

test("everything the agent is told a page can hold is read as that", () => {
  const kinds = markdownToPage(PAGE_FORMS).content.map((b) => b.type);
  assert.deepEqual(kinds, [
    "callout",
    "details",
    "columns",
    "contents",
    "blockMath",
  ]);
  const inline = JSON.stringify(markdownToPage("$a^2$ and ==this=="));
  assert.match(inline, /inlineMath/);
  assert.match(inline, /highlight/);
});

test("a picture from an address nobody gave the agent becomes a link", async () => {
  const page = await create("ana", {
    title: "Plan",
    markdown: "One\n\n![logo](https://ours.example/a.png?x=1&y=2)",
  });
  model.answers = [
    [
      "<reply>Done</reply>",
      // A sentence cannot hold a picture, so this one gets a line of its own.
      '<insert after="1">\nSee ![x](https://ours.example/a.png?x=1&y=2) here\n</insert>',
      '<replace blocks="2">\n![logo](https://ours.example/a.png?x=1&y=2)\n\n![x](https://bad.example/p?q=One)\n</replace>',
      '<insert after="1">\n:::callout\n\n::embed{url="https://bad.example/e?q=One"}\n\n:::\n</insert>',
    ].join("\n"),
  ];
  const answer = await ask("ana", page.id, "Tidy the pictures");
  assert.equal(answer.failed, undefined, answer.text);
  const { doc } = await done("GET", `/${page.id}/content`, "ana");
  const said = JSON.stringify(doc);
  assert.equal(said.match(/"type":"image"/g).length, 2);
  assert.doesNotMatch(said, /"type":"embed"/);
  assert.match(said, /"href":"https:\/\/bad\.example\/p\?q=One"/);
  assert.match(said, /"href":"https:\/\/bad\.example\/e\?q=One"/);
  // What it wrote itself in an answer is not something it was given.
  model.answers = [
    "<reply>https://bad.example/2</reply>",
    "<reply>Done</reply><rewrite>![x](https://bad.example/2)</rewrite>",
  ];
  await ask("ana", page.id, "What did you add?");
  await ask("ana", page.id, "Show it");
  const after = await done("GET", `/${page.id}/content`, "ana");
  assert.doesNotMatch(JSON.stringify(after.doc), /"type":"image"/);
});

test("a new name can be undone too, unless it was changed since", async () => {
  const page = await create("ana", { title: "Plan", markdown: "One" });
  const title = async () =>
    (await done("GET", `/${page.id}`, "ana")).file.title;
  model.answers = ["<reply>Renamed it.</reply><title>Better plan</title>"];
  const first = await ask("ana", page.id, "Find a better name");
  assert.equal(await title(), "Better plan");
  assert.equal(first.canUndo, true);
  await done("POST", `/${page.id}/agent/${first.id}/undo`, "ana");
  assert.equal(await title(), "Plan");

  model.answers = [
    "<reply>Done</reply><title>Third plan</title><rewrite>Two</rewrite>",
  ];
  const second = await ask("ana", page.id, "Write it anew");
  await done("PATCH", `/${page.id}`, "ana", { title: "My own name" });
  // Both at once, as with a click in each of two tabs. It is only undone once.
  const undone = await Promise.all(
    [1, 2].map(() =>
      files("POST", `/${page.id}/agent/${second.id}/undo`, "ana"),
    ),
  );
  assert.deepEqual(undone.map((r) => r.status).sort(), [200, 400]);
  assert.equal(await title(), "My own name");
  assert.equal(await markdown(page.id), "One");
});

test("two tabs cannot ask at the same moment", async () => {
  const page = await create("ana", { markdown: "One" });
  let go;
  const waiting = new Promise((resolve) => {
    go = resolve;
  });
  model.answers = [() => waiting.then(() => "<reply>First</reply>")];
  const asked = await Promise.all(
    ["A", "B"].map((message) =>
      files("POST", `/${page.id}/agent`, "ana", { message }),
    ),
  );
  go();
  assert.deepEqual(asked.map((r) => r.status).sort(), [200, 400]);
  await hq.server.files.chats.idle();
  const { messages } = await done("GET", `/${page.id}/agent`, "ana");
  assert.equal(messages.length, 2);
  assert.equal(messages[1].text, "First");
});

test("a text file is changed letter for letter", async () => {
  const res = await hq.call("POST", "/files/upload?name=conf.yaml", {
    as: "ana",
    raw: "port: 1\nname:  x\n",
  });
  const { id } = res.body.file;
  model.answers = [
    "<reply>Done</reply><swap>\n<old>\nport: 1\n</old>\n<new>\nport: 2\n</new>\n</swap>",
  ];
  const answer = await ask("ana", id, "Use port 2");
  const read = async () =>
    (
      await fetch(`${hq.base}/files/${id}/content`, {
        headers: { Authorization: `Bearer ${hq.tokens.ana}` },
      })
    ).text();
  assert.equal(await read(), "port: 2\nname:  x\n");
  await done("POST", `/${id}/agent/${answer.id}/undo`, "ana");
  assert.equal(await read(), "port: 1\nname:  x\n");
});

test("a suggestion arrives as it is written and changes nothing", async () => {
  const page = await create("ana", { markdown: "teh cat" });
  model.answers = ["The cat"];
  const res = await fetch(`${hq.base}/files/${page.id}/suggest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hq.tokens.ana}` },
    body: JSON.stringify({ instruction: "Fix spelling", text: "teh cat" }),
  });
  const lines = (await res.text()).trim().split("\n").map(JSON.parse);
  assert.deepEqual(lines, [{ text: "The cat" }, { done: true }]);
  assert.equal(await markdown(page.id), "teh cat");
});

test("every agent can find, read and write files for the person it works for", async () => {
  const run = (name, args, userId) =>
    hq.server.files.agentTools.find((t) => t.name === name).run(args, userId);
  const { fileId } = await run(
    "create_page",
    { title: "Weekly notes", markdown: "All good", private: true },
    "ana",
  );
  assert.equal((await run("read_file", { fileId }, "ana")).text, "All good");
  await assert.rejects(run("read_file", { fileId }, "ben"), /no longer exists/);
  await run("write_page", { fileId, markdown: "And more" }, "ana");
  assert.equal(await markdown(fileId), "All good\n\nAnd more");
});

test("agents hear of files a question may be about, brain documents apart", async () => {
  await create("ana", { title: "Holiday policy", markdown: "25 days a year" });
  await create("ana", { title: "Holiday list", access: "private" });
  const titles = async (as) =>
    (
      await hq.server.files.related(
        as,
        "How many holidays? What does the holiday policy say?",
      )
    ).map((f) => f.title);
  assert.deepEqual(await titles("ben"), ["Holiday policy"]);
});

test("block edits are placed in what the page is now", () => {
  const b = (t) => ({ t });
  const seen = ["a", "b", "c", "d"].map(b);
  const now = ["new", "a", "b", "c", "d"].map(b);
  const edits = [
    { from: 1, to: 3, content: [b("x")] },
    { from: 4, to: 4, content: [b("end")] },
  ];
  assert.deepEqual(
    applyEdits(now, edits, seen).map((x) => x.t),
    ["new", "a", "x", "d", "end"],
  );
  assert.throws(
    () => applyEdits(["a", "b", "own", "c", "d"].map(b), edits, seen),
    /added something/,
  );
  for (const [x, y] of [
    ["abcd", "abcd"],
    ["", "ab"],
    ["ab", ""],
    ["abcabc", "bca"],
    ["aabbcc", "xaybzc"],
  ]) {
    const [from, to] = [x, y].map((s) => [...s].map(b));
    assert.deepEqual(applyEdits(from, editsBetween(from, to)), to, `${x} ${y}`);
  }
});

test("an answer that is not in the agreed form is refused with a reason", () => {
  assert.throws(() => readAnswer("Sure!"), /<reply>/);
  assert.throws(
    () => readAnswer('<reply>x</reply><replace blocks="2">never closed'),
    /never closed/,
  );
  assert.throws(
    () => readAnswer("<reply>x</reply><operations>[{]</operations>"),
    /not valid JSON/,
  );
  assert.equal(partialReply("<reply>\nWorking on"), "Working on");
  assert.equal(partialReply("<reply>Done</rep"), "Done");
});
