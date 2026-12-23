import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { keepingWritten } from "../editors/page/sync/rescue";

const LONG = "This is what I wrote on the train, for more than an hour.";

const element = (name: string, ...inside: (Y.XmlElement | Y.XmlText)[]) => {
  const el = new Y.XmlElement(name);
  el.insert(0, inside);
  return el;
};
const paragraph = (text: string) => element("paragraph", new Y.XmlText(text));
const pageOf = (doc: Y.Doc) => doc.getXmlFragment("default");
const textOf = (doc: Y.Doc) =>
  pageOf(doc)
    .toString()
    .replace(/<\/?(\w+)>/g, (tag, name) =>
      name === "paragraph" ? (tag[1] === "/" ? "|" : "") : tag,
    );

/** The same page here and in HQ, and what both people did to it apart from each other. */
function apart(
  blocks: Y.XmlElement[],
  mine: (page: Y.XmlFragment) => void,
  theirs: (page: Y.XmlFragment) => void,
) {
  const here = new Y.Doc();
  pageOf(here).insert(0, blocks);
  const hq = new Y.Doc();
  Y.applyUpdate(hq, Y.encodeStateAsUpdate(here));
  mine(pageOf(here));
  theirs(pageOf(hq));
  const known = Y.encodeStateVector(hq);
  keepingWritten(here, Y.decodeStateVector(known), () =>
    Y.applyUpdate(here, Y.encodeStateAsUpdate(hq)),
  );
  // And back, as the next request does.
  Y.applyUpdate(hq, Y.encodeStateAsUpdate(here, known));
  expect(textOf(hq)).toBe(textOf(here));
  return textOf(here);
}
const textIn = (parent: Y.XmlFragment, ...path: number[]) =>
  path
    .reduce<Y.XmlFragment>((p, i) => p.get(i) as Y.XmlElement, parent)
    .get(0) as Y.XmlText;

describe("what someone wrote while others deleted the part it is in", () => {
  it("is back where it was", () => {
    const page = apart(
      ["one ", "two ", "three "].map(paragraph),
      (p) => textIn(p, 1).insert(4, LONG),
      (p) => {
        p.delete(1, 1);
        p.insert(0, [paragraph("new ")]);
      },
    );
    expect(page).toBe(`new |one |two ${LONG}|three |`);
  });

  it("stays away when it was a few letters", () => {
    const page = apart(
      ["one", "two"].map(paragraph),
      (p) => textIn(p, 1).insert(3, " more"),
      (p) => p.delete(1, 1),
    );
    expect(page).toBe("one|");
  });

  it("does not bring back what they only looked at", () => {
    const page = apart(
      ["one", LONG].map(paragraph),
      (p) => textIn(p, 0).insert(3, LONG),
      (p) => p.delete(1, 1),
    );
    expect(page).toBe(`one${LONG}|`);
  });

  it("is back in the list it was in", () => {
    const item = (text: string) => element("listItem", paragraph(text));
    const page = apart(
      [element("bulletList", item("one"), item("two"), item("three"))],
      (p) => textIn(p, 0, 1, 0).insert(3, LONG),
      (p) => (p.get(0) as Y.XmlElement).delete(1, 1),
    );
    expect(page).toBe(
      `<bulletlist><listitem>one|</listitem><listitem>two${LONG}|</listitem><listitem>three|</listitem></bulletlist>`,
    );
  });

  it("is below the table when its cell is gone", () => {
    const cell = (text: string) => element("tableCell", paragraph(text));
    const page = apart(
      [
        element("table", element("tableRow", cell("a"), cell("b"))),
        paragraph("end"),
      ],
      (p) => textIn(p, 0, 0, 1, 0).insert(1, LONG),
      (p) => ((p.get(0) as Y.XmlElement).get(0) as Y.XmlElement).delete(1, 1),
    );
    expect(page).toBe(
      `<table><tablerow><tablecell>a|</tablecell></tablerow></table>b${LONG}|end|`,
    );
  });

  describe("when it was moved", () => {
    const block = (text: string) => {
      const el = paragraph(text);
      el.setAttribute("blockId", "b1");
      return el;
    };
    /** As the editor moves a paragraph: it is deleted, and made again elsewhere. */
    const toTop = (p: Y.XmlFragment, text = "two") => {
      p.delete(1, 1);
      p.insert(0, [block(text)]);
    };
    const shown = (page: string) => page.replace(/ ?blockId="b1"/g, "*");

    it("goes along, also a few letters", () => {
      const page = apart(
        [paragraph("one"), block("two")],
        (p) => {
          textIn(p, 1).insert(3, " more");
          textIn(p, 1).insert(0, "and ");
        },
        toTop,
      );
      expect(shown(page)).toBe("<paragraph*>and two more|one|");
    });

    it("is there once when another tab brought it back already", () => {
      const page = apart(
        [paragraph("one"), block("two")],
        (p) => textIn(p, 1).insert(3, LONG),
        (p) => toTop(p, `two${LONG}`),
      );
      expect(shown(page)).toBe(`<paragraph*>two${LONG}|one|`);
    });

    it.each([
      ["before it", "some two", "some two more"],
      ["after it", "two and a half", "two more and a half"],
      ["all of it", "one hundred", "one hundred more"],
    ])("goes along when they changed the text %s", (_name, theirs, both) => {
      const page = apart(
        [paragraph("one"), block("two")],
        (p) => textIn(p, 1).insert(3, " more"),
        (p) => toTop(p, theirs),
      );
      expect(shown(page)).toBe(`<paragraph*>${both}|one|`);
    });

    // Going back to a version does that, from when nothing was in it yet.
    it("goes along when there is no text in it any more", () => {
      const page = apart(
        [paragraph("one"), block("two")],
        (p) => textIn(p, 1).insert(3, " more"),
        (p) => {
          p.delete(1, 1);
          const empty = element("paragraph");
          empty.setAttribute("blockId", "b1");
          p.insert(0, [empty]);
        },
      );
      expect(shown(page)).toBe("<paragraph*> more|one|");
    });

    it("is beside it when they made something else of it", () => {
      const page = apart(
        [paragraph("one"), block("two")],
        (p) => textIn(p, 1).insert(3, LONG),
        (p) => {
          p.delete(1, 1);
          const line = element(
            "paragraph",
            new Y.XmlText("t"),
            element("br"),
            new Y.XmlText("wo"),
          );
          line.setAttribute("blockId", "b1");
          p.insert(0, [line]);
        },
      );
      expect(shown(page)).toMatch(
        /^<paragraph\*>t<br><\/br>wo\|<paragraph blockId="[^"]+">two.*\|one\|$/,
      );
      expect(page).toContain(LONG);
    });
  });
});
