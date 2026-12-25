import { describe, expect, it } from "vitest";
import { leakIn, oftenSecret } from "../leak";

const file = (name: string, patch: string, over = {}) => ({
  path: name,
  added: 1,
  removed: 0,
  isDeleted: false,
  patch,
  ...over,
});
// Put together here, so that nothing that looks for keys stumbles over this file.
const KEY = ["ghp", "a1B2".repeat(9)].join("_");

describe("a key in what is about to be sent", () => {
  it("is found by the way it begins, and the file is named", () => {
    expect(
      leakIn([
        file("a.ts", "@@ -0,0 +1 @@\n+const boats = 1;"),
        file("b.ts", `@@ -0,0 +1 @@\n+const token = "${KEY}";`),
      ]),
    ).toBe("b.ts");
  });

  it("is not this change's doing when it was there or goes away", () => {
    expect(
      leakIn([file("b.ts", `@@ -1,2 +1 @@\n const a = "${KEY}";\n-${KEY}`)]),
    ).toBeNull();
  });

  it("is suspected in files that mostly hold passwords, for a person to look at", () => {
    expect(
      oftenSecret([
        file(".env.local", "+A=1"),
        file(".env.example", "+A="),
        file("src/boats.ts", "+1"),
        file("old/id_rsa", "-gone", { added: 0, isDeleted: true }),
      ]),
    ).toEqual([".env.local"]);
  });

  it("is suspected in files that have no lines to show too", () => {
    const names = ["certs/app.p12", "release.jks", "app.mobileprovision"];
    expect(
      oftenSecret(
        [...names, "map.png"].map((name) => file(name, "", { added: 0 })),
      ),
    ).toEqual(names);
  });
});
