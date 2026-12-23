import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  prosemirrorToYXmlFragment,
  updateYFragment,
  initProseMirrorDoc,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { contentOf, FRAGMENT } from "../files/pageMerge.mjs";
import { applySuggestion } from "../files/suggestedOnly.mjs";
import {
  markdownToPage,
  pageSchema,
  pageToMarkdown,
  settle,
} from "../shared/page/format.mjs";
import { startServer } from "./helpers.mjs";

const { marks: M } = pageSchema;
const by = (user) => ({ id: "s1", user });
const page = (markdown) => {
  const doc = new Y.Doc();
  prosemirrorToYXmlFragment(
    pageSchema.nodeFromJSON(markdownToPage(markdown)),
    doc.getXmlFragment(FRAGMENT),
  );
  return doc;
};
/** What a browser sends after `change` has changed the page's structure in it. */
const sent = (doc, change) => {
  const mine = new Y.Doc();
  Y.applyUpdate(mine, Y.encodeStateAsUpdate(doc));
  const known = Y.encodeStateVector(mine);
  const fragment = mine.getXmlFragment(FRAGMENT);
  const { doc: now, meta } = initProseMirrorDoc(fragment, pageSchema);
  const json = structuredClone(JSON.parse(JSON.stringify(now.toJSON())));
  updateYFragment(
    mine,
    fragment,
    pageSchema.nodeFromJSON(change(json) ?? json),
    meta,
  );
  return Y.encodeStateAsUpdate(mine, known);
};
const text = (value, ...marks) => ({
  type: "text",
  text: value,
  ...(marks.length && { marks: marks.map((m) => m.toJSON()) }),
});
const refused = (doc, change, user = "ben") =>
  assert.throws(
    () => applySuggestion(doc, sent(doc, change), user),
    /suggest changes/,
  );

test("a suggestion is taken and leaves the page as it was", () => {
  const doc = page("One two\n\nThree");
  applySuggestion(
    doc,
    sent(doc, (json) => {
      json.content[0].content = [
        text("One "),
        text("two", M.deletion.create(by("ben"))),
        text("2", M.insertion.create(by("ben"))),
      ];
      json.content[1].attrs.suggestion = { kind: "deletion", ...by("ben") };
      json.content.push({
        type: "paragraph",
        attrs: { suggestion: { kind: "insertion", ...by("ben") } },
        content: [text("Four")],
      });
    }),
    "ben",
  );
  const now = contentOf(doc);
  assert.equal(pageToMarkdown(settle(now, false)), "One two\n\nThree");
  assert.equal(pageToMarkdown(settle(now, true)), "One 2\n\nFour");
});

test("anything that is not one's own suggestion is refused", () => {
  const start = () => page("One two\n\nThree");
  refused(start(), (json) => {
    json.content[0].content[0].text = "One 2";
  });
  refused(start(), (json) => {
    json.content.pop();
  });
  refused(start(), (json) => {
    json.content[0].attrs.tint = "red";
  });
  refused(start(), (json) => {
    json.content[0].attrs.blockId = "other";
  });
  // Calling what is there one's own suggestion would take it away.
  refused(start(), (json) => {
    json.content[0].attrs.suggestion = { kind: "insertion", ...by("ben") };
  });
  // In someone else's name.
  refused(start(), (json) => {
    json.content[0].content.push(text("!", M.insertion.create(by("ana"))));
  });
});

test("someone else's suggestion stays until an editor decides", () => {
  const doc = page("One");
  applySuggestion(
    doc,
    sent(doc, (json) => {
      json.content[0].content.push(text(" two", M.insertion.create(by("ana"))));
    }),
    "ana",
  );
  refused(doc, (json) => {
    json.content[0].content.pop();
  });
});

test("an update that hides something in the page's data is refused", () => {
  const doc = page("One");
  const change = (work) => {
    const mine = new Y.Doc();
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(doc));
    const known = Y.encodeStateVector(mine);
    work(mine);
    return Y.encodeStateAsUpdate(mine, known);
  };
  const refuse = (update) =>
    assert.throws(() => {
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
      applySuggestion(copy, update, "ben");
    }, /suggest changes/);
  // Something no page can hold, which every open editor would stop at.
  refuse(
    change((d) =>
      d.getXmlFragment(FRAGMENT).insert(0, [new Y.XmlElement("script")]),
    ),
  );
  refuse(change((d) => d.getMap("elsewhere").set("a", 1)));
  // Something that would only show once another change arrives.
  const mine = new Y.Doc();
  Y.applyUpdate(mine, Y.encodeStateAsUpdate(doc));
  mine.getXmlFragment(FRAGMENT).get(0).get(0).insert(0, "a");
  const known = Y.encodeStateVector(mine);
  mine.getXmlFragment(FRAGMENT).get(0).get(0).insert(1, "b");
  refuse(Y.encodeStateAsUpdate(mine, known));
});

let hq;
before(async () => {
  hq = await startServer();
});
after(() => hq.close());

test("someone who may comment can suggest in a page, and nothing more", async () => {
  const call = (method, path, as, body) =>
    hq.call(method, `/files${path}`, { as, body });
  const { id } = (
    await call("POST", "", "ana", {
      kind: "page",
      markdown: "One two",
      access: "private",
    })
  ).body.file;
  const share = (role) =>
    call("POST", `/${id}/people`, "ana", { people: { ben: role } });
  await share("commenter");
  const known = await call("POST", `/${id}/sync`, "ben", { known: "" });
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Buffer.from(known.body.update, "base64"));
  const send = (change) =>
    call("POST", `/${id}/sync`, "ben", {
      clientId: "ben",
      update: Buffer.from(sent(doc, change)).toString("base64"),
    });
  const change = await send((json) => {
    json.content[0].content[0].text = "Mine now";
  });
  assert.equal(change.status, 403);
  const suggestion = (json) => {
    json.content[0].content.push(text("!", M.insertion.create(by("ben"))));
  };
  assert.equal((await send(suggestion)).status, 200);
  const { markdown } = (await call("GET", `/${id}/markdown`, "ana")).body;
  // Read as if it was accepted, and the change that was refused left no trace.
  assert.equal(markdown, "One two!");
  await share("viewer");
  assert.equal((await send(suggestion)).status, 403);
});
