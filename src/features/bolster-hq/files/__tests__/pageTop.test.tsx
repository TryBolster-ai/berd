import { fireEvent, render, screen } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileApi } from "../api";
import {
  dragTo,
  pictureCover,
  readCover,
} from "../editors/page/header/cover/cover";
import {
  caretAfter,
  mergeText,
} from "../editors/page/features/inline/common/mergeText";
import { PageCover } from "../editors/page/header/cover/PageCover";
import { Title } from "../editors/page/header/title/Title";
import { countWords, lengthText } from "../editors/page/header/words";
import type { HqFile } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { press } from "./blocksPage";
import { byId, fileWith } from "./driveFiles";
import { goTo, openWith, textOf } from "./inlinePage";

/* The top of a page: its name, which is written like the first line, its cover and
   how long it is. */

describe("a name two people change at once", () => {
  it("has what both of them typed", () => {
    expect(mergeText("Road map", "Our Road map", "Road map 2027")).toBe(
      "Our Road map 2027",
    );
    expect(mergeText("Road map", "Road map 2027", "Our Road map")).toBe(
      "Our Road map 2027",
    );
    expect(mergeText("", "Mine", "Mine")).toBe("Mine");
  });

  it("keeps what this person typed when both changed the same words", () => {
    expect(mergeText("Plan", "Budget", "Roadmap")).toBe("Budget");
  });

  it("leaves the caret behind the same letter", () => {
    expect(caretAfter("Road map", "Our Road map", 4)).toBe(8);
    expect(caretAfter("Road map", "Road map 2027", 4)).toBe(4);
    expect(caretAfter("Road map", "Road", 8)).toBe(4);
  });
});

describe("the name above the text", () => {
  let editor: Editor;
  let update: ReturnType<typeof vi.spyOn>;
  const Page = () => {
    const file = useFiles((s) => s.files.p) as HqFile;
    return <Title file={file} readOnly={false} editor={editor} />;
  };
  const name = () =>
    screen.getByRole<HTMLTextAreaElement>("textbox", { name: /name|title/i });
  beforeEach(() => {
    vi.useFakeTimers();
    useFiles.setState({
      files: byId(fileWith({ id: "p", title: "Road map" })),
    });
    update = vi
      .spyOn(fileApi, "update")
      .mockImplementation(async (id, change) =>
        fileWith({ id, title: String((change as { title: string }).title) }),
      );
    editor = openWith("First\n\nSecond");
    render(<Page />);
  });
  afterEach(() => {
    editor.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const rest = () => act(() => vi.advanceTimersByTimeAsync(1_000));

  it("shows everywhere at once and is saved in one go after a rest", async () => {
    fireEvent.change(name(), { target: { value: "Road maps" } });
    fireEvent.change(name(), { target: { value: "Road maps " } });
    expect(useFiles.getState().files.p.title).toBe("Road maps");
    expect(update).not.toHaveBeenCalled();
    await rest();
    expect(update).toHaveBeenCalledOnce();
    // The space they just typed is still there.
    expect(name().value).toBe("Road maps ");
  });

  it("takes in what someone else types meanwhile", async () => {
    fireEvent.change(name(), { target: { value: "Our Road map" } });
    act(() => fileActions.put(fileWith({ id: "p", title: "Road map 2027" })));
    expect(name().value).toBe("Our Road map 2027");
    await rest();
    expect(update).toHaveBeenLastCalledWith("p", {
      title: "Our Road map 2027",
    });
  });

  it("is split into the text with Enter, and joined again with Backspace", async () => {
    name().setSelectionRange(5, 5);
    fireEvent.keyDown(name(), { key: "Enter" });
    expect(name().value).toBe("Road ");
    expect(textOf(editor)).toBe("map\n\nFirst\n\nSecond");
    act(() => press(editor, "Backspace"));
    expect(name().value).toBe("Road map");
    expect(textOf(editor)).toBe("First\n\nSecond");
  });

  it("gets its words back with one undo, whichever way they went", () => {
    name().setSelectionRange(5, 5);
    fireEvent.keyDown(name(), { key: "Enter" });
    act(() => void editor.commands.undo());
    expect(name().value).toBe("Road map");
    expect(textOf(editor)).toBe("First\n\nSecond");
    act(() => void editor.commands.redo());
    expect(name().value).toBe("Road ");
    expect(textOf(editor)).toBe("map\n\nFirst\n\nSecond");

    goTo(editor, "map");
    act(() => press(editor, "Backspace"));
    expect(document.activeElement).toBe(name());
    // The field has the focus now, and the key still takes back what was done last.
    fireEvent.keyDown(name(), { key: "z", metaKey: true });
    expect(name().value).toBe("Road ");
    expect(textOf(editor)).toBe("map\n\nFirst\n\nSecond");
  });

  it("keeps what someone else typed in it when that is undone", async () => {
    name().setSelectionRange(4, 4);
    fireEvent.keyDown(name(), { key: "Enter" });
    await rest();
    act(() => fileActions.put(fileWith({ id: "p", title: "Our Road" })));
    act(() => void editor.commands.undo());
    expect(name().value).toBe("Our Road map");
  });

  it("is above a picture too", () => {
    editor.commands.insertContentAt(0, {
      type: "image",
      attrs: { src: "hq-file:a" },
    });
    editor.commands.setNodeSelection(0);
    act(() => press(editor, "ArrowUp"));
    expect(document.activeElement).toBe(name());
  });

  it("joins only the first line, and only at its start", () => {
    goTo(editor, "Second");
    act(() => press(editor, "Backspace"));
    expect(name().value).toBe("Road map");
  });

  it("puts the lines below the first of several in the text", () => {
    name().setSelectionRange(8, 8);
    fireEvent.paste(name(), {
      clipboardData: { getData: () => " 2027\nIntro\nMore" },
    });
    expect(name().value).toBe("Road map 2027");
    expect(textOf(editor)).toBe("Intro\n\nMore\n\nFirst\n\nSecond");
  });
});

describe("a cover", () => {
  it("is a gradient by name or a picture at a height", () => {
    expect(readCover("gradient:dawn")).toEqual({
      is: "gradient",
      name: "dawn",
    });
    expect(readCover(pictureCover("hq-file:a", 30.4))).toEqual({
      is: "picture",
      src: "hq-file:a",
      y: 30,
    });
    expect(readCover("hq-file:a")).toMatchObject({ y: 50 });
    expect(readCover("hq-file:a?y=900")).toMatchObject({ y: 100 });
  });

  it("is not there for anything else, such as an address on the web", () => {
    for (const cover of [null, "", "https://example.com/a.png", "gradient:x"])
      expect(readCover(cover)).toBeNull();
  });

  it("is moved with the arrows, kept with Enter and left alone with Escape", () => {
    const save = vi
      .spyOn(fileApi, "update")
      .mockImplementation(async (id) => fileWith({ id }));
    fileActions.put(fileWith({ id: "p", cover: pictureCover("hq-file:a") }));
    const Cover = () => {
      const file = useFiles((s) => s.files.p) as HqFile;
      return <PageCover file={file} readOnly={false} />;
    };
    render(<Cover />);
    const move = (...keys: string[]) => {
      fireEvent.click(screen.getByRole("button", { name: "Reposition" }));
      const mover = screen.getByRole("slider");
      // The keys would go to the text otherwise.
      expect(document.activeElement).toBe(mover);
      for (const key of keys) fireEvent.keyDown(mover, { key });
      expect(screen.queryByRole("slider")).toBeNull();
    };
    move("ArrowDown", "Escape");
    expect(save).not.toHaveBeenCalled();
    move("ArrowDown", "Enter");
    expect(readCover(useFiles.getState().files.p.cover)).toMatchObject({
      y: 55,
    });
    vi.restoreAllMocks();
  });

  it("goes with the pointer while it is dragged", () => {
    const sizes = { picture: 600, band: 200 };
    expect(dragTo(50, 40, sizes)).toBe(40);
    expect(dragTo(50, -900, sizes)).toBe(100);
    expect(dragTo(50, 40, { picture: 150, band: 200 })).toBe(50);
  });
});

it("counts the words of a page", () => {
  const editor = openWith("# Two words\n\n- it's three words\n- ---");
  expect(countWords(editor.state.doc)).toBe(5);
  editor.destroy();
  expect(lengthText(1)).toBe("1 word, 1 min read");
  expect(lengthText(1_150)).toMatch(/^1.150 words, 5 min read$/);
  expect(lengthText(0)).toBe("0 words");
});
