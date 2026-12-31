import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BolsterHqApp } from "../BolsterHqApp";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* Nothing has a size here, so a list that draws only what is on the screen would
   draw nothing. That is tried in a browser. */
vi.mock("../files/drive/useOuterRows", () => ({
  useOuterRows: (_list: unknown, count: number) => ({
    height: 0,
    show: () => {},
    lines: Array.from({ length: count }, (_, index) => ({ index, top: 0 })),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    message: vi.fn(),
    error: vi.fn(),
  },
}));

describe("Bolster HQ workspace", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await act(async () => {
      await useBolsterHqStore.getState().resetWorkspaceData();
      useBolsterHqStore.setState({
        hydrated: true,
        view: "canvas",
        isOnline: true,
        simulateOffline: false,
        outbox: [],
        sidePanelOpen: false,
        activeThread: null,
        commandPaletteOpen: false,
      });
    });
  });

  it("shows nobody until it knows whose workspace to open", async () => {
    useBolsterHqStore.setState({ hydrated: false });
    render(<BolsterHqApp />);
    expect(screen.getByRole("status")).toHaveTextContent("Opening Bolster HQ…");
    expect(screen.queryByText(/Sarah|Devon|@coder/)).not.toBeInTheDocument();

    // It opens by itself, once it has looked.
    expect(await screen.findByText("Bolster HQ")).toBeInTheDocument();
    expect(screen.queryByText("Opening Bolster HQ…")).not.toBeInTheDocument();
  });

  it("renders HQ canvas org chart with crew hiring and no bottom canvas composer", () => {
    render(<BolsterHqApp />);
    expect(screen.getByText("Bolster HQ")).toBeInTheDocument();
    expect(screen.getByText("Org chart")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Add agent or crew/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText(
        "Message @coder, @sarah, or anyone on the canvas…",
      ),
    ).not.toBeInTheDocument();
  });

  it("queues channel messages offline in outbox and flushes automatically on reconnect", async () => {
    const user = userEvent.setup();
    render(<BolsterHqApp />);

    // Navigate to #q1-checkout-launch
    await user.click(
      await screen.findByRole("button", { name: /^q1-checkout-launch/i }),
    );

    // Go offline
    act(() => {
      useBolsterHqStore.getState().setNetworkOnline(false);
    });

    // jsdom cannot type into the rich text box, so the draft is set as dictation
    // sets it, and only the send key is pressed.
    act(() => {
      useBolsterHqStore
        .getState()
        .setChatDraft("q1-checkout-launch", "@coder check offline queue flush");
    });
    const input = screen.getByRole("textbox", {
      name: "Message #q1-checkout-launch",
    });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
    expect(useBolsterHqStore.getState().chatDrafts["q1-checkout-launch"]).toBe(
      "",
    );

    // Optimistic message appears immediately with queued status
    expect(
      await screen.findByText(/check offline queue flush/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Queued offline")).toBeInTheDocument();
    expect(useBolsterHqStore.getState().outbox).toHaveLength(1);

    // Reconnect — outbox drains automatically and @coder is asked
    await act(async () => {
      useBolsterHqStore.getState().setNetworkOnline(true);
    });

    await waitFor(() => {
      expect(useBolsterHqStore.getState().outbox).toHaveLength(0);
    });
    expect(screen.queryByText("Queued offline")).not.toBeInTheDocument();
    // Here is no HQ server, so nobody answers. It says so instead of making it up.
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No answer. This needs a connection to the HQ server",
    );
  });

  it("enforces Slack-style public/private isolation across channels, agents, and Federated Brain repos", async () => {
    const user = userEvent.setup();
    render(<BolsterHqApp />);

    // Sarah (owner) sees #finance-private and @finance
    expect(
      await screen.findByRole("treeitem", { name: /finance-private/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /@finance/i }),
    ).toBeInTheDocument();

    // Switch active teammate to Elena (not invited to finance)
    act(() => {
      useBolsterHqStore.getState().switchCurrentUser("elena");
    });

    expect(
      screen.queryByRole("treeitem", { name: /finance-private/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /@finance/i }),
    ).not.toBeInTheDocument();

    // Open Company brain in Settings — Elena MUST NOT see Q4 runway & AI spend doc
    await user.click(screen.getByRole("button", { name: /^Settings$/i }));
    await user.click(screen.getByRole("button", { name: /Company brain/i }));
    expect(
      screen.getAllByText("Q1 Checkout launch sync").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Q4 runway & AI spend")).not.toBeInTheDocument();
  });

  it("syncs new tasks added at cursor in My day notepad directly into the task database", async () => {
    const user = userEvent.setup();
    render(<BolsterHqApp />);

    // The one in the sidebar. The tabs for phones have a "My Day" too.
    await user.click(screen.getByRole("button", { name: /My day/ }));
    const initialCount = useBolsterHqStore.getState().tasks.length;

    await user.click(screen.getByRole("button", { name: /Add task/i }));
    expect(useBolsterHqStore.getState().tasks.length).toBe(initialCount + 1);

    const newTaskInputs = screen.getAllByPlaceholderText("Task title…");
    const emptyInput = newTaskInputs.find(
      (el) => (el as HTMLInputElement).value === "",
    );
    expect(emptyInput).toBeDefined();
    if (emptyInput) {
      await user.type(emptyInput, "Ship Capacitor mobile build");
    }

    expect(
      useBolsterHqStore
        .getState()
        .tasks.some((t) => t.title === "Ship Capacitor mobile build"),
    ).toBe(true);
  });

  it("opens tabbed dual side panel with Design canvas, Brand, Browser and + tab button", async () => {
    const user = userEvent.setup();
    render(<BolsterHqApp />);

    await user.click(
      await screen.findByRole("button", { name: /^q1-checkout-launch/i }),
    );
    await user.click(screen.getByRole("button", { name: /Side panel/i }));

    expect(screen.getByText("Design canvas")).toBeInTheDocument();
    expect(screen.getByText("Brand")).toBeInTheDocument();
    expect(screen.getByText("Browser")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Open new Design canvas tab" }),
    );
    expect(screen.getAllByText("Design canvas 2").length).toBeGreaterThan(0);
  });

  it("initializes a clean real company workspace and supports adding/removing real team members", async () => {
    await act(async () => {
      await useBolsterHqStore.getState().initializeRealCompanyWorkspace({
        companyName: "Bolster Inc",
        founderName: "Mike Bignold",
        founderEmail: "mike@bolster.ai",
        founderRole: "CEO",
      });
    });

    let st = useBolsterHqStore.getState();
    expect(st.companyName).toBe("Bolster Inc");
    expect(st.isDemoData).toBe(false);
    expect(st.people).toHaveLength(1);
    expect(st.people[0].name).toBe("Mike Bignold");
    expect(st.channels.map((c) => c.name)).toEqual(["general"]);

    act(() => {
      st.addPerson({
        name: "Alex Morgan",
        email: "alex@bolster.ai",
        role: "Lead Engineer",
        zone: "Engineering",
      });
    });

    st = useBolsterHqStore.getState();
    expect(st.people).toHaveLength(2);
    const added = st.people.find((p) => p.name === "Alex Morgan");
    expect(added).toBeDefined();

    if (added) {
      act(() => {
        st.removePerson(added.id);
      });
    }
    expect(useBolsterHqStore.getState().people).toHaveLength(1);
  });
});
