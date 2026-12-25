import { describe, expect, it } from "vitest";
import { writeOutHidden } from "./writeOutHidden";

describe("writeOutHidden", () => {
  it("writes out what would let a command look like another one", () => {
    // Turns the text around it, takes no room, goes back to the start.
    expect(writeOutHidden("rm \u202e x")).toBe("rm \\u{202e} x");
    expect(writeOutHidden("l\u200bs")).toBe("l\\u{200b}s");
    expect(writeOutHidden("rm -rf /\recho hi")).toBe("rm -rf /\\u{d}echo hi");
    expect(writeOutHidden("\u001b[2K")).toBe("\\u{1b}[2K");
  });

  it("leaves ordinary text as it is", () => {
    const text = "if a; then\r\n\tprintf 'ä 你好'\nfi\r";
    expect(writeOutHidden(text)).toBe(text);
  });
});
