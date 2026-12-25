import { describe, expect, it } from "vitest";
import {
  extractToolResultDiffs,
  extractToolResultImages,
  extractToolResultText,
  extractToolStructuredContent,
} from "../acpToolCallContent";

describe("the result of a tool that changed files", () => {
  const text = (value: string) => ({
    type: "content",
    content: { type: "text", text: value },
  });
  const change = text("--- /work/a.ts\none\n+++ /work/a.ts\ntwo");

  it("is a diff and no wall of text", () => {
    const update = { content: [change], rawOutput: { ok: true } };
    expect(extractToolResultText(update)).toBe("");
    expect(extractToolResultDiffs(update)).toEqual([
      { path: "/work/a.ts", oldText: "one", newText: "two" },
    ]);
  });

  it("keeps what the tool said besides", () => {
    expect(extractToolResultText({ content: [change, text("Done.")] })).toBe(
      "Done.",
    );
  });

  it("leaves every other result as it was", () => {
    const update = { content: [text("On branch main")] };
    expect(extractToolResultText(update)).toBe("On branch main");
    expect(extractToolResultDiffs(update)).toEqual([]);
    expect(extractToolResultText({ rawOutput: { a: 1 } })).toBe('{"a":1}');
    expect(extractToolResultDiffs({ content: null })).toEqual([]);
  });
});

describe("extractToolResultImages", () => {
  it("returns [] when there is no content", () => {
    expect(extractToolResultImages({})).toEqual([]);
    expect(extractToolResultImages({ content: null })).toEqual([]);
    expect(extractToolResultImages({ content: [] })).toEqual([]);
  });

  it("ignores text-only tool results", () => {
    expect(
      extractToolResultImages({
        content: [{ type: "content", content: { type: "text", text: "hi" } }],
      }),
    ).toEqual([]);
  });

  it("extracts a base64 image block from a tool result", () => {
    expect(
      extractToolResultImages({
        content: [
          {
            type: "content",
            content: {
              type: "image",
              data: "iVBORw0KGgo=",
              mimeType: "image/png",
            },
          },
        ],
      }),
    ).toEqual([{ type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" }]);
  });

  it("preserves uri and annotations when present and extracts multiple images", () => {
    expect(
      extractToolResultImages({
        content: [
          { type: "content", content: { type: "text", text: "here:" } },
          {
            type: "content",
            content: {
              type: "image",
              data: "AAAA",
              mimeType: "image/png",
              uri: "file:///tmp/a.png",
              annotations: { audience: ["user"] },
            },
          },
          {
            type: "content",
            content: { type: "image", data: "BBBB", mimeType: "image/jpeg" },
          },
        ],
      }),
    ).toEqual([
      {
        type: "image",
        data: "AAAA",
        mimeType: "image/png",
        uri: "file:///tmp/a.png",
        annotations: { audience: ["user"] },
      },
      { type: "image", data: "BBBB", mimeType: "image/jpeg" },
    ]);
  });
});

describe("extractToolStructuredContent", () => {
  it.each([
    [{ restaurants: [{ name: "Coffee Shop" }] }, "object"],
    ["complete", "string"],
    [42, "number"],
    [false, "boolean"],
    [null, "null"],
  ])("preserves %s rawOutput values", (rawOutput, _label) => {
    expect(extractToolStructuredContent({ rawOutput })).toEqual(rawOutput);
  });

  it("returns undefined when rawOutput is absent", () => {
    expect(extractToolStructuredContent({})).toBeUndefined();
  });
});
