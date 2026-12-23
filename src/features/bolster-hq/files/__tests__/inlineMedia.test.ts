import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileApi } from "../api";
import * as web from "../editors/page/features/inline/common/web";
import { mediaState } from "../editors/page/features/media/state";
import { newUndoStep } from "../editors/page/features/blocks/keys/step";
import { fileActions, useFiles } from "../useFiles";
import { type } from "./blocksPage";
import { fileWith } from "./driveFiles";
import { goTo, openForTwo, openWith, paste } from "./inlinePage";

/* Files and websites arrive some time after they were put in a page, and others go on
   writing in it meanwhile. */

/** Uploads that are done when the test says so. */
const sent: { name: string; done: () => void; fail: () => void }[] = [];
let open: Editor[] = [];
beforeEach(() => {
  sent.length = 0;
  useFiles.setState({ files: {}, loaded: true });
  vi.spyOn(fileApi, "upload").mockImplementation(
    (data) =>
      new Promise((resolve, reject) => {
        const { name } = data as File;
        const [id, ext] = name.split(".");
        const kind = ext === "png" ? "image" : "pdf";
        sent.push({
          name,
          done: () => resolve(fileWith({ id, kind, ext, title: id })),
          fail: () => reject(new Error("The HQ server could not be reached")),
        });
      }),
  );
});
afterEach(() => {
  for (const editor of open) editor.destroy();
  open = [];
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const settle = () => new Promise((done) => setTimeout(done));
const file = (name: string) =>
  new File(["x"], name, {
    type: name.endsWith("png") ? "image/png" : "application/pdf",
  });
const finish = async (name: string, how: "done" | "fail" = "done") => {
  sent.findLast((upload) => upload.name === name)?.[how]();
  await settle();
};
/** The page as its words and the ids of the files in it. */
const inPage = (editor: Editor) => {
  const found: string[] = [];
  editor.state.doc.forEach((node) => {
    const { src, id, url } = node.attrs;
    found.push(
      src?.replace("hq-file:", "#") ??
        url ??
        (id ? `#${id}` : node.textContent),
    );
  });
  return found;
};
const page = (markdown: string) => {
  const editor = openWith(markdown);
  open.push(editor);
  return editor;
};

describe("files put in a page", () => {
  it("are not replaced by what is typed while one is selected", () => {
    const editor = page("First");
    editor.commands.insertContentAt(0, {
      type: "image",
      attrs: { src: "hq-file:a" },
    });
    editor.commands.setNodeSelection(0);
    type(editor, "hello");
    expect(inPage(editor).slice(0, 3)).toEqual(["#a", "hello", "First"]);
  });

  it("keep their order, whichever is there first, with a line to write on after", async () => {
    const editor = page("First\n\nLast");
    goTo(editor, "First");
    paste(editor, {}, ["a.png", "b.pdf", "c.png"].map(file));
    await settle();
    // Nothing is saved with the page before the file is there.
    expect(inPage(editor)).toEqual(["First", "Last"]);
    await finish("c.png");
    await finish("a.png");
    await finish("b.pdf");
    expect(inPage(editor)).toEqual(["First", "#a", "#b", "#c", "Last"]);
  });

  it("take the place of an empty line and leave one below", async () => {
    const editor = page("");
    paste(editor, {}, [file("a.png"), file("b.png")]);
    await settle();
    await finish("a.png");
    await finish("b.png");
    expect(inPage(editor)).toEqual(["#a", "#b", ""]);
  });

  it("land where they were put while someone else writes above them", async () => {
    const both = openForTwo("First\n\nLast");
    open.push(both.me, both.them);
    goTo(both.me, "First");
    paste(both.me, {}, [file("a.png")]);
    await settle();
    both.them.commands.insertContentAt(0, {
      type: "paragraph",
      content: [{ type: "text", text: "New" }],
    });
    goTo(both.them, "First");
    type(both.them, "The ");
    await finish("a.png");
    expect(inPage(both.them)).toEqual(["New", "The First", "#a", "Last"]);
    expect(inPage(both.me)).toEqual(inPage(both.them));
  });

  it("can be sent again after a failure, without holding up the others", async () => {
    const editor = page("First");
    paste(editor, {}, [file("a.png"), file("b.png")]);
    await settle();
    await finish("a.png", "fail");
    await finish("b.png");
    expect(inPage(editor)).toEqual(["First", "#b", ""]);
    const again = [...editor.view.dom.querySelectorAll("button")].find(
      (button) => /again/i.test(button.textContent ?? ""),
    );
    expect(editor.view.dom.textContent).toContain("could not be reached");
    again?.click();
    await settle();
    await finish("a.png");
    expect(inPage(editor)).toEqual(["First", "#a", "#b", ""]);
  });

  it("are not taken from Excel, which adds a picture of its cells", async () => {
    const editor = page("");
    const cells = "<table><tr><td>a</td><td>b</td></tr></table>";
    paste(editor, { "text/plain": "a\tb", "text/html": cells }, [
      file("a.png"),
    ]);
    await settle();
    expect(sent).toEqual([]);
    expect(editor.state.doc.child(0).type.name).toBe("table");
  });
});

describe("a file shown in the page", () => {
  it("goes on playing while someone gives it another name", () => {
    const video = fileWith({ id: "v", kind: "video", title: "Clip" });
    fileActions.put(video);
    const editor = page("");
    editor.commands.insertContentAt(0, {
      type: "fileBlock",
      attrs: { id: "v", view: "preview" },
    });
    const { dom } = editor.view;
    const player = dom.querySelector(".b-file-preview");
    fileActions.put({ ...video, title: "Launch" });
    expect(dom.querySelector(".b-file-line-name")?.textContent).toBe("Launch");
    expect(dom.querySelector(".b-file-preview")).toBe(player);
    fileActions.put({ ...video, title: "Launch", versionId: "2", rev: 2 });
    expect(dom.querySelector(".b-file-preview")).not.toBe(player);
  });

  it("gets a size when an edge is dragged, and none from a click", () => {
    const editor = page("");
    editor.commands.insertContentAt(0, {
      type: "image",
      attrs: { src: "hq-file:a" },
    });
    const edge = editor.view.dom.querySelector<HTMLElement>(".b-resize-edge");
    if (!edge) throw new Error("No edge");
    edge.setPointerCapture = () => {};
    const width = () => editor.state.doc.child(0).attrs.width;
    const at = (type: string, clientX: number) =>
      edge.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
    at("pointerdown", 100);
    at("pointermove", 101);
    at("pointerup", 101);
    expect(width()).toBeNull();
    at("pointerdown", 100);
    at("pointermove", 60);
    at("pointerup", 60);
    expect(width()).not.toBeNull();
  });
});

describe("two people at one picture or formula", () => {
  const twoWith = (block: object) => {
    const both = openForTwo("Last");
    open.push(both.me, both.them);
    both.me.commands.insertContentAt(0, block);
    return both;
  };
  const captionOf = (editor: Editor) => {
    const field =
      editor.view.dom.querySelector<HTMLTextAreaElement>(".b-caption");
    if (!field) throw new Error("No caption");
    return field;
  };
  const write = (field: HTMLTextAreaElement, words: string) => {
    field.focus();
    field.value = words;
    field.dispatchEvent(new Event("input"));
  };
  const picture = (title: string) => ({
    type: "image",
    attrs: { src: "hq-file:a", title },
  });

  it("puts together what both write below a picture", () => {
    const { me, them } = twoWith(picture("A door"));
    write(captionOf(me), "A red door");
    // The other one's field is not open, so this is what they saved.
    them.commands.setNodeSelection(0);
    them.commands.updateAttributes("image", { title: "A door in May" });
    captionOf(me).blur();
    expect(them.state.doc.child(0).attrs.title).toBe("A red door in May");
    expect(captionOf(me).value).toBe("A red door in May");
  });

  it("writes nothing for who only had the caret there", () => {
    const { me, them } = twoWith(picture("A door"));
    captionOf(me).focus();
    them.commands.setNodeSelection(0);
    them.commands.updateAttributes("image", { title: "A gate" });
    expect(captionOf(me).value).toBe("A gate");
    captionOf(me).blur();
    expect(them.state.doc.child(0).attrs.title).toBe("A gate");
  });

  it("leaves a formula alone that was opened and not changed", () => {
    const { me, them } = twoWith({ type: "blockMath", attrs: { latex: "a" } });
    me.view.dom.querySelector<HTMLElement>(".b-formula")?.click();
    const form = mediaState.get(me).formula;
    them.commands.setNodeSelection(0);
    them.commands.updateAttributes("blockMath", { latex: "b" });
    form?.done("a", false);
    expect(me.state.doc.child(0).attrs.latex).toBe("b");
    form?.done("c", false);
    expect(them.state.doc.child(0).attrs.latex).toBe("c");
    form?.done("", false);
    expect(them.state.doc.child(0).type.name).toBe("paragraph");
  });
});

describe("a bookmark", () => {
  const card: web.WebCard = { title: "Example", description: "", image: null };

  it("is there at once and gets its title when the website answers", async () => {
    let answer = (_: web.WebCard) => {};
    vi.spyOn(web, "readWebCard").mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const editor = page("First");
    editor.commands.putBookmark("https://example.com");
    await settle();
    expect(inPage(editor)).toEqual(["First", "https://example.com", ""]);
    editor.commands.insertContentAt(0, { type: "paragraph" });
    newUndoStep(editor.state);
    answer(card);
    await settle();
    expect(editor.state.doc.child(2).attrs).toMatchObject(card);
  });

  it("stays a plain card when the website does not answer", async () => {
    vi.spyOn(web, "readWebCard").mockRejectedValue(new Error("no"));
    const editor = page("First");
    editor.commands.putBookmark("https://example.com");
    await settle();
    expect(inPage(editor)).toContain("https://example.com");
  });

  it("comes in place of a frame for websites that cannot be shown", async () => {
    vi.spyOn(web, "readWebCard").mockResolvedValue(card);
    const editor = page("");
    editor.commands.putEmbed("https://example.com");
    await settle();
    expect(editor.state.doc.child(0).type.name).toBe("bookmark");
    editor.commands.putEmbed("https://vimeo.com/123456");
    await settle();
    expect(editor.state.doc.child(1).type.name).toBe("embed");
  });
});

it("draws no picture at its own address, which a browser would go to by itself", async () => {
  const drawn = vi.spyOn(Element.prototype, "setAttribute");
  page("![A](https://example.com/a.png)\n\n![B](hq-file:b)");
  await settle();
  const addresses = drawn.mock.calls.filter(([name]) => name === "src");
  expect(addresses).toEqual([]);
});
