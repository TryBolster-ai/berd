import { describe, expect, it } from "vitest";
import { embedFor } from "../editors/page/features/inline/common/embeds";
import {
  isRefusedAddress,
  loneAddress,
  shortAddress,
  toAddress,
} from "../editors/page/features/inline/links/addresses";
import {
  dayText,
  findDays,
  monthDays,
  monthsOn,
  readDay,
} from "../editors/page/features/inline/mentions/dates";

/* What people type and mean by it: days, addresses, and videos and maps by their
   address. */

/** A Wednesday. */
const TODAY = "2026-12-23";

describe("days as people write them", () => {
  it.each([
    ["today", "2026-12-23"],
    ["tom", "2026-12-24"],
    ["Yesterday", "2026-12-22"],
    ["friday", "2026-12-25"],
    ["wed", "2026-12-30"],
    ["this friday", "2026-12-25"],
    ["next friday", "2027-01-01"],
    ["next sunday", "2027-01-03"],
    ["last monday", "2026-12-14"],
    ["next week", "2026-12-30"],
    ["in 3 days", "2026-12-26"],
    ["2 weeks", "2027-01-06"],
    ["dec 24", "2026-12-24"],
    ["24 December", "2026-12-24"],
    ["Jan 5th", "2027-01-05"],
    ["5 march 2028", "2028-03-05"],
    ["2027-02-28", "2027-02-28"],
  ])("reads %s", (typed, day) => {
    expect(readDay(typed, TODAY)).toBe(day);
  });

  it("does not guess", () => {
    for (const typed of ["", "f", "3/4", "feb 30", "2026-13-01", "marketing"])
      expect(readDay(typed, TODAY)).toBeNull();
  });

  it("goes on offering days while a phrase is half written", () => {
    expect(findDays("next ", TODAY)).toHaveLength(3);
    expect(findDays("next fri", TODAY)).toEqual(["2027-01-01"]);
    expect(findDays("in 2 ", TODAY)[0]).toBe("2026-12-25");
    expect(findDays("budget", TODAY)).toEqual([]);
  });

  it("keeps to the last day of a shorter month", () => {
    expect(monthsOn("2027-01-31", 1)).toBe("2027-02-28");
    expect(monthsOn("2028-01-31", 1)).toBe("2028-02-29");
  });

  it("names the days that are close", () => {
    expect(dayText("2026-12-24", TODAY)).toBe("Tomorrow");
    expect(dayText("2026-12-26", TODAY)).toBe("Saturday");
    expect(dayText("2027-01-05", TODAY)).toMatch(/2027/);
  });

  it("shows whole weeks in the calendar", () => {
    const days = monthDays("2027-02-10", 1);
    expect(days[0]).toBe("2027-02-01");
    expect(monthDays("2027-02-10", 0)[0]).toBe("2027-01-31");
    expect(new Set(days).size).toBe(42);
  });
});

describe("addresses", () => {
  it("knows what people mean by one", () => {
    expect(toAddress("example.com/plan")).toBe("https://example.com/plan");
    expect(toAddress("ann@example.com")).toBe("mailto:ann@example.com");
    expect(toAddress("http://localhost:3000")).toBe("http://localhost:3000");
    expect(toAddress("example.com:8080/x")).toBe("https://example.com:8080/x");
    expect(toAddress("roadmap")).toBeNull();
    expect(toAddress("see example.com")).toBeNull();
  });

  it("takes only the web and email", () => {
    for (const bad of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "data:text/html,x",
      "file:///etc/passwd",
      "vbscript:x",
      "https:",
    ]) {
      expect(toAddress(bad)).toBeNull();
      expect(isRefusedAddress(bad)).toBe(true);
    }
    // Words with a colon are the name of a page.
    expect(isRefusedAddress("Plan: spring")).toBe(false);
    expect(isRefusedAddress("example.com")).toBe(false);
  });

  it("sees a single address in what was copied, and not one in a sentence", () => {
    expect(loneAddress(" https://example.com/a \n")).toBe(
      "https://example.com/a",
    );
    expect(loneAddress("https://example.com and more")).toBeNull();
    expect(loneAddress("https://a.com\nhttps://b.com")).toBeNull();
    expect(shortAddress("https://www.example.com/")).toBe("example.com");
  });
});

describe("what can be shown in a page", () => {
  it.each([
    [
      "https://youtu.be/dQw4w9WgXcQ?t=42",
      /^https:\/\/www\.youtube(-nocookie)?\.com\/embed\/dQw4w9WgXcQ.*42/,
    ],
    [
      "https://vimeo.com/123456",
      /^https:\/\/player\.vimeo\.com\/video\/123456/,
    ],
    [
      "https://www.loom.com/share/abc123",
      /^https:\/\/www\.loom\.com\/embed\/abc123/,
    ],
    [
      "https://docs.google.com/document/d/abc/edit",
      /^https:\/\/docs\.google\.com\/document\/d\/abc\/preview/,
    ],
    [
      "https://open.spotify.com/track/xyz",
      /^https:\/\/open\.spotify\.com\/embed\/track\/xyz/,
    ],
  ])("shows %s", (url, src) => {
    expect(embedFor(url)?.src).toMatch(src);
  });

  it("makes a bookmark of everything else", () => {
    for (const url of [
      "https://example.com/video",
      "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      "https://evil.example/https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "javascript:alert(1)",
      "https://www.youtube.com/",
      "not an address",
    ])
      expect(embedFor(url)).toBeNull();
  });

  it("is not stopped by an address with a stray % in it", () => {
    for (const url of [
      "https://www.google.com/maps/place/%E0%A4%A",
      "https://miro.com/app/board/%E0%A4%A/",
    ])
      expect(embedFor(url)?.src).toContain("%25E0%25A4%25A");
  });

  it("never lets a part of the address leave its place in the frame's", () => {
    const { src } = embedFor('https://youtu.be/dQw4w9WgXcQ"onload="x') ?? {
      src: "",
    };
    expect(src).not.toContain('"');
  });
});
