import { describe, expect, it } from "vitest";
import {
  addressOf,
  fullAddress,
  readableAddress,
  sameAddress,
  nameForAgent,
  shortAddress,
} from "../address";

describe("what somebody types", () => {
  it.each([
    ["example.com", "https://example.com/"],
    ["  docs.example.com/a?b=c#d ", "https://docs.example.com/a?b=c#d"],
    ["example.com:8443/x", "https://example.com:8443/x"],
    ["münchen.example", "https://xn--mnchen-3ya.example/"],
    ["localhost:5173", "http://localhost:5173/"],
    ["localhost", "http://localhost/"],
    ["LOCALHOST:5173/a", "http://localhost:5173/a"],
    ["app.localhost:3000", "http://app.localhost:3000/"],
    ["studio-mac.local:3000", "http://studio-mac.local:3000/"],
    ["127.0.0.1:1540/x", "http://127.0.0.1:1540/x"],
    ["192.168.1.20", "http://192.168.1.20/"],
    ["[::1]:8080", "http://[::1]:8080/"],
    ["HTTP://Example.com/Path", "http://example.com/Path"],
    ["https://office-server/start", "https://office-server/start"],
  ])("%s is an address", (typed, address) => {
    expect(addressOf(typed)).toBe(address);
  });

  it.each([
    "",
    "   ",
    "how do I tie a bowline",
    "bowline",
    "office-server:3000",
    "ada@example.com",
    "3.14",
    "e.g.",
    "example.com is down",
    "localhost:99999",
    "999.1.1.1",
    "http://",
    "https://two words",
    "about:blank",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "asset://localhost/x",
    "blob:https://example.com/1",
    "mailto:ada@example.com",
    "//example.com",
  ])("“%s” is none, and nobody is asked what it could mean", (typed) => {
    expect(addressOf(typed)).toBeNull();
  });
});

describe("the short address in the message to the agent", () => {
  it("has the path of what runs on this computer, and nothing the page could hide in it", () => {
    expect(
      shortAddress("http://ada:secret@localhost:5173/settings/?token=abc#key"),
    ).toBe("localhost:5173/settings");
    expect(shortAddress("http://127.0.0.1:1540/")).toBe("127.0.0.1:1540");
    expect(shortAddress("http://[::1]:80/a")).toBe("[::1]/a");
  });

  it("ends after 80 letters", () => {
    const short = shortAddress(`http://localhost:5173/${"a".repeat(200)}`);
    expect(short).toHaveLength(80);
    expect(short).toMatch(/^localhost:5173\/a+…$/);
  });

  it("is the host alone elsewhere, because a path can be a secret", () => {
    expect(
      shortAddress("https://ada:secret@example.com/reset/9f3c?mail=a@b.c"),
    ).toBe("example.com");
    // Looks like this computer and is not.
    expect(shortAddress("https://localhost.example.com/reset/9f3c")).toBe(
      "localhost.example.com",
    );
  });

  it.each([
    ["https://example.com/reset/9f3c", "example.com"],
    ["blob:https://example.com/9f3c-77", "example.com"],
    ["blob:http://localhost:5173/9f3c-77", "localhost:5173"],
    ["about:blank", "a web page"],
    ["blob:null/9f3c-77", "a web page"],
    ["", "a web page"],
  ])("of %s in the message is %s", (address, name) => {
    expect(nameForAgent(address)).toBe(name);
  });

  it("is empty for what is no web page", () => {
    for (const address of ["", "about:blank", "file:///Users/ada/plan.pdf"])
      expect(shortAddress(address)).toBe("");
  });
});

describe("the same address", () => {
  it.each([
    ["http://localhost:5173", "http://127.0.0.1:5173/"],
    ["https://example.com/a/", "https://example.com/a"],
    ["HTTPS://EXAMPLE.com/a", "https://example.com/a"],
  ])("%s is %s", (a, b) => expect(sameAddress(a, b)).toBe(true));

  it.each([
    ["http://localhost:5173/a", "http://localhost:5173/b"],
    ["http://localhost:5173/", "http://localhost:5174/"],
    ["http://example.com/", "https://example.com/"],
    ["https://example.com/?a", "https://example.com/?b"],
    ["https://example.com/#/a", "https://example.com/#/b"],
    ["", "about:blank"],
  ])("%s is not %s", (a, b) => expect(sameAddress(a, b)).toBe(false));
});

describe("the address in the field", () => {
  it("begins with the host, and says where everybody can read along", () => {
    expect(readableAddress("https://example.com/")).toBe("example.com");
    expect(readableAddress("https://example.com/a?b")).toBe("example.com/a?b");
    expect(readableAddress("http://localhost:5173/")).toBe("localhost:5173");
    expect(readableAddress("http://example.com/a")).toBe(
      "http://example.com/a",
    );
    expect(readableAddress("about:blank")).toBe("");
  });

  it("does not let a name before the @ pass for the host", () => {
    const address = "https://bank.example@evil.example/in";
    expect(readableAddress(address)).toBe("evil.example/in");
    expect(fullAddress(address)).toBe("https://evil.example/in");
  });
});
