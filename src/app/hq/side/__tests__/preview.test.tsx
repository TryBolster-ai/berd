import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import {
  change,
  detail,
  home,
  product,
} from "@/features/bolster-hq/products/__tests__/examples";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useChatStore } from "@/features/chat/stores/chatStore";
import type { FileLike } from "@/shared/api/git";
import { NotStarted, type Tryout } from "@/shared/api/tryout";
import { changed } from "../../browser/__tests__/examples";
import { asked, tell } from "../../browser/__tests__/fakeBrowser";
import { useBrowser } from "../../browser/store";
import { type LocalWork, useLocalWork } from "../../localWork";
import { usePreparing } from "../../startWork";
import { InPanelProvider } from "../inPanel";
import { PreviewTab } from "../PreviewTab";
import { SET_UP_REQUEST } from "../preview/setUpRequest";
import { usePreview } from "../preview/usePreview";
import { showAddress } from "../showPage";
import { closeSide, forgetSide, showTab, sideOf } from "../side";
import { useSideChoices } from "../sideChoices";
import { putInMessage } from "../toMessage";

const { tryout, looks } = vi.hoisted(() => ({
  tryout: {
    hasTryout: vi.fn(),
    getTryout: vi.fn(),
    startTryout: vi.fn(),
    stopTryout: vi.fn(),
  },
  looks: { unseenIn: vi.fn(), agreeTo: vi.fn() },
}));
vi.mock("@/shared/api/tryout", async (original) => ({
  ...(await original<object>()),
  ...tryout,
}));
vi.mock("../../runsByItself", () => looks);
vi.mock(
  "@/shared/api/browser",
  () => import("../../browser/__tests__/fakeBrowser"),
);
vi.mock("../toMessage", () => ({ putInMessage: vi.fn() }));
vi.mock("@/features/bolster-hq/platform/bridge", async (original) => ({
  ...(await original<object>()),
  openExternalUrl: vi.fn(),
}));

const URL_ = "http://127.0.0.1:1540/";
const work = (over: Partial<LocalWork> = {}): LocalWork => ({
  productId: "boats",
  claim: "mine",
  repo: "harbour/app",
  repoFolder: "/code/app",
  folder: "/code/tide",
  branch: "hq/tide",
  sessionId: "s1",
  harness: "claude-acp",
  ...over,
});
const starting: Tryout = { url: URL_, state: "starting", log: "Installing" };
const running: Tryout = { url: URL_, state: "running", log: "Ready" };
const settings: FileLike = {
  path: ".bolster/try.json",
  isDeleted: false,
  isUntracked: false,
  added: 1,
  removed: 0,
  patch: "+{}",
  id: "1",
} as unknown as FileLike;

/** What runs in each folder, as the app knows it. */
let runs: Record<string, Tryout>;

function Shown({ mayRun = true, mayStartByItself = true, takesWords = true }) {
  const preview = usePreview({
    changeId: "c1",
    work: useLocalWork((s) => s.work.c1),
    mayRun,
    mayStartByItself,
  });
  return (
    <InPanelProvider
      value={{
        changeId: "c1",
        tab: "preview",
        agent: "claude-acp",
        takesWords,
        onMarkable: () => {},
      }}
    >
      <PreviewTab preview={preview} />
    </InPanelProvider>
  );
}

const show = (props: Parameters<typeof Shown>[0] = {}) =>
  render(<Shown {...props} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>
        {children}
      </QueryClientProvider>
    ),
  });
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const turnOn = () => useSideChoices.setState({ previewOn: { boats: true } });
/** Long enough for everything that would have begun by itself. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 60)));

beforeEach(() => {
  runs = {};
  forgetSide("c1");
  useBrowser.setState({ has: true, pages: [] });
  useSideChoices.setState({ width: null, previewOn: {}, linksHere: true });
  useLocalWork.setState({ work: { c1: work() } });
  usePreparing.setState({}, true);
  useProducts.setState({ details: {}, home: null });
  asked.length = 0;
  tryout.hasTryout.mockReset().mockResolvedValue(true);
  tryout.getTryout
    .mockReset()
    .mockImplementation(async (folder: string) => runs[folder] ?? null);
  tryout.startTryout.mockReset().mockImplementation(async (folder: string) => {
    runs[folder] = starting;
    return starting;
  });
  tryout.stopTryout.mockReset().mockImplementation(async (folder: string) => {
    delete runs[folder];
  });
  looks.unseenIn.mockReset().mockResolvedValue([]);
  looks.agreeTo.mockReset().mockResolvedValue(undefined);
  vi.mocked(putInMessage).mockReset();
  vi.mocked(openExternalUrl).mockReset();
});

describe("what Preview shows", () => {
  it("waits for the folder, and says when there is none", async () => {
    usePreparing.setState({ c1: { words: "", step: "folder", failure: null } });
    const { unmount } = show({ mayRun: false });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Getting the folder ready",
    );
    unmount();
    usePreparing.setState({}, true);
    show({ mayRun: false });
    expect(screen.getByRole("status")).toHaveTextContent(
      "This change has no folder on this computer",
    );
  });

  it("lets the agent set it up, where the project does not say how", async () => {
    tryout.hasTryout.mockResolvedValue(false);
    show();
    expect(
      await screen.findByText("This project does not say yet how it is shown"),
    ).toBeInTheDocument();
    await press("Let the agent set it up");
    expect(putInMessage).toHaveBeenCalledWith("c1", { text: SET_UP_REQUEST });
    await press("Open an address");
    expect(sideOf("c1").front).toMatch(/^page:/);
  });

  it("offers nothing to the agent while nobody can write to it", async () => {
    tryout.hasTryout.mockResolvedValue(false);
    show({ takesWords: false });
    await screen.findByRole("button", { name: "Open an address" });
    expect(
      screen.queryByRole("button", { name: "Let the agent set it up" }),
    ).not.toBeInTheDocument();
  });

  it("is off until the person says yes, and says what the yes means", async () => {
    show();
    await screen.findByRole("button", { name: "Show it" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "It runs this project's own code on your computer until you stop it or close HQ.",
    );
    await press("Show it");
    expect(await screen.findByText(/It starts\./)).toBeInTheDocument();
    expect(await screen.findByText("Installing")).toBeInTheDocument();
    expect(useSideChoices.getState().previewOn).toEqual({ boats: true });
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("starts once when it is pressed twice", async () => {
    show();
    await userEvent.dblClick(
      await screen.findByRole("button", { name: "Show it" }),
    );
    await screen.findByText("Installing");
    expect(tryout.startTryout).toHaveBeenCalledOnce();
  });

  it("shows the page once it runs, with its output and a way to end it", async () => {
    runs["/code/tide"] = running;
    show();
    const output = await screen.findByRole("button", { name: "Output" });
    expect(screen.getByText("The app runs")).toHaveAttribute("aria-live");
    expect(asked[0]).toEqual(["open", "preview:c1", { url: URL_ }, "away"]);
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    await userEvent.click(output);
    expect(screen.getByText("Ready")).toBeInTheDocument();
    await press("Give it to the agent");
    expect(putInMessage).toHaveBeenCalledWith("c1", {
      text: expect.stringContaining("Ready"),
    });
    const stop = screen.getByRole("button", { name: "Stop the app" });
    expect(stop).toHaveAttribute(
      "title",
      "It does not start by itself any more",
    );
    turnOn();
    await userEvent.click(stop);
    expect(
      await screen.findByRole("button", { name: "Show it" }),
    ).toBeInTheDocument();
    expect(useSideChoices.getState().previewOn).toEqual({});
    expect(useBrowser.getState().pages).toEqual([]);
  });

  it("says at once when it stopped by itself, and starts again", async () => {
    runs["/code/tide"] = { ...running, state: "stopped", log: "Out of memory" };
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It stopped by itselfWhat it printed last says why.",
    );
    await press("Give it to the agent");
    expect(putInMessage).toHaveBeenCalledWith("c1", {
      text: expect.stringContaining("Out of memory"),
    });
    await press("Start again");
    expect(await screen.findByText("Installing")).toBeInTheDocument();
  });

  it("says why it could not start", async () => {
    tryout.startTryout.mockRejectedValue(
      new NotStarted({ message: "“url” is missing" }),
    );
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It could not start“url” is missing",
    );
    await press("Give it to the agent");
    expect(putInMessage).toHaveBeenCalledWith("c1", {
      text: expect.stringContaining("“url” is missing"),
    });
    await press("Try again");
    await waitFor(() => expect(tryout.startTryout).toHaveBeenCalledTimes(2));
  });

  it("asks again whether it is set up when the agent stops", async () => {
    tryout.hasTryout.mockResolvedValue(false);
    const agentIs = (chatState: string) =>
      act(() =>
        useChatStore.setState({
          sessionStateById: { s1: { chatState } },
        } as never),
      );
    agentIs("streaming");
    show();
    await screen.findByText(/does not say yet/);
    tryout.hasTryout.mockResolvedValue(true);
    agentIs("idle");
    expect(
      await screen.findByRole("button", { name: "Show it" }),
    ).toBeInTheDocument();
  });
});

it("shows nothing in a hurry while nobody knows yet whether pages can be shown", async () => {
  runs["/code/tide"] = running;
  useBrowser.setState({ has: undefined });
  show();
  await waitFor(() => expect(tryout.getTryout).toHaveBeenCalled());
  await act(async () => {});
  expect(
    screen.queryByRole("button", { name: "Open in my browser" }),
  ).toBeNull();
  expect(screen.queryByText(/^It runs at/)).toBeNull();
});

describe("where the app cannot show pages", () => {
  beforeEach(() => useBrowser.setState({ has: false }));

  it("opens the person's own browser once it runs, as before", async () => {
    tryout.startTryout.mockImplementation(async (folder: string) => {
      runs[folder] = running;
      return running;
    });
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(await screen.findByText("It runs at 127.0.0.1:1540")).toBeVisible();
    expect(openExternalUrl).toHaveBeenCalledExactlyOnceWith(URL_);
    await press("Open in my browser");
    expect(openExternalUrl).toHaveBeenCalledTimes(2);
    expect(asked).toEqual([]);
  });
});

describe("files that run by themselves", () => {
  beforeEach(() => looks.unseenIn.mockResolvedValue([settings]));

  it("are looked at before a start that was pressed", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "These files run commands on your computerThey changed. Look at them before it starts.",
    );
    expect(screen.getByText("try.json")).toBeInTheDocument();
    expect(tryout.startTryout).not.toHaveBeenCalled();

    looks.agreeTo.mockImplementation(async () => {
      looks.unseenIn.mockResolvedValue([]);
    });
    await press("I looked, go on");
    expect(await screen.findByText("Installing")).toBeInTheDocument();
    expect(looks.agreeTo).toHaveBeenCalledWith("c1", [settings]);
  });

  it("are looked at before one that begins by itself too, and nothing opens for it", async () => {
    turnOn();
    show();
    expect(await screen.findByText("try.json")).toBeInTheDocument();
    expect(tryout.startTryout).not.toHaveBeenCalled();
    expect(sideOf("c1").isOpen).toBe(false);
  });

  it("asks again about one that changed while the person read", async () => {
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    await screen.findByText("try.json");
    looks.unseenIn.mockResolvedValue([
      { ...settings, path: ".bolster/try.sh" },
    ]);
    await press("I looked, go on");
    expect(await screen.findByText("try.sh")).toBeInTheDocument();
    expect(tryout.startTryout).not.toHaveBeenCalled();
  });
});

describe("only one runs at an address", () => {
  const refuse = (why: ConstructorParameters<typeof NotStarted>[0]) =>
    tryout.startTryout.mockImplementation(async (folder: string) => {
      if (why.otherFolder && !runs[why.otherFolder]) {
        runs[folder] = running;
        return running;
      }
      throw new NotStarted(why);
    });
  const other = work({ productId: "docks", folder: "/code/crane" });

  it("names the other change, with its product when it is another, and ends it first", async () => {
    useLocalWork.setState({ work: { c1: work(), c2: other } });
    useProducts.setState({
      home: home({ products: [product({ id: "docks", name: "Docks" })] }),
      details: {
        docks: detail({
          changes: [change({ id: "c2", title: "Lift the crane" })],
        }),
      },
    });
    runs["/code/crane"] = running;
    refuse({ message: "Another change", otherFolder: "/code/crane" });
    showAddress("c2", "https://example.com/");
    useBrowser.setState(({ pages }) => ({
      pages: [...pages, { ...pages[0], id: "preview:c2" }],
    }));
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "“Lift the crane” of Docks is running nowOnly one can at a time.",
    );
    await press("Show this one instead");
    await screen.findByRole("button", { name: "Output" });
    expect(tryout.stopTryout).toHaveBeenCalledExactlyOnceWith("/code/crane");
    // The other change keeps the pages the person opened there.
    const ids = useBrowser.getState().pages.map(({ id }) => id);
    expect(ids).not.toContain("preview:c2");
    expect(ids).toContain("preview:c1");
    expect(ids).toHaveLength(2);
    forgetSide("c2");
  });

  it("goes by the folder where HQ does not know the title", async () => {
    refuse({ message: "Another change", otherFolder: "/code/crane" });
    runs["/code/crane"] = running;
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(await screen.findByText("“crane” is running now")).toBeVisible();
  });

  it("does not take another program for the change", async () => {
    refuse({ message: "Another program", takenUrl: URL_ });
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(
      await screen.findByText(
        "Something else already runs at http://127.0.0.1:1540",
      ),
    ).toBeVisible();
    await press("Give it to the agent");
    expect(putInMessage).toHaveBeenCalledWith("c1", {
      text: expect.stringContaining(URL_),
    });
    await press("Open what runs there");
    expect(sideOf("c1").front).toMatch(/^page:/);
    await press("Try again");
    await waitFor(() => expect(tryout.startTryout).toHaveBeenCalledTimes(2));
  });
});

describe("starting by itself", () => {
  const hasBegun = () => tryout.startTryout.mock.calls.length > 0;

  it("begins when a change of a product is opened where it was shown once", async () => {
    turnOn();
    show();
    await screen.findByText("Installing");
    await waitFor(() =>
      expect(sideOf("c1")).toMatchObject({ isOpen: true, front: "preview" }),
    );
  });

  it.each<[string, Parameters<typeof Shown>[0], () => void]>([
    [
      "it was never shown",
      {},
      () => useSideChoices.setState({ previewOn: {} }),
    ],
    ["there is no folder", { mayRun: false }, () => {}],
    ["something waits for the person", { mayStartByItself: false }, () => {}],
    [
      "the person closed the panel",
      {},
      () => {
        showTab("c1", "changes");
        closeSide("c1", "person");
      },
    ],
    ["pages cannot be shown", {}, () => useBrowser.setState({ has: false })],
    [
      "the project does not say how",
      {},
      () => tryout.hasTryout.mockResolvedValue(false),
    ],
    [
      "it runs already",
      {},
      () => {
        runs["/code/tide"] = running;
      },
    ],
    [
      "it stopped by itself before",
      {},
      () => {
        runs["/code/tide"] = { ...running, state: "stopped" };
      },
    ],
  ])("does not begin when %s", async (_why, props, arrange) => {
    turnOn();
    arrange();
    show(props);
    await settle();
    expect(hasBegun()).toBe(false);
  });

  it("begins as soon as nothing stands in its way any more", async () => {
    turnOn();
    const { rerender } = show({ mayStartByItself: false });
    await settle();
    rerender(<Shown />);
    expect(await screen.findByText("Installing")).toBeInTheDocument();
  });

  it("is quiet when the address is taken: the tab says so and the panel stays shut", async () => {
    turnOn();
    tryout.startTryout.mockRejectedValue(
      new NotStarted({ message: "Another program", takenUrl: URL_ }),
    );
    show();
    expect(await screen.findByText(/Something else already/)).toBeVisible();
    expect(sideOf("c1").isOpen).toBe(false);
    await settle();
    // Nor over and over.
    expect(tryout.startTryout).toHaveBeenCalledOnce();
  });

  it("does not begin again after the person stopped it", async () => {
    turnOn();
    show();
    await screen.findByText("Installing");
    await press("Stop the app");
    await screen.findByRole("button", { name: "Show it" });
    await settle();
    expect(tryout.startTryout).toHaveBeenCalledOnce();
  });

  it("does not begin again after one that ran already was ended to take the change away", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    turnOn();
    runs["/code/tide"] = running;
    show();
    await screen.findByRole("button", { name: "Output" });
    delete runs["/code/tide"];
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByRole("button", { name: "Show it" })).toBeVisible();
    expect(tryout.startTryout).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("ends one that is stopped while it is only being called", async () => {
    let called = (_run: Tryout) => {};
    tryout.startTryout.mockImplementation(
      (folder: string) =>
        new Promise<Tryout>((resolve) => {
          called = (run) => {
            runs[folder] = run;
            resolve(run);
          };
        }),
    );
    turnOn();
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Stop the app" }),
    );
    await act(async () => called(starting));
    await screen.findByRole("button", { name: "Show it" });
    expect(tryout.stopTryout).toHaveBeenCalledWith("/code/tide");
    expect(runs).toEqual({});
  });
});

describe("a page that does not answer yet", () => {
  const fail = () =>
    act(async () =>
      tell({
        type: "failed",
        page: "preview:c1",
        address: URL_,
        words: "Nothing answers there",
      }),
    );
  const reloads = () =>
    asked.filter(([what, page]) => what === "move" && page === "preview:c1");

  it("is not tried for ever when it was there before", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    runs["/code/tide"] = running;
    show();
    await screen.findByRole("button", { name: "Output" });
    await act(async () => tell(changed("preview:c1", URL_)));
    for (let i = 0; i < 10; i++) {
      await fail();
      await act(() => vi.advanceTimersByTimeAsync(1_000));
    }
    act(() => tell({ type: "hasKeyboard", page: "preview:c1" }));
    await fail();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "It runs, but its page does not open",
    );
    // The page had the keyboard and is not there any more.
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    vi.useRealTimers();
  });

  it("is tried again ten times, and then says why", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    runs["/code/tide"] = running;
    show();
    await screen.findByRole("button", { name: "Output" });
    for (let i = 0; i < 10; i++) {
      await fail();
      expect(screen.getByText("It runs. Waiting for its page")).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(1_000));
    }
    expect(reloads()).toHaveLength(10);
    await fail();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "It runs, but its page does not openNothing answers there",
    );
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(reloads()).toHaveLength(10);
    await press("Try again");
    expect(reloads()).toHaveLength(11);
    vi.useRealTimers();
  });
});
