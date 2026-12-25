import { afterEach, expect, it, vi } from "vitest";
import { callHqServer, HqServerError } from "../platform/bridge";

afterEach(() => vi.unstubAllGlobals());

const refused = async (answer: object) => {
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify(answer), { status: 409 }),
  );
  return callHqServer("POST", "/x", {}, "http://127.0.0.1:1").catch(
    (err: unknown) => err,
  );
};

it("a refusal says why in words, and by a code where the reason matters", async () => {
  const err = await refused({
    error: "Somebody else went on with this change",
    code: "taken_over",
  });
  expect(err).toBeInstanceOf(HqServerError);
  expect(err).toMatchObject({
    message: "Somebody else went on with this change",
    status: 409,
    code: "taken_over",
  });
  expect(await refused({ error: "Not now" })).toMatchObject({
    message: "Not now",
    code: undefined,
  });
});
