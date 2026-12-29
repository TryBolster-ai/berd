import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BolsterHqApp } from "../../BolsterHqApp";
import { CommandPalette } from "../../components/CommandPalette";
import { HqDialog } from "../../components/HqDialog";
import { CompetitorsPage } from "../../products/health/CompetitorsPage";
import { ProductNeeds } from "../../products/ProductNeeds";
import { RepoList } from "../../products/setup/Repos";
import { SightCard } from "../../products/setup/SightCard";
import type { ProductDetail, ProductRepo } from "../../products/types";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPerson } from "../../types";
import type { Connector, Workflow } from "../../workflows/types";
import { useWorkflows } from "../../workflows/useWorkflows";
import { WorkflowsView } from "../../workflows/WorkflowsView";
import { AppCard } from "../AppCard";
import { AppWindow } from "../AppDialog";
import { PageNeeds } from "../AppNeeds";
import { AppsView } from "../AppsView";
import { marketApps } from "../market";
import type { OutsideApp } from "../types";
import { closeApp, openApp, useApps } from "../useApps";
import { OUTSIDE, setConnected, withConnected } from "./connected";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

const connectors: Connector[] = [
  {
    id: "hq",
    name: "Bolster HQ",
    description: "",
    connection: null,
    triggers: [
      { id: "form.submitted", name: "A form is sent", config: [], outputs: [] },
    ],
    actions: [
      { id: "post_message", name: "Post a message", input: [], outputs: [] },
    ],
  },
  {
    id: "github",
    name: "GitHub",
    description: "",
    connection: {},
    triggers: [],
    actions: [
      { id: "create_issue", name: "Create an issue", input: [], outputs: [] },
    ],
  },
];

/** What was changed on the server, how it answers that, and what it lists after it. null
    while it cannot say what is connected. */
let sent: string[];
let answer: () => Response | Promise<Response>;
let listed: OutsideApp[] | null;
let workflows: Workflow[];

beforeEach(() => {
  sent = [];
  workflows = [];
  answer = () => Response.json({ id: "c1", secret: null, secretName: "" });
  listed = OUTSIDE;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/api/v1/workflows"))
      return Response.json({ workflows, lists: [], connectors });
    if (init.method === "GET")
      return listed && url.endsWith("/api/v1/apps")
        ? Response.json({ apps: listed })
        : Response.json({ error: "Bad gateway" }, { status: 502 });
    sent.push(String(init.method));
    return answer();
  });
  useBolsterHqStore.setState({
    controlPlaneUrl: "http://hq.test",
    serverAuthenticated: true,
    commandPaletteOpen: false,
    sidebarItems: [],
    currentUserId: "ada",
    people: [
      { id: "ada", name: "Ada Cole", permissions: ["admin"] } as HqPerson,
    ],
  });
  useWorkflows.setState({ loaded: true, workflows, lists: [], connectors });
  setConnected({});
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const dialog = (name: string) => screen.getByRole("dialog", { name });
const noDialog = (name: string) =>
  expect(screen.queryByRole("dialog", { name })).not.toBeInTheDocument();
const withSecret = (id = "c1") =>
  Response.json({ id, secret: "made-up-secret", secretName: "Webhook secret" });
/** Nothing was ever read, as during an update of the server. */
const unread = () => {
  listed = null;
  useApps.setState({ loaded: false, failed: true, apps: [] });
};
const broken = { id: "a", name: "Old", status: "broken" } as const;
const working = { id: "b", name: "New" };

describe("a secret that is told once", () => {
  it("is shown when the list cannot be read after it, and not asked for again", async () => {
    const user = userEvent.setup();
    answer = () => withSecret();
    listed = null;
    render(<AppWindow />);
    act(() => openApp("github"));
    await user.type(screen.getByLabelText("Access token"), "made-up-token");
    await user.click(button("Connect"));
    expect(
      await screen.findByDisplayValue("made-up-secret"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Bad gateway")).not.toBeInTheDocument();
    noButton("Connect");
    // Once it is in the list, its own card shows it, and nothing shows it twice.
    listed = withConnected({ github: [{}] });
    await act(() => useApps.getState().refresh());
    expect(screen.getAllByDisplayValue("made-up-secret")).toHaveLength(1);
  });

  it("does not call something failed that was done", async () => {
    const user = userEvent.setup();
    setConnected({ github: [{}] });
    listed = null;
    render(<AppWindow />);
    act(() => openApp("github"));
    await user.click(button("Disconnect"));
    await user.click(button("Disconnect"));
    await waitFor(() => noButton("Keep it"));
    expect(sent).toEqual(["DELETE"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("is gone with its connection, and the form is back in the same window", async () => {
    const user = userEvent.setup();
    render(<AppWindow />);
    for (const id of ["bolster", "anthropic"]) {
      const answers = [Response.json({}), withSecret()];
      answer = () => answers.pop() as Response;
      listed = withConnected({ [id]: [{}] });
      act(() => openApp(id));
      if (id === "anthropic")
        await user.type(screen.getByLabelText("API key"), "made-up-key");
      await user.click(button("Connect"));
      await screen.findByDisplayValue("made-up-secret");
      listed = OUTSIDE;
      await user.click(button("Disconnect"));
      await user.click(button("Disconnect"));
      expect(
        await screen.findByRole("button", { name: "Connect" }),
      ).toBeInTheDocument();
      expect(screen.queryByDisplayValue("made-up-secret")).toBeNull();
      act(() => closeApp());
    }
  });

  /** Connects GitHub, and closes its window before the server has answered. */
  const connectAndClose = async (user: ReturnType<typeof userEvent.setup>) => {
    let answerNow = () => {};
    answer = () =>
      new Promise((resolve) => {
        answerNow = () => resolve(withSecret());
      });
    listed = withConnected({ github: [{}] });
    render(<AppWindow />);
    act(() => openApp("github"));
    await user.type(screen.getByLabelText("Access token"), "made-up-token");
    await user.click(button("Connect"));
    await user.click(button("Cancel"));
    noDialog("GitHub");
    return () => act(async () => answerNow());
  };

  it("opens the window again when it comes after that was closed", async () => {
    const user = userEvent.setup();
    const answerNow = await connectAndClose(user);
    await answerNow();
    expect(dialog("GitHub")).toBeInTheDocument();
    expect(screen.getByDisplayValue("made-up-secret")).toBeInTheDocument();
    await user.click(button("Done"));
    noDialog("GitHub");
    act(() => openApp("github"));
    expect(
      screen.queryByDisplayValue("made-up-secret"),
    ).not.toBeInTheDocument();
  });

  it("waits for the window that is open by then, which may be half filled in", async () => {
    const user = userEvent.setup();
    const answerNow = await connectAndClose(user);
    act(() => openApp("http"));
    await answerNow();
    expect(dialog("Any web address")).toBeInTheDocument();
    await user.click(button("Cancel"));
    expect(dialog("GitHub")).toBeInTheDocument();
    expect(screen.getByDisplayValue("made-up-secret")).toBeInTheDocument();
  });
});

describe("the keyboard", () => {
  it("stays in the window over a form, and goes back to the form after it", async () => {
    const user = userEvent.setup();
    answer = () => withSecret();
    listed = withConnected({ github: [{}] });
    render(
      <>
        <WorkflowsView channelId="general" />
        <AppWindow />
      </>,
    );
    await user.click(button("Add bug tracker"));
    expect(button("Add")).toBeDisabled();
    await user.click(button("Connect GitHub"));
    await user.type(screen.getByLabelText("Access token"), "made-up-token");
    await user.click(button("Connect"));
    await screen.findByLabelText("GitHub connection");
    const tracker = dialog("Add bug tracker");
    expect(tracker).not.toContainElement(
      document.activeElement as HTMLElement | null,
    );
    await user.keyboard("{Escape}");
    noDialog("GitHub");
    // The button it was on is gone with the need for it.
    expect(tracker).toBeInTheDocument();
    expect(screen.getByLabelText("GitHub connection")).toHaveFocus();
    expect(button("Add")).toBeEnabled();
  });

  it("does not start in a field that is folded away", () => {
    setConnected({
      github: [{ addresses: [{ name: "Webhook", url: "https://hq.test/in" }] }],
    });
    render(<AppWindow />);
    act(() => openApp("github"));
    expect(screen.getByDisplayValue("https://hq.test/in")).not.toHaveFocus();
    expect(button("Replace access token")).toHaveFocus();
  });

  it("closes the palette alone, and not what is under it", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(
      <>
        <HqDialog title="A form" onClose={close}>
          <input aria-label="Title" />
        </HqDialog>
        <CommandPalette />
      </>,
    );
    act(() => useBolsterHqStore.setState({ commandPaletteOpen: true }));
    await user.click(screen.getByPlaceholderText(/^Search or ask Bolton/));
    await user.keyboard("{Escape}");
    noDialog("Command palette");
    expect(close).not.toHaveBeenCalled();
  });

  it("is in the palette when that can be seen, also with an app open", async () => {
    await useBolsterHqStore.getState().resetWorkspaceData();
    useBolsterHqStore.setState({ hydrated: true, view: "myday" });
    render(<BolsterHqApp />);
    act(() => {
      openApp("github");
      useBolsterHqStore.setState({ commandPaletteOpen: true });
    });
    expect(
      dialog("GitHub").compareDocumentPosition(dialog("Command palette")),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("while HQ could not read what it is connected to", () => {
  const message = "HQ could not load what it is connected to.";

  it("says so where something is asked for, and opens that when it can", async () => {
    const user = userEvent.setup();
    unread();
    render(<AppWindow />);
    act(() => openApp("anthropic"));
    expect(screen.getByText(message)).toBeInTheDocument();
    await user.click(button("Try again"));
    expect(screen.getByText(message)).toBeInTheDocument();
    listed = OUTSIDE;
    await user.click(button("Try again"));
    expect(
      await screen.findByRole("dialog", { name: "Anthropic" }),
    ).toBeInTheDocument();
  });

  it("does not come up by itself later when it was closed", async () => {
    const user = userEvent.setup();
    unread();
    render(<AppWindow />);
    act(() => openApp("anthropic"));
    await user.keyboard("{Escape}");
    listed = OUTSIDE;
    await act(() => useApps.getState().refresh());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not say on the Apps page that there is nothing", () => {
    unread();
    useApps.setState({ pageMode: "marketplace" });
    render(<AppsView />);
    fireEvent.click(screen.getByText("Featured"));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText("Nothing here yet.")).not.toBeInTheDocument();
  });

  it("does not pass GitHub off as a website", () => {
    unread();
    render(<AppWindow />);
    act(() => openApp("github"));
    expect(dialog("GitHub")).toHaveTextContent(message);
    const github = marketApps([], []).find((a) => a.id === "github");
    if (!github) throw new Error("GitHub is not in the catalog");
    const { rerender } = render(<AppCard app={github} />);
    noButton("Pin GitHub to sidebar");
    // A server without it was read, so a website is all it is.
    act(() => useApps.setState({ loaded: true, failed: false }));
    rerender(<AppCard app={github} />);
    expect(button("Pin GitHub to sidebar")).toBeInTheDocument();
  });

  it("leaves no form empty, and keeps the connection a step has", async () => {
    const user = userEvent.setup();
    unread();
    const { unmount } = render(<WorkflowsView channelId="general" />);
    await user.click(button("Add bug tracker"));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(button("Add")).toBeDisabled();
    unmount();

    await editorWith("c7");
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText("Connection")).toHaveValue("c7");
    expect(screen.getByLabelText("Connection")).toHaveDisplayValue(
      "The one it uses now",
    );
  });
});

/** A workflow with one step at GitHub, open to be edited. */
async function editorWith(connectionId: string) {
  workflows = [
    {
      id: "w1",
      name: "Bugs",
      channelId: "general",
      enabled: true,
      ownerId: "ada",
      definition: {
        trigger: {
          connectorId: "hq",
          connectionId: null,
          type: "form.submitted",
          config: {},
          when: [],
        },
        steps: [
          {
            id: "issue",
            connectorId: "github",
            connectionId,
            action: "create_issue",
            input: {},
            when: [],
            onError: "stop",
          },
        ],
      },
    },
  ];
  render(<WorkflowsView channelId="general" />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
}

describe("which connection is used", () => {
  const options = (label: string) =>
    [...screen.getByLabelText<HTMLSelectElement>(label).options].map(
      (o) => o.text,
    );

  it("starts with one that works, and says which one does not", async () => {
    const user = userEvent.setup();
    setConnected({ github: [broken, working] });
    render(<WorkflowsView channelId="general" />);
    await user.click(button("Add bug tracker"));
    expect(screen.getByLabelText("GitHub connection")).toHaveValue("b");
    expect(options("GitHub connection")).toEqual([
      "Old (needs attention)",
      "New",
    ]);
    // With no other, the form stays and says what is wrong with it.
    act(() => setConnected({ github: [broken] }));
    expect(button("Fix GitHub")).toBeInTheDocument();
    expect(screen.getByLabelText("GitHub connection")).toHaveValue("a");
  });

  it("says at a step what is wrong with the one it uses", async () => {
    setConnected({
      github: [{ ...broken, note: "GitHub refused it." }, working],
    });
    await editorWith("a");
    expect(button("Fix GitHub")).toBeInTheDocument();
    expect(screen.getByText("GitHub refused it.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Connection"), {
      target: { value: "b" },
    });
    noButton("Fix GitHub");

    act(() => setConnected({ github: [broken] }));
    expect(screen.getByText("The GitHub connection is gone")).toBeVisible();
    expect(screen.getByLabelText("Connection")).toHaveDisplayValue(
      "One that is gone",
    );
    // Connecting another one is not what repairs it.
    noButton("Connect GitHub");
  });

  it("has to be named by a person from the second one on", async () => {
    const user = userEvent.setup();
    setConnected({ github: [{ name: "GitHub" }] });
    render(<AppWindow />);
    act(() => openApp("github"));
    await user.click(button("Connect another"));
    expect(screen.getByLabelText(/^Name/)).toHaveValue("");
    await user.type(screen.getByLabelText("Access token"), "made-up-token");
    await user.click(button("Connect"));
    expect(sent).toEqual([]);
    await user.type(screen.getByLabelText(/^Name/), "The other one");
    await user.click(button("Connect"));
    await waitFor(() => expect(sent).toEqual(["POST"]));
  });

  it("is opened and not repaired when the server was started with it", async () => {
    const user = userEvent.setup();
    setConnected({ openai: [{ status: "broken", fixed: true }] });
    render(<PageNeeds page="routines" />);
    noButton("Fix OpenAI");
    await user.click(button("Open OpenAI"));
    expect(useApps.getState().opened).toEqual(["openai"]);
    act(closeApp);
  });
});

describe("a product", () => {
  const repo = (id: string, connectionId: string): ProductRepo => ({
    id,
    repo: `acme/${id}`,
    connectionId,
    access: "change",
    baseBranch: "main",
    liveBranch: "main",
    folders: [],
    note: "",
    isHq: false,
  });
  const detailWith = (...repos: ProductRepo[]) =>
    ({
      product: {
        id: "p1",
        name: "Visits",
        repos,
        usage: [],
        mayDecide: true,
        stage: "on",
      },
      competitors: { readAt: null, names: [], rows: [] },
      routines: [],
      people: [],
      busy: null,
    }) as unknown as ProductDetail;
  const show = (detail: ProductDetail) =>
    render(
      <>
        <ProductNeeds product={detail.product} />
        <RepoList product={detail.product} />
        <SightCard detail={detail} />
      </>,
    );

  it("needs the connections of its own repos, not just any", () => {
    setConnected({ github: [broken, working], anthropic: [{}] });
    const { unmount } = show(detailWith(repo("web", "a"), repo("api", "b")));
    expect(button("Fix GitHub")).toBeInTheDocument();
    expect(
      screen.getAllByText("Its GitHub connection needs attention."),
    ).toHaveLength(1);
    expect(screen.getByText(/It cannot read acme\/web,/)).toBeInTheDocument();
    unmount();

    show(detailWith(repo("api", "b")));
    noButton(/GitHub/);
    expect(
      screen.getByText("The code, pull requests and checks of 1 repo."),
    ).toBeInTheDocument();
  });

  it("says that a connection is gone, also after GitHub was connected again", async () => {
    const user = userEvent.setup();
    setConnected({ github: [working], anthropic: [{}] });
    show(detailWith(repo("web", "before")));
    expect(screen.getByText("The GitHub connection is gone")).toBeVisible();
    noButton(/^(Connect|Fix) GitHub/);
    expect(screen.queryByText("Give it a repo to read.")).toBeNull();
    expect(
      screen.getByText("Its GitHub connection is gone. Choose another one."),
    ).toBeInTheDocument();
    await user.click(button("Change web"));
    expect(screen.getByLabelText("GitHub connection")).toHaveValue("b");
  });

  it("looks at competitors only with Anthropic, and can be filled in without", () => {
    setConnected({ openai: [{}] });
    render(<CompetitorsPage detail={detailWith()} wide />);
    expect(button("Connect Anthropic")).toBeInTheDocument();
    expect(button("Check now")).toBeDisabled();
    expect(button("Fill it in yourself")).toBeEnabled();
    act(() => setConnected({ anthropic: [{}] }));
    noButton("Connect Anthropic");
    expect(button("Check now")).toBeEnabled();
  });
});
