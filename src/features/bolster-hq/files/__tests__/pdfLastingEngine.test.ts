import { AbortablePromise } from "@embedpdf/engine-core/runtime";
import { beforeEach, expect, test, vi } from "vitest";
import { createLastingEngine } from "../editors/pdf/lastingEngine";

/** What happened to the engine underneath, in order. */
const did = vi.hoisted(() => [] as string[]);
let answer: (bytes: Uint8Array) => void;
vi.mock("@embedpdf/engine", () => ({
  localEngine: () => ({
    open: () =>
      AbortablePromise.resolve({
        id: "pdf1",
        download: () =>
          new Promise<Uint8Array>((resolve) => {
            did.push("read");
            answer = resolve;
          }),
        close: async () => void did.push("close"),
      }),
    destroy: async () => void did.push("destroy"),
  }),
}));
beforeEach(() => {
  did.length = 0;
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a PDF that is being read stays open when its viewer goes", async () => {
  const lasting = createLastingEngine();
  const engine = lasting.start();
  const pdf = await engine.open({ kind: "bytes", bytes: new Uint8Array() });
  const bytes = lasting.read("pdf1");
  // What the viewer does when it leaves the screen.
  void pdf.close();
  void engine.destroy();
  await settle();
  expect(did).toEqual(["read"]);
  answer(new Uint8Array([1]));
  expect(await bytes).toEqual(new Uint8Array([1]));
  await settle();
  expect(did).toEqual(["read", "close", "destroy"]);
});

test("without anything to read it closes as always", async () => {
  const lasting = createLastingEngine();
  const engine = lasting.start();
  const pdf = await engine.open({ kind: "bytes", bytes: new Uint8Array() });
  await pdf.close();
  await engine.destroy();
  expect(did).toEqual(["close", "destroy"]);
  await expect(lasting.read("pdf1")).rejects.toThrow("not open");
});
