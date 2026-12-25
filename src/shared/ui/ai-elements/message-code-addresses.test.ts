import { describe, expect, it } from "vitest";
import { addressInCode } from "./message-code-addresses";

describe("addressInCode", () => {
  it.each([
    ["http://localhost:5173", "http://localhost:5173/"],
    ["https://example.com/a?b=1#c", "https://example.com/a?b=1#c"],
    ["HTTP://EXAMPLE.com", "http://example.com/"],
    ["localhost:5173", "http://localhost:5173/"],
    ["LocalHost:5173/settings?tab=2", "http://localhost:5173/settings?tab=2"],
    ["127.0.0.1:1540/#top", "http://127.0.0.1:1540/#top"],
    ["http://[::1]:3000/", "http://[::1]:3000/"],
    [" http://localhost:5173 ", "http://localhost:5173/"],
  ])("%s is an address", (code, address) => {
    expect(addressInCode(code)).toBe(address);
  });

  it.each([
    "curl http://localhost:5173",
    "http://localhost:5173 is up",
    "localhost",
    "127.0.0.1",
    "localhost:PORT",
    "localhost:5173.",
    "http://localhost:<port>",
    "http://localhost:99999",
    "https://{host}/",
    "https://...",
    "http://",
    "example.com",
    "192.168.0.4:3000",
    "ftp://example.com",
    "file:///etc/hosts",
    "javascript:alert(1)",
    "src/app.ts:12",
    "",
  ])("%s is not", (code) => {
    expect(addressInCode(code)).toBeNull();
  });
});
