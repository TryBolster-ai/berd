import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { useBolsterHqStore as HqStore } from "../store/useBolsterHqStore";
import { UpdateButton } from "../updates/UpdateButton";

const said = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
);
vi.mock("sonner", () => ({ toast: said }));
const app = vi.hoisted(() => ({
  invoke: vi.fn(),
  relaunch: vi.fn(),
  newer: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: app.newer }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: app.invoke }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: app.relaunch }));

/** HQ's server. */
const server = { release: {} as object, files: new Map<string, string>() };
const asked: string[] = [];
const reload = vi.fn();
const realLocation = window.location;

const mark = (id: string, committedAt: number) => {
  document.head.innerHTML = `<meta name="hq-release" content="${id}" data-committed-at="${committedAt}">`;
};
const inApp = () =>
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    value: {},
    configurable: true,
  });

/** Loaded anew each time, as after a restart. */
let updates: typeof import("../updates/useUpdates");
let disconnect = () => {};
const open = async (
  state: Partial<ReturnType<typeof HqStore.getState>> = {},
) => {
  disconnect();
  cleanup();
  vi.resetModules();
  updates = await import("../updates/useUpdates");
  // Loaded at the click, which takes longer here than any wait below.
  await import("../updates/localAgents");
  const { useBolsterHqStore } = await import("../store/useBolsterHqStore");
  useBolsterHqStore.setState({
    controlPlaneUrl: "https://server.test",
    ...state,
  });
  const { UpdateButton: Button } = await import("../updates/UpdateButton");
  render(<Button />);
  act(() => {
    disconnect = updates.connectUpdates();
    updates.screensCameUp();
  });
};
const button = () => screen.findByRole("button");
const settle = () => act(() => new Promise((next) => setTimeout(next, 20)));

beforeEach(() => {
  mark("old", 1000);
  server.release = { id: "new", committedAt: 2000, signed: true };
  server.files = new Map([
    ["release-files.json", '{"id":"new"}'],
    ["release-files.json.sig", "signature"],
    ["assets/new one.js", "new()"],
    ["index.html", "page"],
  ]);
  asked.length = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    const path = decodeURI(new URL(url).pathname.slice(1));
    asked.push(url);
    if (path === "release.json") return Response.json(server.release);
    const text = server.files.get(path);
    return new Response(text, { status: text === undefined ? 404 : 200 });
  });
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { origin: "https://hq.test", href: "https://hq.test/", reload },
  });
  app.invoke.mockReset().mockImplementation(async (command: string) => {
    if (command === "list_session_windows") return [];
    if (command !== "look_at_hq_release") return null;
    return {
      kind: "installable",
      files: {
        "assets/new one.js": { sha256: "a", size: 30 },
        "index.html": { sha256: "b", size: 10 },
      },
    };
  });
  app.newer.mockReset().mockResolvedValue(null);
  for (const f of [app.relaunch, reload, said, said.success, said.error])
    f.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  disconnect();
  disconnect = () => {};
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  Object.defineProperty(window, "location", {
    configurable: true,
    value: realLocation,
  });
  document.head.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("an update in a tab", () => {
  it("shows only when the server has something newer", async () => {
    for (const release of [
      { id: "old", committedAt: 9000 },
      { id: "new", committedAt: 900 },
      {},
    ]) {
      server.release = release;
      await open();
      await settle();
      expect(screen.queryByRole("button")).toBeNull();
    }
  });

  it("is seen as soon as the server is back after a release", async () => {
    server.release = { id: "old", committedAt: 1000 };
    await open();
    await settle();
    expect(screen.queryByRole("button")).toBeNull();
    server.release = { id: "new", committedAt: 2000 };
    const realtime = await import("../platform/realtime");
    act(() => realtime.emitRealtime("connected", "{}"));
    expect(await button()).toHaveTextContent("Update available");
  });

  it("loads the page again, and says so after", async () => {
    await open();
    await userEvent.click(await button());
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(app.invoke).not.toHaveBeenCalled();
    expect(new URL(asked[0]).origin).toBe("https://hq.test");
    mark("new", 2000);
    await open();
    expect(said.success).toHaveBeenCalledWith("Bolster HQ is up to date");
    await open();
    expect(said.success).toHaveBeenCalledOnce();
  });

  it("waits until everything is saved, and gives up rather than lose it", async () => {
    let unsaved = true;
    const warn = (e: Event) => unsaved && e.preventDefault();
    window.addEventListener("beforeunload", warn);
    await open();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(await button());
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(reload).not.toHaveBeenCalled();
    expect(said.error).toHaveBeenCalledWith(
      "Something here is not saved yet",
      expect.anything(),
    );
    expect(await button()).toHaveTextContent("Update available");

    await user.click(await button());
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    unsaved = false;
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(reload).toHaveBeenCalledOnce();
    window.removeEventListener("beforeunload", warn);
  });
});

it("keeps what was written and not sent, once", async () => {
  const store = async () =>
    (await import("../store/useBolsterHqStore")).useBolsterHqStore;
  await open();
  (await store()).setState({
    chatDrafts: { sales: "half a mess" },
    canvasComposerDraft: "@coder ",
  });
  await userEvent.click(await button());
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  await open();
  expect((await store()).getState().chatDrafts).toEqual({
    sales: "half a mess",
  });
  expect((await store()).getState().canvasComposerDraft).toBe("@coder ");
  await open();
  expect((await store()).getState().chatDrafts).toEqual({});
});

describe("what was written over an update", () => {
  const written = () =>
    Promise.all([
      import("../store/useBolsterHqStore"),
      import("../products/drafts"),
      import("../files/panels/agent/drafts"),
    ]);
  const EMPTY = { chat: {}, canvas: "", products: {}, questions: {} };
  const all = async () => {
    const [{ useBolsterHqStore }, products, questions] = await written();
    const { chatDrafts, canvasComposerDraft } = useBolsterHqStore.getState();
    return {
      chat: chatDrafts,
      canvas: canvasComposerDraft,
      products: products.useDrafts.getState(),
      questions: questions.useDrafts.getState().written,
    };
  };
  const WRITTEN = {
    chat: { sales: "half" },
    canvas: "@coder ",
    products: { "p:chat": { text: "why", pictureId: null, marks: [] } },
    questions: { "ann file": { text: "sum it up", files: [] } },
  };
  /** Ann writes something everywhere and updates. */
  const updateAsAnn = async () => {
    await open();
    const [{ useBolsterHqStore }, products, questions] = await written();
    useBolsterHqStore.setState({
      currentUserId: "ann",
      chatDrafts: WRITTEN.chat,
      canvasComposerDraft: WRITTEN.canvas,
    });
    products.useDrafts.setState(WRITTEN.products);
    questions.useDrafts.setState({ written: WRITTEN.questions });
    await userEvent.click(await button());
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  };
  const signIn = async (currentUserId: string) =>
    (await written())[0].useBolsterHqStore.setState({
      currentUserId,
      needsCompanySetup: false,
    });

  it("is there again wherever it was", async () => {
    await updateAsAnn();
    await open({ currentUserId: "ann" });
    expect(await all()).toEqual(WRITTEN);
  });

  it("waits on the sign-in screen for who wrote it", async () => {
    await updateAsAnn();
    await open({ currentUserId: "ann", needsCompanySetup: true });
    expect(await all()).toEqual(EMPTY);
    await signIn("ann");
    expect(await all()).toEqual(WRITTEN);
  });

  it("is never shown to somebody else", async () => {
    await updateAsAnn();
    await open({ currentUserId: "ann", needsCompanySetup: true });
    await signIn("bob");
    expect(await all()).toEqual(EMPTY);
    // And not kept either.
    await open({ currentUserId: "ann" });
    expect(await all()).toEqual(EMPTY);
  });
});

describe("an update of the desktop app", () => {
  beforeEach(inApp);

  it("asks first when it may stop an agent on this computer", async () => {
    const offered = app.invoke.getMockImplementation();
    app.invoke.mockImplementation(async (command: string) =>
      command === "list_session_windows" ? [{}] : offered?.(command),
    );
    await open();
    await userEvent.click(await button());
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    expect(await button()).toHaveTextContent("Update available");
    const [title, { action }] = said.mock.calls[0];
    expect(title).toBe("The update stops agents on this computer");
    act(() => action.onClick());
    await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
  });

  it("looks again when the old server answered in between", async () => {
    server.files.set("release-files.json", '{"id":"old"}');
    app.invoke.mockResolvedValueOnce({ kind: "nothing" });
    await open();
    await settle();
    expect(screen.queryByRole("button")).toBeNull();
    server.files.set("release-files.json", '{"id":"new"}');
    const realtime = await import("../platform/realtime");
    act(() => realtime.emitRealtime("connected", "{}"));
    expect(await button()).toHaveTextContent("Update available");
  });

  it("downloads what the app does not have and restarts it", async () => {
    await open();
    await userEvent.click(await button());
    await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
    const calls = app.invoke.mock.calls.filter(
      ([command]) =>
        !["list_session_windows", "hq_release_came_up"].includes(command),
    );
    expect(calls[0]).toEqual([
      "look_at_hq_release",
      { release: '{"id":"new"}', signature: "signature" },
    ]);
    const added = calls.filter(([c]) => c === "add_hq_release_file");
    expect(
      added.map(([, data]) => new TextDecoder().decode(data)).sort(),
    ).toEqual(["new()", "page"]);
    expect(calls.at(-1)?.[0]).toBe("install_hq_release");
    // An app has no address of its own, so it asks the server it works with.
    expect(new Set(asked.map((url) => new URL(url).origin))).toEqual(
      new Set(["https://server.test"]),
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("asks for a file again when the old server still answered", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    server.files.delete("assets/new one.js");
    await open();
    await user.click(await button());
    expect(await screen.findByText("Downloading 25%")).toBeVisible();
    server.files.set("assets/new one.js", "new()");
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
  });

  it("can be tried again after it failed, and restarts nothing before", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    server.files.delete("index.html");
    await open();
    await user.click(await button());
    await screen.findByText(/Downloading/);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(await button()).toHaveTextContent("Update failed. Try again");
    expect(app.relaunch).not.toHaveBeenCalled();
    server.files.set("index.html", "page");
    await user.click(await button());
    await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
  });

  it("is not offered when the release is not signed or not for this app", async () => {
    server.release = { id: "new", committedAt: 2000 };
    await open();
    await settle();
    // So that the app keeps the release it runs.
    expect(app.invoke.mock.calls).toEqual([["hq_release_came_up"]]);
    server.release = { id: "new", committedAt: 2000, signed: true };
    app.invoke.mockResolvedValue({ kind: "nothing" });
    await open();
    await settle();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says when only a new installer can bring it", async () => {
    app.invoke.mockResolvedValue({ kind: "needsInstaller" });
    await open();
    await userEvent.click(await button());
    expect(said).toHaveBeenCalledWith(
      "This update needs a new installer",
      expect.anything(),
    );
    expect(app.relaunch).not.toHaveBeenCalled();
  });

  it("says so too when that came out only after the click", async () => {
    await open();
    await button();
    app.invoke.mockImplementation(async (command: string) =>
      command === "list_session_windows" ? [] : { kind: "needsInstaller" },
    );
    await userEvent.click(await button());
    await waitFor(() =>
      expect(said).toHaveBeenCalledWith(
        "This update needs a new installer",
        expect.anything(),
      ),
    );
  });

  describe("that is a newer app", () => {
    const get = vi.fn();
    beforeEach(() => {
      get.mockReset().mockResolvedValue(undefined);
      app.newer.mockResolvedValue({
        available: true,
        version: "0.7.9",
        downloadAndInstall: get,
      });
      server.release = { id: "old", committedAt: 1000, signed: true };
    });

    it("brings its newest screens too, with the same click", async () => {
      await open();
      await userEvent.click(await button());
      await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
      expect(get).toHaveBeenCalledOnce();

      // The new app, with the screens it was built with.
      app.newer.mockResolvedValue(null);
      server.release = { id: "new", committedAt: 2000, signed: true };
      await open();
      await waitFor(() => expect(app.relaunch).toHaveBeenCalledTimes(2));
      expect(app.invoke).toHaveBeenCalledWith("install_hq_release");

      // Only then. Later ones wait for a click again.
      mark("new", 2000);
      server.release = { id: "newer", committedAt: 3000, signed: true };
      server.files.set("release-files.json", '{"id":"newer"}');
      await open();
      expect(await button()).toHaveTextContent("Update available");
      await settle();
      expect(app.relaunch).toHaveBeenCalledTimes(2);
    });

    it("can be tried again after it failed", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      get.mockRejectedValueOnce(new Error("no connection"));
      await open();
      await userEvent.click(await button());
      await waitFor(async () =>
        expect(await button()).toHaveTextContent("Update failed. Try again"),
      );
      await userEvent.click(await button());
      await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  it("says when the app went back to what it had", async () => {
    await open();
    await userEvent.click(await button());
    await waitFor(() => expect(app.relaunch).toHaveBeenCalledOnce());
    await open();
    expect(said.error).toHaveBeenCalledWith(
      "The update did not start",
      expect.anything(),
    );
  });
});

it("shows nothing while there is no update", () => {
  render(<UpdateButton />);
  expect(screen.queryByRole("button")).toBeNull();
});
