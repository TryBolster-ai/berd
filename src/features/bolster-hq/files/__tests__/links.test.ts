import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileLink, followSpots, readFileLink, useFileLinks } from "../links";

const open = () => {
  const { view, activeFileId } = useBolsterHqStore.getState();
  return view === "file" ? activeFileId : null;
};
/** As the browser does for its back and forward buttons. */
const goTo = (url: string) => {
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
};
const plain = () => window.location.pathname;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  useBolsterHqStore.setState({ view: "file", activeFileId: null });
});
afterEach(() => vi.useRealTimers());

it("reads back the link it makes", () => {
  expect(readFileLink(fileLink("a b", "p=2&x"))).toEqual({
    fileId: "a b",
    spot: "p=2&x",
  });
  expect(readFileLink("https://hq.test/#other")).toBeNull();
});

it("follows back and forward, also to the list of files", () => {
  const { unmount } = renderHook(() => useFileLinks());
  goTo(fileLink("one"));
  expect(open()).toBe("one");
  goTo(plain());
  expect(open()).toBeNull();
  expect(useBolsterHqStore.getState().view).toBe("file");
  unmount();
});

it("leaves an open file alone when HQ starts without a link", () => {
  useBolsterHqStore.setState({ view: "file", activeFileId: "kept" });
  const { unmount } = renderHook(() => useFileLinks());
  expect(open()).toBe("kept");
  unmount();
});

it("goes to a place when the file opens, and to the next one while it is open", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", fileLink("one", "page=2"));
  const { unmount } = renderHook(() => useFileLinks());
  const went: string[] = [];
  const stop = followSpots("one", (spot) => went.push(spot));
  goTo(fileLink("one", "page=5"));
  await vi.runAllTimersAsync();
  goTo(fileLink("two", "page=9"));
  await vi.runAllTimersAsync();
  expect(went).toEqual(["page=2", "page=5"]);
  stop();
  unmount();
});
