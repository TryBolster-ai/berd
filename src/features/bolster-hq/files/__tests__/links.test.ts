import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { driveActions, useDrive } from "../drive/useDrive";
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

it("gives the lists an address, so that reloading stays in Files", () => {
  window.history.replaceState(null, "", "/#files=trash");
  useBolsterHqStore.setState({ view: "canvas", activeFileId: null });
  const { unmount } = renderHook(() => useFileLinks());
  expect(useBolsterHqStore.getState().view).toBe("file");
  expect(useDrive.getState().place).toBe("trash");
  act(() => driveActions.show("recent"));
  expect(window.location.hash).toBe("#files=recent");
  // Nothing by that name, so it is no list.
  goTo("/#files=toString");
  expect(useDrive.getState().place).toBe("recent");
  unmount();
});

it("goes back from Files to where someone was, with the list as they left it", () => {
  useBolsterHqStore.setState({ view: "channel", activeFileId: null });
  const { unmount } = renderHook(() => useFileLinks());
  act(() => driveActions.show("all"));
  act(() => driveActions.search("roof"));
  act(() => useBolsterHqStore.getState().openFile("one"));
  act(() => goTo("/#files=all"));
  expect(useDrive.getState().query).toBe("roof");
  act(() => goTo(plain()));
  expect(useBolsterHqStore.getState().view).toBe("channel");
  unmount();
});

it("a link that HQ opens with is one step in the history, not three", () => {
  window.history.replaceState(null, "", fileLink("one"));
  useBolsterHqStore.setState({ view: "canvas", activeFileId: null });
  const steps = window.history.length;
  const { unmount } = renderHook(() => useFileLinks());
  expect(open()).toBe("one");
  expect(window.history.length).toBe(steps);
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
