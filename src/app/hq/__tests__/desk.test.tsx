import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  callHqServer,
  openExternalUrl,
} from "@/features/bolster-hq/platform/bridge";
import {
  change,
  detail,
  home,
  NOW,
  product,
} from "@/features/bolster-hq/products/__tests__/examples";
import { useDrafts } from "@/features/bolster-hq/products/drafts";
import type { Change, ProductRepo } from "@/features/bolster-hq/products/types";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import type { HqPerson } from "@/features/bolster-hq/types";
import { loadSessionMessagesAndPrepare } from "@/features/chat/lib/sessionActivation";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionModeStore } from "@/features/chat/stores/permissionModeStore";
import CodingDesk from "../CodingDesk";
import { changeWork, type LocalWork, useLocalWork } from "../localWork";
import { ask, useQuestions } from "../mayStart";
import { usePulling } from "../pullLatest";
import { useParcels } from "../sendWork";
import { forgetSide, showTab } from "../side/side";
import { useSideChoices } from "../side/sideChoices";
import { useBrowser } from "../browser/store";
import { usePreparing } from "../startWork";

const {
  git,
  system,
  tryout,
  agents,
  startWork,
  whenPrepared,
  cleanUp,
  sendWork,
  openStoredSession,
  stopSession,
  runDoctor,
  pickFolder,
} = vi.hoisted(() => ({
  git: {
    getGitState: vi.fn(),
    getOriginUrl: vi.fn(),
    getChangesSince: vi.fn(),
    getChangesLike: vi.fn(),
    pullBaseBranch: vi.fn(),
  },
  system: { getHomeDir: vi.fn(), pathExists: vi.fn() },
  tryout: {
    hasTryout: vi.fn(),
    getTryout: vi.fn(),
    startTryout: vi.fn(),
    stopTryout: vi.fn(),
  },
  agents: { ready: new Set<string>(), loading: false },
  startWork: vi.fn(),
  whenPrepared: vi.fn(async () => {}),
  cleanUp: vi.fn(),
  sendWork: vi.fn(),
  openStoredSession: vi.fn(),
  stopSession: vi.fn(),
  runDoctor: vi.fn(),
  pickFolder: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: pickFolder }));
vi.mock("@/shared/api/doctor", () => ({
  runDoctor,
  runDoctorFresh: runDoctor,
}));
vi.mock("@/features/chat/lib/stopSession", () => ({ stopSession }));
vi.mock("@/features/bolster-hq/platform/bridge", async (original) => ({
  ...(await original<object>()),
  callHqServer: vi.fn(),
  openExternalUrl: vi.fn(),
}));
vi.mock("@/shared/api/git", () => git);
vi.mock("@/shared/api/system", async (original) => ({
  ...(await original<object>()),
  ...system,
}));
vi.mock("@/shared/api/tryout", async (original) => ({
  ...(await original<object>()),
  ...tryout,
}));
// Where the app cannot show pages itself, which side/__tests__ has with a stand-in.
vi.mock("@/shared/api/browser", async (original) => ({
  ...(await original<object>()),
  connectBrowser: async () => false,
}));
vi.mock("@/app/lib/chatRuntimeStartup", () => ({
  runChatRuntimeStartup: vi.fn(async () => {}),
}));
vi.mock("@/features/providers/hooks/useAgentProviderStatus", () => ({
  useAgentProviderStatus: () => ({
    readyAgentIds: agents.ready,
    agentReadiness: new Map(),
    agentChecks: new Map(),
    loading: agents.loading,
    refresh: vi.fn(),
  }),
}));
// The menu of agents and the chat are Berd's, and have tests of their own.
vi.mock("../agents/AgentPick", () => ({
  AgentPick: ({ harness }: { harness: string }) => <p>Agent: {harness}</p>,
}));
vi.mock("@/features/chat/ui/ChatView", () => ({
  ChatView: ({
    sessionId,
    readOnlyStatus,
    onFollowUpSend,
    composerToolbarAccessory,
  }: {
    sessionId: string;
    readOnlyStatus?: string;
    onFollowUpSend?: (text: string) => boolean | Promise<boolean>;
    composerToolbarAccessory?: React.ReactNode;
  }) => (
    <>
      <p>The conversation {sessionId}</p>
      <p>{readOnlyStatus}</p>
      {onFollowUpSend ? (
        <button
          type="button"
          onClick={() => void onFollowUpSend("Follow-up from merged composer")}
        >
          Send follow-up in composer
        </button>
      ) : null}
      <div data-testid="composer-toolbar-accessory">
        {composerToolbarAccessory}
      </div>
    </>
  ),
}));
vi.mock("@/features/terminal/ui/TerminalPanel", () => ({
  TerminalPanel: ({ cwd }: { cwd: string }) => <p>Terminal at {cwd}</p>,
}));
vi.mock("@/features/chat/lib/sessionActivation", () => ({
  activateSession: vi.fn(),
  loadSessionMessagesAndPrepare: vi.fn(async () => true),
}));
vi.mock("@/features/chat/lib/openStoredSession", () => ({ openStoredSession }));
vi.mock("@/features/settings/ui/AgentProviderCard", () => ({
  AgentProviderCard: ({ provider }: { provider: { displayName: string } }) => (
    <p>Card of {provider.displayName}</p>
  ),
}));
vi.mock("../startWork", async (original) => ({
  ...(await original<object>()),
  startWork,
  whenPrepared,
}));
vi.mock("../sendWork", async (original) => ({
  ...(await original<object>()),
  sendWork,
}));
vi.mock("../cleanUp", () => ({ cleanUp }));

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

const repo: ProductRepo = {
  id: "r1",
  repo: "harbour/app",
  connectionId: "g1",
  access: "change",
  baseBranch: "trunk",
  liveBranch: "trunk",
  folders: [],
  note: "",
  isHq: false,
};
const work: LocalWork = {
  productId: "boats",
  claim: "mine",
  repo: "harbour/app",
  repoFolder: "/Users/ada/repos/app",
  folder: "/Users/ada/repos/app-worktrees/tide",
  branch: "hq/boats/tide",
  sessionId: "s1",
  harness: "claude-acp",
};
const coding = (over: Partial<Change> = {}) =>
  change({
    status: "coding",
    coder: { personId: "ada", harness: "claude-acp" },
    plan: null,
    seenAt: NOW,
    ...over,
  });
const sent = {
  sha: "abc",
  prNumber: 12,
  prUrl: "https://github.com/x/pull/12",
};
const file = {
  path: "src/map.ts",
  added: 3,
  removed: 1,
  isDeleted: false,
  patch: "@@ -1 +1 @@\n+tide",
};
/** One that an agent would run the moment it starts. */
const hook = {
  ...file,
  path: ".claude/settings.json",
  patch: "@@ -0,0 +1 @@\n+a hook",
  id: "1a2b",
  isUntracked: true,
};
/** Its conversation was open since HQ was started. */
const talkedIn = () =>
  useChatStore.setState({
    messagesBySession: {
      s1: [{ id: "m1", role: "user", created: 1, content: [] }],
    },
  });

function show(
  changes: Change[],
  codingId?: string,
  mayDecide = true,
  tied = repo,
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <CodingDesk
        detail={detail({
          product: product({ repos: [tied], mayDecide }),
          changes,
        })}
        codingId={codingId}
      />
    </QueryClientProvider>,
  );
}
/** With the change on this computer, and its conversation in the chat. */
function showWork(over: Partial<Change> = {}, local: Partial<LocalWork> = {}) {
  useLocalWork.setState({ work: { c1: { ...work, ...local } } });
  return show([coding(over)], "c1");
}

beforeEach(() => {
  vi.clearAllMocks();
  window.__TAURI_INTERNALS__ = { convertFileSrc: (path: string) => path };
  agents.ready = new Set(["goose", "claude-acp", "codex-acp"]);
  agents.loading = false;
  system.getHomeDir.mockResolvedValue("/Users/ada");
  system.pathExists.mockResolvedValue(true);
  git.getGitState.mockResolvedValue({
    isGitRepo: true,
    mainWorktreePath: "/Users/ada/repos/app",
    worktrees: [{ path: work.folder }],
  });
  git.getOriginUrl.mockResolvedValue("git@github.com:harbour/app.git");
  git.getChangesSince.mockResolvedValue([file]);
  git.getChangesLike.mockResolvedValue([]);
  tryout.hasTryout.mockResolvedValue(true);
  tryout.getTryout.mockResolvedValue(null);
  runDoctor.mockResolvedValue({ checks: [] });
  startWork.mockResolvedValue({ changeId: "c1", prepared: Promise.resolve() });
  vi.mocked(callHqServer).mockImplementation(async (method) =>
    method === "GET" ? home() : {},
  );
  localStorage.clear();
  useLocalWork.setState({
    repoFolders: {},
    work: {},
    last: null,
    launchMode: undefined,
  });
  usePreparing.setState({}, true);
  useParcels.setState({}, true);
  usePulling.setState({}, true);
  useQuestions.setState({}, true);
  forgetSide("c1");
  useBrowser.setState({ has: false });
  useSideChoices.setState(useSideChoices.getInitialState(), true);
  useDrafts.setState(useDrafts.getInitialState(), true);
  usePermissionModeStore.setState({ chosenBySessionId: { s1: "edits" } });
  useChatStore.setState({ sessionStateById: {}, messagesBySession: {} });
  useChatSessionStore.setState({
    sessions: [
      {
        id: "s1",
        title: "Show the tide",
        workingDir: work.folder,
        executionTarget: { harnessId: "claude-acp" },
        createdAt: NOW,
        updatedAt: NOW,
        messageCount: 1,
      },
    ] as never,
    activeSessionId: null,
  });
  useBolsterHqStore.setState({
    currentUserId: "ada",
    theme: "light",
    people: [
      { id: "ada", name: "Ada Brook", initials: "AB", permissions: ["admin"] },
      { id: "cole", name: "Cole Reed", initials: "CR", permissions: [] },
    ] as unknown as HqPerson[],
  });
  useProducts.setState({
    home: home(),
    details: {},
    place: {
      page: "product",
      productId: "boats",
      tab: "code",
      healthTab: "usage",
    } as never,
  });
});

describe("starting", () => {
  it("begins with Bolster HQ when ready (or Claude Code fallback) and built-in Git without requiring a local clone", async () => {
    agents.ready = new Set(["bolster-hq", "goose", "claude-acp", "codex-acp"]);
    show([]);
    expect(await screen.findByText("Agent: bolster-hq")).toBeVisible();
    expect(button("Asks when it is risky")).toBeVisible();
    expect(button("Start")).toBeDisabled();

    await userEvent.type(
      screen.getByRole("textbox", { name: "What should change?" }),
      "Show the tide{Enter}",
    );
    await waitFor(() =>
      expect(startWork).toHaveBeenCalledWith({
        productId: "boats",
        change: null,
        repo,
        repoFolder: "hq-managed",
        how: { harness: "bolster-hq", mode: "risky" },
        words: "Show the tide",
        attachments: undefined,
      }),
    );
    expect(useProducts.getState().place).toMatchObject({ codingId: "c1" });
  });

  it("does not show the Git and GitHub or title visibility messages under the composer", async () => {
    show([]);
    await screen.findByRole("textbox", { name: "What should change?" });
    expect(
      screen.queryByText(
        /Git and GitHub for harbour\/app run inside Bolster HQ automatically/,
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/^Whoever can read harbour\/app on GitHub/),
    ).not.toBeInTheDocument();
  });

  it("begins with what the person used last, as long as it can be used", async () => {
    useLocalWork.setState({ last: { harness: "codex-acp", mode: "auto" } });
    const { unmount } = show([]);
    expect(await screen.findByText("Agent: codex-acp")).toBeVisible();
    expect(button("Never asks")).toBeVisible();
    unmount();

    agents.ready = new Set(["claude-acp"]);
    show([]);
    expect(await screen.findByText("Agent: claude-acp")).toBeVisible();
    // Nobody said that this one may do everything too.
    expect(button("Asks when it is risky")).toBeVisible();
  });

  it("shows where to sign in when no agent can be used, Claude Code first", async () => {
    agents.ready = new Set();
    show([]);
    expect(
      await screen.findByRole("heading", { name: "Sign in to Claude Code" }),
    ).toBeVisible();
    const [first] = screen.getAllByText(/^Card of/);
    expect(first).toHaveTextContent("Claude Code");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("keeps the words and says why when the server says no", async () => {
    startWork.mockRejectedValue(new Error("This product is paused"));
    show([]);
    const words = screen.getByRole("textbox", { name: "What should change?" });
    await userEvent.type(words, "Show the tide");
    await userEvent.click(button("Start"));
    expect(await screen.findByText("This product is paused")).toBeVisible();
    expect(words).toHaveValue("Show the tide");
  });

  it("keeps what is typed while the server is still asked", async () => {
    let answer = () => {};
    startWork.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ changeId: "c1" });
        }),
    );
    show([]);
    const words = screen.getByRole("textbox", { name: "What should change?" });
    await userEvent.type(words, "Show the tide{Enter}");
    await userEvent.type(words, " and the wind");
    await act(async () => answer());
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({ words: "Show the tide" }),
    );
    expect(words).toHaveValue("and the wind");
  });

  it("starts without any local git clone on this computer", async () => {
    git.getOriginUrl.mockResolvedValue(null);
    show([]);
    expect(
      screen.queryByText("Where is your copy of harbour/app?"),
    ).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByRole("textbox", { name: "What should change?" }),
      "Show the tide{Enter}",
    );
    await waitFor(() =>
      expect(startWork).toHaveBeenCalledWith(
        expect.objectContaining({
          repoFolder: "hq-managed",
          words: "Show the tide",
        }),
      ),
    );
  });

  it("lists what is here apart from what is on other computers", async () => {
    useLocalWork.setState({ work: { c1: work } });
    show([
      coding(),
      coding({
        id: "c2",
        title: "Louder horn",
        coder: { personId: "cole", harness: "codex-acp" },
      }),
    ]);
    const here = screen.getByRole("listitem", { name: "Show the tide" });
    expect(here).toHaveTextContent("Your turn");
    expect(
      screen.getByRole("listitem", { name: "Louder horn" }),
    ).toHaveTextContent("Coded by Cole Reed with Codex");
    await userEvent.click(within(here).getByText("Show the tide"));
    expect(useProducts.getState().place).toMatchObject({ codingId: "c1" });
  });

  it("shows what is merged and not yet released, and does not offer to go on with it", () => {
    show([
      coding({
        status: "merged",
        checks: [
          {
            id: "release",
            text: "Being released",
            detail: "",
            state: "waiting",
          },
        ],
      }),
    ]);
    expect(
      screen.getByRole("heading", { name: "Not on this computer" }),
    ).toBeVisible();
    expect(
      screen.getByRole("listitem", { name: "Show the tide" }),
    ).toHaveTextContent("Being released");
    noButton(/on my computer/);
  });

  it("says of a change that no agent ever got what its page says of it", () => {
    useLocalWork.setState({
      work: { c1: { ...work, unsent: "Show the tide" } },
    });
    const { unmount } = show([coding()]);
    expect(
      screen.getByRole("listitem", { name: "Show the tide" }),
    ).toHaveTextContent("Not started");
    unmount();
    show([coding()], "c1");
    expect(
      within(screen.getByRole("banner")).getByTitle(/Not started/),
    ).toBeInTheDocument();
  });
});

describe("a change that is not on this computer", () => {
  const theirs = coding({ coder: { personId: "cole", harness: "codex-acp" } });

  it("is not taken from anybody by opening it", async () => {
    show([theirs], "c1");
    expect(
      screen.getByText("Cole Reed is coding this with Codex"),
    ).toBeVisible();
    expect(screen.getByText(/they can no longer send it/)).toBeVisible();
    expect(startWork).not.toHaveBeenCalled();

    await userEvent.click(button("Take it over"));
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({
        change: theirs,
        words: "Go on with “Show the tide”",
      }),
    );
  });

  it("says why the product manager has to stop first", () => {
    show([change({ status: "building" })], "c1");
    expect(screen.getByText(/product manager is building it/i)).toBeVisible();
    noButton(/Start|Take it over/);
  });
});

describe("getting ready", () => {
  it("shows the person's words at once, and what it waits for", () => {
    usePreparing.setState({
      c1: { words: "Show the tide", step: "folder", failure: null },
    });
    showWork({ title: "Tide" }, { sessionId: "", folder: "", unsent: "Show" });
    expect(screen.getByText("Show the tide")).toBeVisible();
    expect(
      screen
        .getAllByRole("listitem")
        .find((line) => line.getAttribute("aria-current") === "step"),
    ).toHaveTextContent("Making a folder for it");
    noButton("Deploy");
  });

  it("offers to sign in and to try again with the same words", async () => {
    usePreparing.setState({
      c1: {
        words: "Show the tide",
        step: "agent",
        failure: {
          title: "Nobody is signed in to Claude Code on this computer",
          detail: "",
          needsSignIn: true,
        },
      },
    });
    showWork({}, { sessionId: "", unsent: "Show the tide" });
    expect(button("Sign in")).toBeVisible();
    await waitFor(() => expect(button("Try again")).toBeEnabled());
    await userEvent.click(button("Try again"));
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({ words: "Show the tide", agreed: false }),
    );
  });

  it("looks again who is signed in when a start failed for that", async () => {
    showWork({}, { sessionId: "", unsent: "Show the tide" });
    expect(runDoctor).not.toHaveBeenCalled();
    act(() =>
      usePreparing.setState({
        c1: {
          words: "Show the tide",
          step: "agent",
          failure: { title: "Nobody is", detail: "", needsSignIn: true },
        },
      }),
    );
    await waitFor(() => expect(runDoctor).toHaveBeenCalled());
  });

  it("shows the files that run by themselves, and goes on only after a yes to them", async () => {
    usePreparing.setState({
      c1: {
        words: "Show the tide",
        step: "folder",
        failure: {
          title: "These files run commands on your computer by themselves",
          detail: "",
          needsSignIn: false,
          runs: [hook],
        },
      },
    });
    showWork({}, { sessionId: "", unsent: "Show the tide" });
    const page = screen.getByRole("alert");
    expect(page).toHaveTextContent("run commands on your computer");
    expect(page).toHaveTextContent(hook.path);
    expect(within(page).getByText("+a hook")).toBeVisible();
    // One of these files says how it is shown, so that waits for the same yes.
    useSideChoices.setState({ previewOn: { boats: true } });
    await waitFor(() => expect(tryout.hasTryout).toHaveBeenCalled());
    await act(async () => {});
    expect(tryout.startTryout).not.toHaveBeenCalled();

    await waitFor(() => expect(button("I looked, go on")).toBeEnabled());
    expect(startWork).not.toHaveBeenCalled();
    await userEvent.click(button("I looked, go on"));
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({ words: "Show the tide", agreed: true }),
    );
  });

  it("lets nobody write to the agent before they looked at those files", async () => {
    talkedIn();
    usePreparing.setState({
      c1: {
        words: "Go on",
        step: "folder",
        failure: {
          title: "These files run commands on your computer by themselves",
          detail: "",
          needsSignIn: false,
          runs: [hook],
        },
      },
    });
    showWork({}, { unsent: "Go on" });
    expect(screen.getByRole("alert")).toHaveTextContent(hook.path);
    expect(screen.getByText("The conversation s1")).toBeVisible();
    expect(screen.getByText("The agent is not ready yet")).toBeVisible();
    await act(async () => {});
    expect(loadSessionMessagesAndPrepare).not.toHaveBeenCalled();

    act(() => {
      changeWork("c1", { unsent: undefined });
      usePreparing.setState({}, true);
    });
    expect(screen.queryByText("The agent is not ready yet")).toBeNull();
  });

  it("offers nobody to go on with a change that was dropped before an agent had it", async () => {
    showWork(
      { status: "dropped" },
      { sessionId: "", folder: "", unsent: "Show the tide on the big map" },
    );
    expect(screen.getByText("Show the tide on the big map")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("It was dropped");
    await act(async () => {});
    noButton("Go on");
  });

  it("still has the words after HQ was closed in the middle", async () => {
    showWork({}, { sessionId: "", folder: "", unsent: "Show the tide" });
    expect(
      screen.getByText("HQ was closed before the agent got this"),
    ).toBeVisible();
    await waitFor(() => expect(button("Go on")).toBeEnabled());
  });
});

describe("a change on this computer", () => {
  it("shows the conversation below one line with everything to do", async () => {
    showWork();
    expect(await screen.findByText("The conversation s1")).toBeVisible();
    const header = screen.getByRole("banner");
    expect(header).toHaveTextContent("Boats");
    expect(header).toHaveTextContent("Build");
    expect(header).toHaveTextContent("Show the tide");
    expect(within(header).getByTitle(/Your turn/)).toBeInTheDocument();
    // Permissions live in the composer toolbar, not the header.
    expect(
      within(screen.getByTestId("composer-toolbar-accessory")).getByRole(
        "button",
        { name: "Changes files, asks for the rest" },
      ),
    ).toBeVisible();
    expect(
      within(header).queryByRole("button", {
        name: "Changes files, asks for the rest",
      }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(button("Deploy")).toBeEnabled());
    expect(
      within(header).getByRole("button", { name: /^Sidebar/ }),
    ).toBeVisible();
    noButton("Terminal");
    // Nothing is said below it while it is simply being coded.
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(git.getChangesSince).toHaveBeenCalledWith(
      work.folder,
      "origin/trunk",
    );
  });

  it("hides Send while working and does not show a duplicate Stop the agent button in the header", async () => {
    showWork();
    act(() => useChatStore.getState().setChatState("s1", "thinking"));
    noButton("Stop the agent");
    expect(button("Deploy")).toBeDisabled();
    expect(
      within(screen.getByRole("banner")).getByTitle(/Working/),
    ).toBeInTheDocument();
  });

  it("shows files and lines beside the conversation", async () => {
    showWork();
    await userEvent.click(
      await screen.findByRole("button", { name: /3 added, 1 removed/ }),
    );
    const panel = within(
      screen.getByRole("complementary", { name: "Beside the conversation" }),
    );
    await userEvent.click(panel.getByRole("tab", { name: "Changes" }));
    const changes = panel.getByRole("tabpanel", { name: /^Changes/ });
    expect(changes).toHaveTextContent("src/map.ts");
    expect(within(changes).getByText("+tide")).toBeVisible();
    const conversation = screen.getByText("The conversation s1");
    expect(conversation).toBeVisible();
    // There is no room in a test page, so the panel lies over it.
    expect(conversation.closest("[inert]")).not.toBeNull();
    await userEvent.click(
      panel.getByRole("button", { name: "Close the panel" }),
    );
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(conversation.closest("[inert]")).toBeNull();
  });

  it("opens a document from the changes, and code only by its lines", async () => {
    git.getChangesSince.mockResolvedValue([
      file,
      { ...file, path: "docs/tide.md" },
      { ...file, path: "docs/old.md", isDeleted: true },
    ]);
    showWork();
    await userEvent.click(
      await screen.findByRole("button", { name: /9 added/ }),
    );
    await userEvent.click(screen.getByRole("tab", { name: "Changes" }));
    noButton("Open src/map.ts");
    noButton("Open docs/old.md");
    await userEvent.click(button("Open docs/tide.md"));
    expect(screen.getByRole("tab", { name: /tide\.md/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("opens the running app in the person's browser where HQ cannot show pages, and only once", async () => {
    const url = "http://localhost:5173";
    const starting = { url, state: "starting", log: "With the real data" };
    tryout.startTryout.mockImplementation(async () => {
      tryout.getTryout.mockResolvedValue(starting);
      return starting;
    });
    showWork();
    await userEvent.click(screen.getByRole("button", { name: /^Sidebar/ }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(await screen.findByText(/With the real data/)).toBeVisible();
    expect(openExternalUrl).not.toHaveBeenCalled();
    tryout.getTryout.mockResolvedValue({ url, state: "running", log: "Ready" });
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledWith(url), {
      timeout: 3_000,
    });
    expect(openExternalUrl).toHaveBeenCalledOnce();
  });

  it("deploys in one click from the header using Launch now by default", async () => {
    useChatStore.setState({
      messagesBySession: {
        s1: [
          {
            id: "m1",
            role: "assistant",
            created: 1,
            content: [{ type: "text", text: "The map shows the tide." }],
          },
        ],
      },
    });
    sendWork.mockResolvedValue(true);
    showWork();
    await waitFor(() => expect(button("Deploy")).toBeEnabled());
    await userEvent.click(button("Deploy"));
    await waitFor(() =>
      expect(sendWork).toHaveBeenCalledWith(
        expect.objectContaining({ id: "c1" }),
        {
          title: "Show the tide",
          what: "The map shows the tide.",
          tryIt: "",
        },
        "trunk",
        [],
        "now",
      ),
    );
    expect(screen.queryByRole("dialog", { name: "Deploy" })).toBeNull();
  });

  it("sends the words the person read, which begin with the agent's own", async () => {
    useChatStore.setState({
      messagesBySession: {
        s1: [
          {
            id: "m1",
            role: "assistant",
            created: 1,
            content: [
              { type: "text", text: "I look at the map first." },
              {
                type: "toolRequest",
                id: "t",
                name: "Read",
                arguments: {},
                status: "completed",
              },
              { type: "text", text: "The map shows the tide." },
            ],
          },
        ],
      },
    });
    sendWork.mockResolvedValue(true);
    showWork();
    await waitFor(() => expect(button("Deploy options")).toBeEnabled());
    await userEvent.click(button("Deploy options"));
    const dialog = screen.getByRole("dialog", { name: "Deploy" });
    expect(within(dialog).getByText("The map shows the tide.")).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "Edit" })).toBeVisible();
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /Title/ }),
      " on the map",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Deploy now" }),
    );
    expect(sendWork).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
      {
        title: "Show the tide on the map",
        what: "The map shows the tide.",
        tryIt: "",
      },
      "trunk",
      [],
      "now",
    );
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  describe("the dialog that sends it", () => {
    const openIt = async () => {
      await waitFor(() => expect(button("Deploy options")).toBeEnabled());
      await userEvent.click(button("Deploy options"));
      return screen.getByRole("dialog", { name: "Deploy" });
    };

    it("stays until it was sent, with the tick that was set", async () => {
      git.getChangesSince.mockResolvedValue([{ ...file, path: ".env" }]);
      showWork();
      const dialog = await openIt();
      await userEvent.click(
        within(dialog).getByRole("checkbox", { name: /often hold passwords/i }),
      );

      // The branch arrived on GitHub. Git needs a moment to compare with it.
      git.getChangesSince.mockReturnValue(new Promise(() => {}));
      act(() => {
        useParcels.setState({ c1: { step: "opening" } });
        changeWork("c1", { sent: "abc" });
      });
      expect(dialog).toBeInTheDocument();
      expect(
        within(dialog).getByRole("checkbox", { name: /often hold passwords/i }),
      ).toBeChecked();
    });

    it("still has what was typed after HQ started again", async () => {
      const { unmount } = showWork();
      const field = { name: /What people get from it/ };
      const first = await openIt();
      await userEvent.type(
        within(first).getByRole("textbox", field),
        "Open the map",
      );
      unmount();
      // What stands in the memory only is gone then.
      useParcels.setState({}, true);
      usePulling.setState({}, true);
      show([coding()], "c1");
      const reopened = await openIt();
      expect(within(reopened).getByText("Open the map")).toBeVisible();
      await userEvent.click(
        within(reopened).getByRole("button", { name: "Edit" }),
      );
      expect(within(reopened).getByRole("textbox", field)).toHaveValue(
        "Open the map",
      );
    });

    it("hands a refusal to the agent only when the agent can put it right", async () => {
      useParcels.setState({ c1: { failure: "A check of the project failed" } });
      showWork();
      const dialog = await openIt();
      const hand = { name: "Hand it to the agent" };
      expect(within(dialog).getByRole("button", hand)).toBeVisible();
      act(() =>
        useParcels.setState({
          c1: { failure: "Somebody else went on with it", isLost: true },
        }),
      );
      expect(dialog).toHaveTextContent("Somebody else went on with it");
      expect(within(dialog).queryByRole("button", hand)).toBeNull();
    });

    it("remembers the chosen launch mode and keeps transient errors open for retry", async () => {
      sendWork.mockImplementation(async () => {
        useParcels.setState({
          c1: { failure: "GitHub took too long to answer" },
        });
        return false;
      });
      showWork();
      const dialog = await openIt();
      await userEvent.click(
        within(dialog).getByRole("button", { name: /Auto-launch/ }),
      );
      expect(useLocalWork.getState().launchMode).toBe("whenReady");
      await userEvent.type(
        within(dialog).getByRole("textbox", { name: /What people get/ }),
        "The map shows the tide",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Deploy" }),
      );
      // Transient errors stay in the dialog instead of closing into an agent loop.
      expect(dialog).toBeInTheDocument();
      expect(dialog).toHaveTextContent("GitHub took too long to answer");
      expect(startWork).not.toHaveBeenCalled();
    });
  });

  it("says why it can not be sent while the files are not known", async () => {
    let fail = () => {};
    git.getChangesSince.mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error("“origin/trunk” is not known here"));
        }),
    );
    talkedIn();
    showWork();
    expect(button("Deploy")).toBeDisabled();
    expect(button("Deploy")).toHaveAttribute("title", "Looking at the files");
    await waitFor(() => expect(git.getChangesSince).toHaveBeenCalled());
    await act(async () => fail());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "“origin/trunk” is not known here",
    );
    expect(button("Deploy")).toBeDisabled();
    expect(button("Deploy")).toHaveAttribute(
      "title",
      "“origin/trunk” is not known here",
    );
  });

  it("says that nothing is different only when that is so", async () => {
    git.getChangesSince.mockResolvedValue([]);
    showWork();
    await waitFor(() =>
      expect(button("Deploy")).toHaveAttribute(
        "title",
        "Nothing is different yet",
      ),
    );
  });

  it("says that nobody goes on with it when it is taken off in the middle", async () => {
    showWork();
    await userEvent.click(button("More"));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Take it off this computer" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Nobody goes on with it then, until somebody starts it again",
    );
  });

  it("stops the agent when it is dropped, and not before the server agreed", async () => {
    showWork();
    act(() => useChatStore.getState().setChatState("s1", "thinking"));
    await userEvent.click(button("More"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Drop it" }));
    const dialog = screen.getByRole("dialog", { name: "Drop it?" });
    const drop = within(dialog).getByRole("button", { name: "Drop it" });

    vi.mocked(callHqServer).mockRejectedValueOnce(new Error("Not now"));
    await userEvent.click(drop);
    expect(await within(dialog).findByText("Not now")).toBeVisible();
    expect(stopSession).not.toHaveBeenCalled();

    await userEvent.click(drop);
    await waitFor(() => expect(stopSession).toHaveBeenCalledWith("s1"));
    // Nothing has to tell the person later that they lost it.
    expect(useLocalWork.getState().work.c1.claim).toBe("");
  });

  /** Pressed, and the server agreed. */
  async function dropped() {
    await userEvent.click(button("More"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Drop it" }));
    const dialog = screen.getByRole("dialog", { name: "Drop it?" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Drop it" }),
    );
    await waitFor(() => expect(useLocalWork.getState().work.c1.claim).toBe(""));
    await act(async () => {});
  }

  it("stops an agent that was still being called when its change was dropped", async () => {
    let isThere = () => {};
    whenPrepared.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        isThere = resolve;
      }),
    );
    showWork();
    await dropped();
    act(() => useChatStore.getState().setChatState("s1", "thinking"));
    expect(stopSession).not.toHaveBeenCalled();
    await act(async () => isThere());
    expect(stopSession).toHaveBeenCalledWith("s1");
  });

  it("leaves an agent that is idle alone when its change is dropped", async () => {
    showWork();
    await dropped();
    // Stopping it would leave the conversation marked as being stopped, for good.
    expect(stopSession).not.toHaveBeenCalled();
  });

  it("goes on in a new conversation when the old one is no longer here", async () => {
    useChatSessionStore.setState({ sessions: [] });
    openStoredSession.mockRejectedValue(
      Object.assign(new Error("Resource not found"), {
        data: "Session not found: s1",
      }),
    );
    act(() => {
      showTab("c1", "changes");
      useBrowser.setState({ has: true });
    });
    showWork();
    const goOn = await screen.findByRole("button", {
      name: "Go on in a new conversation",
    });
    // There is no message box that could take what somebody marks up.
    expect(screen.queryByRole("button", { name: "Mark up" })).toBeNull();
    await userEvent.click(goOn);
    expect(startWork).toHaveBeenCalledOnce();
  });

  it("asks before it calls the agent again beside files that run by themselves", async () => {
    git.getChangesLike.mockResolvedValue([hook]);
    showWork();
    const page = await screen.findByRole("alert");
    expect(page).toHaveTextContent(hook.path);
    expect(within(page).getByText("+a hook")).toBeVisible();
    // Neither by itself nor by a word that is written to it.
    expect(loadSessionMessagesAndPrepare).not.toHaveBeenCalled();
    expect(screen.queryByText("The conversation s1")).toBeNull();

    await userEvent.click(button("I looked, go on"));
    expect(await screen.findByText("The conversation s1")).toBeVisible();
    expect(loadSessionMessagesAndPrepare).toHaveBeenCalledOnce();
    expect(startWork).not.toHaveBeenCalled();
  });

  it("asks for nothing that the person looked at in another place meanwhile", async () => {
    git.getChangesLike.mockResolvedValue([hook]);
    showWork();
    expect(await screen.findByRole("alert")).toHaveTextContent(hook.path);
    act(() => void ask("c1", [hook]));
    await act(() => useQuestions.getState().c1.give(true));
    expect(await screen.findByText("The conversation s1")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Deploy")).toBeEnabled();
  });

  it("shows nothing and sends nothing before the same yes, because both run files of the folder", async () => {
    let looked = (_files: object[]) => {};
    git.getChangesLike.mockReturnValueOnce(
      new Promise((resolve) => {
        looked = resolve;
      }),
    );
    // It was shown before in this product, so it starts by itself as soon as it may.
    useSideChoices.setState({ previewOn: { boats: true } });
    showWork();
    await screen.findByRole("button", { name: /3 added/ });
    // While Git looks, and then while the files wait for the person.
    expect(button("Deploy")).toBeDisabled();
    expect(screen.getByText("Opening the conversation")).toBeVisible();
    git.getChangesLike.mockResolvedValue([hook]);
    await act(async () => looked([hook]));
    expect(await screen.findByRole("alert")).toHaveTextContent(hook.path);
    expect(button("Deploy")).toBeDisabled();
    expect(button("Deploy")).toHaveAttribute(
      "title",
      "Its files have to be looked at first",
    );
    expect(tryout.startTryout).not.toHaveBeenCalled();

    await userEvent.click(button("I looked, go on"));
    await waitFor(() => expect(button("Deploy")).toBeEnabled());
    expect(await screen.findByText("The conversation s1")).toBeVisible();
    expect(screen.queryByText("The agent is not ready yet")).toBeNull();
  });

  it("takes the yes of Preview for the conversation and for Send as well", async () => {
    git.getChangesLike.mockResolvedValue([hook]);
    const url = "http://localhost:5173";
    tryout.startTryout.mockResolvedValue({ url, state: "starting", log: "" });
    showWork();
    await screen.findByRole("alert");
    // An agent that was picked meanwhile waits for the same files.
    act(() => void ask("c1", [hook]));
    await act(() => useQuestions.getState().c1.give(false));
    await userEvent.click(screen.getByRole("button", { name: /^Sidebar/ }));
    const panel = within(screen.getByRole("complementary"));
    await userEvent.click(
      await panel.findByRole("button", { name: "Show it" }),
    );
    const goOn = { name: "I looked, go on" };
    await userEvent.click(await panel.findByRole("button", goOn));
    expect(await screen.findByText("The conversation s1")).toBeVisible();
    await waitFor(() => expect(button("Deploy")).toBeEnabled());
    expect(tryout.startTryout).toHaveBeenCalledOnce();
    expect(useQuestions.getState()).toEqual({});
  });

  it("goes on with Preview once the same files were looked at beside it", async () => {
    git.getChangesLike.mockResolvedValue([hook]);
    const url = "http://localhost:5173";
    tryout.startTryout.mockResolvedValue({ url, state: "starting", log: "" });
    showWork();
    const page = within(await screen.findByRole("alert"));
    await userEvent.click(screen.getByRole("button", { name: /^Sidebar/ }));
    const panel = within(screen.getByRole("complementary"));
    await userEvent.click(
      await panel.findByRole("button", { name: "Show it" }),
    );
    const goOn = { name: "I looked, go on" };
    expect(await panel.findByRole("button", goOn)).toBeVisible();
    expect(tryout.startTryout).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", goOn));
    await waitFor(() => expect(tryout.startTryout).toHaveBeenCalledOnce());
    expect(panel.queryByRole("button", goOn)).toBeNull();
  });

  it("does not call the agent when nobody can know what is in the folder", async () => {
    git.getChangesLike.mockRejectedValue(new Error("Git hung up"));
    showWork();
    expect(
      await screen.findByText("The conversation did not open"),
    ).toBeVisible();
    expect(loadSessionMessagesAndPrepare).not.toHaveBeenCalled();
    expect(button("Deploy")).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /^Sidebar/ }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Show it" }),
    );
    expect(
      await screen.findByText(/Git hung up/, { selector: "aside *" }),
    ).toBeVisible();
    expect(tryout.startTryout).not.toHaveBeenCalled();
    await userEvent.click(button("Close the panel"));
    git.getChangesLike.mockResolvedValue([]);
    await userEvent.click(button("Try again"));
    expect(await screen.findByText("The conversation s1")).toBeVisible();
  });

  it("offers the files again that nobody wanted to look at when an agent was picked", async () => {
    talkedIn();
    showWork();
    act(() => void ask("c1", [hook]));
    // The question itself is in front of the page (host.test.tsx).
    expect(screen.queryByText(/No agent was started/)).toBeNull();
    await act(() => useQuestions.getState().c1.give(false));
    expect(screen.getByText(/No agent was started/)).toBeVisible();
    // Everything else that would run one of them waits for the same answer.
    expect(screen.getByText("The agent is not ready yet")).toBeVisible();
    expect(button("Deploy")).toBeDisabled();
    await userEvent.click(button("Look at them"));
    expect(useQuestions.getState().c1).toMatchObject({
      files: [hook],
      isOpen: true,
    });
    await act(() => useQuestions.getState().c1.give(true));
    expect(screen.queryByText(/No agent was started/)).toBeNull();
    expect(screen.queryByText("The agent is not ready yet")).toBeNull();
    expect(button("Deploy")).toBeEnabled();
    expect(useLocalWork.getState().work.c1.agreedTo).toHaveLength(1);
  });

  it("holds back what was open already when such files come up", async () => {
    talkedIn();
    showWork();
    await waitFor(() => expect(button("Deploy")).toBeEnabled());
    await userEvent.click(button("Deploy"));
    const send = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Deploy now",
    });
    await userEvent.type(
      screen.getByRole("textbox", { name: /What people get/ }),
      "The map shows the tide",
    );
    expect(send).toBeEnabled();
    act(() => void ask("c1", [hook]));
    await act(() => useQuestions.getState().c1.give(false));
    expect(send).toBeDisabled();
  });

  it("keeps what the change counts from, for a start that is not from this page", async () => {
    useLocalWork.setState({ work: { c1: work } });
    show([coding()], "c1", true, { ...repo, baseBranch: "trunk" });
    await waitFor(() =>
      expect(useLocalWork.getState().work.c1.baseBranch).toBe("trunk"),
    );
    expect(git.getChangesLike).toHaveBeenCalledWith(
      work.folder,
      "origin/trunk",
      expect.any(RegExp),
    );
  });

  it("says why a conversation did not open, and tries again", async () => {
    useChatSessionStore.setState({ sessions: [] });
    openStoredSession.mockRejectedValue(new Error("It hung up"));
    showWork();
    const page = await screen.findByRole("alert");
    expect(page).toHaveTextContent("The conversation did not open");
    expect(page).toHaveTextContent("It hung up");
    await userEvent.click(button("Try again"));
    await waitFor(() => expect(openStoredSession).toHaveBeenCalledTimes(2));
  });

  it("makes the folder again when somebody threw it away", async () => {
    system.pathExists.mockResolvedValue(false);
    showWork();
    await userEvent.click(
      await screen.findByRole("button", { name: "Make it again" }),
    );
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({
        how: { harness: "claude-acp", mode: "edits" },
        repoFolder: work.repoFolder,
      }),
    );
    noButton("Deploy");
  });
});

describe("after it was sent", () => {
  /** The strip. Below it another one says that the conversation is just being opened. */
  const status = () => screen.getAllByRole("status")[0];
  const PROBLEM = {
    id: "tests",
    text: "Tests on GitHub",
    detail: "map opens fast",
    state: "problem",
  } as const;
  const OK = { ...PROBLEM, detail: "", state: "ok" } as const;

  it("waits for the tests, and does not offer to send the same again", async () => {
    git.getChangesSince.mockImplementation(async (_folder, since) =>
      since === "abc" ? [] : [file],
    );
    showWork({ ...sent, status: "building" }, { sent: "abc" });
    expect(status()).toHaveTextContent("the tests run on GitHub");
    await screen.findByRole("button", { name: /3 added/ });
    expect(button("Deployed")).toBeDisabled();
  });

  it("hands what the tests found to the agent in the same conversation", async () => {
    showWork({ ...sent, status: "ready", checks: [PROBLEM] }, { sent: "abc" });
    expect(status()).toHaveTextContent("map opens fast");
    await userEvent.click(button("Hand it to the agent"));
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({
        change: expect.objectContaining({ id: "c1" }),
        words:
          "Put right what the checks found:\n- Tests on GitHub: map opens fast",
      }),
    );
  });

  it("offers Merge only to who may decide", async () => {
    const ready = coding({ ...sent, status: "ready", checks: [OK] });
    useLocalWork.setState({ work: { c1: { ...work, sent: "abc" } } });
    const { unmount } = show([ready], "c1");
    await userEvent.click(button("Merge"));
    expect(screen.getByRole("dialog", { name: "Merge it?" })).toBeVisible();
    unmount();

    show([ready], "c1", false);
    noButton("Merge");
    expect(status()).toHaveTextContent("can merge it");
  });

  it("offers Merge only where HQ may still change the repo", async () => {
    const read: ProductRepo = { ...repo, access: "read" };
    for (const check of [OK, PROBLEM]) {
      useLocalWork.setState({ work: { c1: { ...work, sent: "abc" } } });
      const ready = coding({ ...sent, status: "ready", checks: [check] });
      const { unmount } = show([ready], "c1", true, read);
      noButton("Merge");
      expect(button("Open in GitHub")).toBeVisible();
      if (check === OK)
        expect(status()).toHaveTextContent("once you merge it on GitHub");
      unmount();
    }
  });

  it("says what is still open before somebody merges it", async () => {
    const limits = {
      id: "limits",
      text: "Look at these files closely",
      detail: ".claude/settings.json. It runs by itself",
      state: "unknown",
    } as const;
    const again = { ...OK, detail: "Still running: Board", state: "waiting" };
    showWork(
      { ...sent, status: "ready", checks: [again as typeof OK, limits] },
      { sent: "abc" },
    );
    expect(status()).toHaveTextContent("Some checks are still going");
    await userEvent.click(button("Merge"));
    const dialog = screen.getByRole("dialog", { name: "Merge it anyway?" });
    expect(dialog).toHaveTextContent(limits.detail);
    expect(dialog).toHaveTextContent(again.detail);
  });

  it("calls nothing passed that was never checked", async () => {
    showWork({ ...sent, status: "ready", checks: [] }, { sent: "abc" });
    expect(status()).toHaveTextContent("Nothing was checked");
    await userEvent.click(button("Merge"));
    const dialog = screen.getByRole("dialog", { name: "Merge it anyway?" });
    expect(dialog).toHaveTextContent("Nothing was checked");
  });

  it("looks at GitHub when somebody may have merged it there", () => {
    const looks = () =>
      vi
        .mocked(callHqServer)
        .mock.calls.filter(([, path]) => path.endsWith("/changes/c1/look"))
        .length;
    showWork({ ...sent, status: "ready", checks: [OK] }, { sent: "abc" });
    expect(looks()).toBe(1);
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(looks()).toBe(2);
  });

  it("does not make a folder again for a change that is merged", async () => {
    system.pathExists.mockImplementation(async (path) => path !== work.folder);
    showWork({ ...sent, status: "merged", mergedAt: NOW }, { sent: "abc" });
    await waitFor(() =>
      expect(git.getChangesSince).toHaveBeenCalledWith(work.folder, "abc"),
    );
    await act(async () => {});
    noButton("Make it again");
    expect(status()).toHaveTextContent("It is merged");
    // What was in the folder is gone with it, so there is nothing to say about that.
    expect(status()).not.toHaveTextContent("never sent");
    expect(button("Take it off this computer")).toBeVisible();
  });

  it("says who has it now, also when its folder is gone", async () => {
    system.pathExists.mockResolvedValue(false);
    showWork({ coder: { personId: "cole", harness: "codex-acp" } });
    await userEvent.click(screen.getByRole("button", { name: /^Sidebar/ }));
    await userEvent.click(screen.getByRole("tab", { name: "Changes" }));
    expect(
      await screen.findByText("This change has no folder on this computer"),
    ).toBeVisible();
    noButton("Make it again");
    expect(status()).toHaveTextContent("Cole Reed goes on with this now");
  });

  it("says that the product manager has it, in the words of every other page", () => {
    showWork({ coder: null, status: "building" });
    expect(status()).toHaveTextContent(
      "The product manager goes on with this now",
    );
  });

  it("ends the conversation once it is merged, says what never went with it, and starts a new change when a follow-up message is sent", async () => {
    startWork.mockResolvedValueOnce({
      changeId: "c2",
      prepared: Promise.resolve(true),
    });
    showWork({ ...sent, status: "merged", mergedAt: NOW }, { sent: "abc" });
    expect(await screen.findByText(/^This change is finished/)).toBeVisible();
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        "4 changed lines were never sent and can not go with it any more",
      ),
    );
    noButton(/^Deploy$/);
    await userEvent.click(button("Send follow-up in composer"));
    await waitFor(() =>
      expect(startWork).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: "boats",
          change: null,
          words: "Follow-up from merged composer",
        }),
      ),
    );
    expect(useProducts.getState().place).toMatchObject({
      tab: "code",
      codingId: "c2",
    });
    await userEvent.click(button("Start a new one"));
    expect(useProducts.getState().place).toMatchObject({
      tab: "code",
      codingId: undefined,
    });
  });

  it("leaves the conversation open while there is something to do", async () => {
    showWork({ ...sent, status: "ready", checks: [PROBLEM] }, { sent: "abc" });
    expect(await screen.findByText("The conversation s1")).toBeVisible();
    expect(screen.queryByText(/^This change is finished/)).toBeNull();
  });

  it("says who has it now, and takes it back only when it is pressed", async () => {
    showWork({ coder: { personId: "cole", harness: "codex-acp" } });
    expect(status()).toHaveTextContent("Cole Reed goes on with this now");
    noButton("Deploy");
    expect(startWork).not.toHaveBeenCalled();
    await userEvent.click(button("Take it back"));
    expect(startWork).toHaveBeenCalledOnce();
  });

  it("asks before the folder goes, and says what was never sent", async () => {
    cleanUp.mockResolvedValue(undefined);
    git.getChangesSince.mockImplementation(async (_folder, since) =>
      since === "abc" ? [{ ...file, added: 1, removed: 0 }] : [file],
    );
    showWork({ ...sent, status: "live", liveAt: NOW }, { sent: "abc" });
    await userEvent.click(button("Take it off this computer"));
    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(/1 changed line in it was never sent/),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent("Nobody goes on with it then");
    expect(cleanUp).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Take it off" }),
    );
    expect(cleanUp).toHaveBeenCalledWith("c1");
  });

  it("pulls latest from the base branch and offers to hand conflicts to the agent", async () => {
    talkedIn();
    git.pullBaseBranch.mockResolvedValueOnce({
      updated: true,
      baseSha: "def456",
      conflicts: ["src/map.ts"],
    });
    showWork();
    await userEvent.click(
      await screen.findByRole("button", { name: "Pull trunk" }),
    );
    expect(git.pullBaseBranch).toHaveBeenCalledWith(work.folder, "trunk");
    expect(
      await screen.findByText(
        /Pulled latest from trunk, but 1 file had conflicts: src\/map\.ts\./,
      ),
    ).toBeVisible();
    await userEvent.click(button("Hand conflicts to the agent"));
    expect(startWork).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: "boats",
        words: expect.stringContaining("src/map.ts"),
      }),
    );
  });
});
