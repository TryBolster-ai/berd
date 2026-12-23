import type { Viewer } from "@embedpdf/viewer-react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { passKeysOn, scrollFor, scrollWithKeys } from "../editors/pdf/keys";

const press = (key: string, more: Partial<KeyboardEvent> = {}) => ({
  key,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...more,
});

test("the keys of any long page scroll a PDF", () => {
  const by = (key: string, more = {}) => scrollFor(press(key, more), 1_000);
  expect(by("PageDown")).toEqual({ top: 900, left: 0 });
  expect(by(" ")).toEqual(by("PageDown"));
  expect(by(" ", { shiftKey: true })).toEqual(by("PageUp"));
  expect(by("ArrowLeft")).toEqual({ top: 0, left: -60 });
  expect(by("End")).toEqual(by("ArrowDown", { metaKey: true }));
  expect(by("a")).toBeNull();
  expect(by("f", { metaKey: true })).toBeNull();
  expect(by("ArrowLeft", { altKey: true })).toBeNull();
});

const scrollBy = vi.fn();
const viewer = {
  get: () => ({ scrollBy, getViewportSize: () => ({ height: 1_000 }) }),
} as unknown as Viewer;
let host: HTMLElement;
let stop: () => void;
const find = (selector: string) =>
  host.shadowRoot?.querySelector(selector) as HTMLElement;
const send = (to: Element, key: string) => {
  const e = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  to.dispatchEvent(e);
  return e.defaultPrevented;
};
beforeEach(() => {
  scrollBy.mockClear();
  host = document.createElement("div");
  host.attachShadow({ mode: "open" }).innerHTML =
    '<div tabindex="-1"><button>Zoom</button><input /></div>';
  document.body.append(host);
  const stops = [scrollWithKeys(viewer, host), passKeysOn(host)];
  stop = () => {
    for (const end of stops) end();
  };
});
afterEach(() => {
  stop();
  host.remove();
});

test("scrolls in the pages, and leaves buttons and fields their keys", () => {
  expect(send(find("div"), "PageDown")).toBe(true);
  expect(send(find("button"), " ")).toBe(false);
  expect(send(find("input"), "ArrowDown")).toBe(false);
  expect(scrollBy).toHaveBeenCalledOnce();
});

test("works before anyone clicked in it, and nothing else hears the key twice", () => {
  const heard = vi.fn();
  window.addEventListener("keydown", heard);
  expect(send(document.body, "PageDown")).toBe(true);
  expect(scrollBy).toHaveBeenCalledOnce();
  expect(heard).toHaveBeenCalledOnce();
  window.removeEventListener("keydown", heard);
  // They are typing elsewhere in HQ.
  const elsewhere = document.body.appendChild(document.createElement("div"));
  expect(send(elsewhere, "PageDown")).toBe(false);
  elsewhere.remove();
  stop();
  expect(send(document.body, "PageDown")).toBe(false);
});
