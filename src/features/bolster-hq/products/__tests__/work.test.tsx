import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callHqServer, openExternalUrl } from "../../platform/bridge";
import type { ModelProvider } from "../../models/types";
import { useModels } from "../../models/useModels";
import { setConnected } from "../../apps/__tests__/connected";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPerson } from "../../types";
import { AllProducts } from "../AllProducts";
import { ChatTab } from "../chat/ChatTab";
import { followNewest } from "../chat/followNewest";
import { addWeeks, mondayOf } from "../health/weeks";
import type { Bug, Change, PmMessage, Release, UsageWeek } from "../types";
import { useProducts } from "../useProducts";
import { PlanCard } from "../work/PlanCard";
import { ReviewPage } from "../work/ReviewPage";
import { WorkTab } from "../work/WorkTab";
import { change, detail, home, NOW, product } from "./examples";

vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: vi.fn(),
  openExternalUrl: vi.fn(),
}));

const bug = (over: Partial<Bug> = {}): Bug => ({
  id: "b1",
  productId: null,
  guessId: "boats",
  source: "github",
  url: "https://github.com/harbour/app/issues/7",
  title: "The anchor icon is upside down",
  body: "",
  page: "Map",
  companies: ["Quay Ltd"],
  reports: 1,
  stopsWork: false,
  nextOnly: false,
  status: "open",
  sortedBy: "",
  first: false,
  fixBy: null,
  reportedBy: "Ada",
  reportedAt: NOW,
  fixedAt: null,
  changeId: null,
  ...over,
});

const message = (over: Partial<PmMessage> = {}): PmMessage => ({
  id: "m1",
  authorId: null,
  text: "Here is a plan",
  changeId: null,
  mockupId: null,
  pictureIds: [],
  failed: false,
  createdAt: NOW,
  ...over,
});

const release = (over: Partial<Release> = {}): Release => ({
  id: "r1",
  title: "",
  titles: [],
  repo: "harbour/app",
  at: NOW,
  verdict: "too_early",
  before: null,
  after: null,
  bugsAfter: 0,
  ...over,
});

const week = (ago: number, over: Partial<UsageWeek> = {}): UsageWeek => ({
  week: addWeeks(mondayOf(new Date()), -ago),
  people: 10,
  uses: 20,
  everyone: null,
  firstTime: null,
  started: null,
  finished: null,
  failed: null,
  northStar: "",
  ...over,
});

/** What was asked of the server, without the readings that follow every call and the
    looks at GitHub that an open page asks for. */
const sent = () =>
  vi
    .mocked(callHqServer)
    .mock.calls.filter(
      ([method, path]) => method !== "GET" && !path.endsWith("/look"),
    )
    .map(([method, path, body]) => [
      method,
      path.replace("/api/v1/products", ""),
      body,
    ]);

/** An AI account as HQ lists it, connected and with one model. */
const account = (id: string, name: string): ModelProvider => {
  const model = { id: `${id}-1`, name, retiring: false, preview: false };
  return {
    id,
    label: id,
    connected: true,
    checkedAt: null,
    error: null,
    models: [model],
    automatic: model,
    picked: null,
    missing: false,
    using: { ...model, retiresAt: null },
  };
};

const person = (over: Partial<HqPerson>) => over as HqPerson;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

beforeEach(() => {
  vi.mocked(openExternalUrl).mockReset();
  vi.mocked(callHqServer)
    .mockReset()
    .mockImplementation(async (method) =>
      method === "GET" ? useProducts.getState().home : {},
    );
  useBolsterHqStore.setState({
    currentUserId: "ada",
    serverAuthenticated: true,
    people: [
      person({
        id: "ada",
        name: "Ada Brook",
        initials: "AB",
        handle: "@ada",
        permissions: ["admin"],
      }),
    ],
  });
  useProducts.setState({
    home: home(),
    details: {},
    place: { page: "all" },
    error: "",
    directoryFilter: "all",
    directorySearch: "",
  });
});

describe("all products", () => {
  it("counts from the data and says what nobody measures", () => {
    useProducts.setState({
      home: home({
        products: [
          product({
            keeps: { confirmed: 4, unread: 2 },
            usage: [
              week(2, { finished: 5, northStar: "boats in the water" }),
              week(1, {
                people: 31,
                finished: 7,
                northStar: "boats in the water",
              }),
              week(0, { people: 2 }),
            ],
          }),
          product({ id: "docks", name: "Docks", stage: "setup" }),
          product({ id: "ropes", name: "Ropes", stage: "off" }),
        ],
      }),
    });
    render(<AllProducts />);
    expect(
      screen.getByText(
        "1 of 3 products has a product manager, and 1 is being set up.",
      ),
    ).toBeInTheDocument();

    const [boats, docks] = within(
      screen.getByRole("region", { name: "Every product" }),
    ).getAllByRole("listitem");
    expect(boats).toHaveTextContent("4 confirmed");
    expect(boats).toHaveTextContent("2 to read");
    // The week that has only begun would look like a fall.
    expect(boats).toHaveTextContent("31");
    expect(boats).toHaveTextContent("12 boats in the water in 2 weeks");
    expect(within(docks).getAllByText("Not measured")).toHaveLength(2);
    expect(docks).toHaveTextContent("Setting up");
    expect(button("Set up Ropes")).toBeInTheDocument();
  });

  it("opens what needs a person in the right place", async () => {
    const user = userEvent.setup();
    const item = { productId: "boats", changeId: null, detail: "" };
    useProducts.setState({
      home: home({
        needsYou: [
          { ...item, changeId: "c1", title: "Tide", action: "Review" },
          { ...item, title: "Must-keeps", action: "Confirm" },
          { ...item, title: "Setup", action: "Continue" },
        ],
      }),
    });
    render(<AllProducts />);
    await user.click(button("Review: Tide"));
    expect(useProducts.getState().place).toMatchObject({
      productId: "boats",
      tab: "work",
      changeId: "c1",
    });
    await user.click(button("Confirm: Must-keeps"));
    expect(useProducts.getState().place).toMatchObject({ tab: "spec" });
    await user.click(button("Continue: Setup"));
    expect(useProducts.getState().place).toMatchObject({ tab: "setup" });
  });

  it("sorts a bug to the guess, or to another product", async () => {
    const user = userEvent.setup();
    useProducts.setState({
      home: home({
        products: [product(), product({ id: "docks", name: "Docks" })],
        unsorted: [bug()],
      }),
    });
    render(<AllProducts />);
    await user.click(button("Yes"));
    await user.click(button("Pick another"));
    await user.selectOptions(
      screen.getByRole("combobox", { name: /The anchor icon/ }),
      "Docks",
    );
    await user.click(button("Put it there"));
    expect(sent()).toEqual([
      ["PATCH", "/bugs/b1", { productId: "boats" }],
      ["PATCH", "/bugs/b1", { productId: "docks" }],
    ]);
  });

  it("puts a bug where it says when the guess changes meanwhile", async () => {
    const user = userEvent.setup();
    const guessing = (guessId: string | null) =>
      home({
        products: [product(), product({ id: "docks", name: "Docks" })],
        unsorted: [bug({ guessId })],
      });
    useProducts.setState({ home: guessing("boats") });
    render(<AllProducts />);
    act(() => useProducts.setState({ home: guessing("docks") }));
    vi.mocked(callHqServer).mockResolvedValue(guessing("docks"));
    expect(screen.getByText("Docks", { selector: "span" })).toBeInTheDocument();
    await user.click(button("Yes"));
    expect(sent()).toEqual([["PATCH", "/bugs/b1", { productId: "docks" }]]);

    act(() => useProducts.setState({ home: guessing(null) }));
    expect(button("Put it there")).toBeDisabled();
  });

  it("lets only admins pause everything, and says why nobody answers", async () => {
    const user = userEvent.setup();
    setConnected({ github: [{}] });
    useProducts.setState({ home: home() });
    const { unmount } = render(<AllProducts />);
    expect(button("Connect an AI account")).toBeVisible();
    await user.click(button("Pause everything"));
    expect(sent()).toEqual([["POST", "/pause", { paused: true }]]);
    unmount();

    useBolsterHqStore.setState({
      people: [person({ id: "ada", name: "Ada Brook", permissions: [] })],
    });
    render(<AllProducts />);
    noButton("Pause everything");
  });

  it("filters the products directory by state and search text", async () => {
    const user = userEvent.setup();
    useProducts.setState({
      home: home({
        products: [
          product({ id: "boats", name: "Boats", stage: "on", needsYou: 2 }),
          product({ id: "docks", name: "Docks", stage: "setup", needsYou: 0 }),
          product({ id: "ropes", name: "Ropes", stage: "on", needsYou: 0 }),
        ],
      }),
    });
    render(<AllProducts />);
    const directory = () =>
      within(screen.getByRole("region", { name: "Every product" }));
    expect(directory().getAllByRole("listitem")).toHaveLength(3);

    await user.click(button("Needs you (1)"));
    expect(directory().getAllByRole("listitem")).toHaveLength(1);
    expect(directory().getByText("Boats")).toBeInTheDocument();

    await user.click(button("Setting up (1)"));
    expect(directory().getAllByRole("listitem")).toHaveLength(1);
    expect(directory().getByText("Docks")).toBeInTheDocument();

    await user.click(button("All (3)"));
    await user.type(screen.getByLabelText("Filter products"), "rop");
    expect(directory().getAllByRole("listitem")).toHaveLength(1);
    expect(directory().getByText("Ropes")).toBeInTheDocument();
  });
});

describe("a plan", () => {
  it("is built by people who may decide, and not while it is paused", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <PlanCard change={change()} detail={detail()} />,
    );
    expect(
      screen.getByText("The map opens fast · Routes are kept"),
    ).toBeInTheDocument();
    await user.click(button("Build it"));
    expect(sent()).toEqual([["POST", "/changes/c1/build", {}]]);

    rerender(
      <PlanCard
        change={change()}
        detail={detail({ product: product({ paused: true }) })}
      />,
    );
    expect(button("Build it")).toBeDisabled();
    expect(screen.getByText(/This product is paused/)).toBeInTheDocument();

    rerender(
      <PlanCard
        change={change()}
        detail={detail({ product: product({ mayDecide: false }) })}
      />,
    );
    noButton("Build it");
    noButton("Not now");
    expect(
      screen.getByText("Ada Brook or an admin decides whether to build it"),
    ).toBeInTheDocument();
  });

  it("is turned down with a reason that may stay empty", async () => {
    const user = userEvent.setup();
    render(<PlanCard change={change()} detail={detail()} />);
    await user.click(button("Not now"));
    await user.type(
      screen.getByRole("textbox", { name: "Why (optional)" }),
      "Winter first",
    );
    await user.click(button("Not now"));
    expect(sent()).toEqual([
      ["POST", "/changes/c1/drop", { why: "Winter first" }],
    ]);
  });

  it("says why it stopped and shows what the server refuses", async () => {
    const user = userEvent.setup();
    vi.mocked(callHqServer).mockRejectedValue(new Error("It moved on"));
    render(
      <PlanCard
        change={change({ status: "stuck", note: "The tests fail" })}
        detail={detail()}
      />,
    );
    expect(screen.getByText("The tests fail")).toBeInTheDocument();
    noButton("Review");
    await user.click(button("Go on"));
    expect(await screen.findByRole("alert")).toHaveTextContent("It moved on");
  });
});

describe("the chat", () => {
  it("keeps the buttons on the newest card of a change only", () => {
    const approved = change({
      status: "ready",
      approvedBy: "ada",
      approvedAt: NOW,
      checks: [{ id: "k", text: "Tests pass", detail: "", state: "ok" }],
    });
    render(
      <ChatTab
        detail={detail({
          changes: [approved],
          messages: [
            message({ changeId: "c1" }),
            message({ id: "m2", authorId: "ada", text: "Go ahead" }),
            message({ id: "m3", changeId: "c1", text: "It is ready" }),
            message({ id: "m4", text: "The key ran out", failed: true }),
          ],
          busy: "Reading the code",
        })}
      />,
    );
    const [plan, ready] = screen.getAllByRole("article");
    expect(plan).toHaveTextContent("Build it pressed by Ada Brook, today at");
    expect(within(plan).queryByRole("button")).not.toBeInTheDocument();
    expect(ready).toHaveTextContent("Ready for you");
    expect(
      within(ready).getByRole("button", { name: "Review the change" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Today")).toHaveLength(1);
    expect(screen.getByText("Reading the code…")).toBeInTheDocument();
    expect(screen.getByText("The key ran out")).toHaveStyle({
      color: "var(--b-danger-ink)",
    });
  });

  it("does not show a new plan under the answer that brought an earlier one", () => {
    const at = (minute: number) => `2026-12-01T09:0${minute}:00.000Z`;
    const plan = {
      why: "",
      what: "Tides on a page of their own",
      mustStay: [],
      workedIf: "",
      writtenAt: at(2),
    };
    render(
      <ChatTab
        detail={detail({
          changes: [change({ plan, approvedBy: "ada", approvedAt: at(4) })],
          messages: [
            message({ changeId: "c1", createdAt: at(1) }),
            message({ id: "m2", changeId: "c1", createdAt: at(3) }),
            message({ id: "m3", changeId: "c1", createdAt: at(5) }),
          ],
        })}
      />,
    );
    const [first, second, newest] = screen.getAllByRole("article");
    expect(first).toHaveTextContent("This plan was replaced");
    expect(first).not.toHaveTextContent(/page of their own|Build it pressed/);
    expect(second).toHaveTextContent("Tides on a page of their own");
    expect(second).toHaveTextContent("Build it pressed by Ada Brook");
    expect(newest).toHaveTextContent("Tides on a page of their own");
  });

  it("offers questions that send themselves while it is empty", async () => {
    const user = userEvent.setup();
    render(<ChatTab detail={detail()} />);
    await user.click(button("What are customers stuck on?"));
    expect(sent()).toEqual([
      [
        "POST",
        "/boats/messages",
        { text: "What are customers stuck on?", pictureIds: [] },
      ],
    ]);
  });

  it("follows new messages down only for people who are at the end", () => {
    let grow = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(onResize: () => void) {
          grow = onResize;
        }
        observe() {}
        disconnect() {}
      },
    );
    const box = document.createElement("div");
    box.append(document.createElement("div"));
    // jsdom lays nothing out.
    let height = 1000;
    Object.defineProperty(box, "scrollHeight", { get: () => height });
    const stop = followNewest(box);
    expect(box.scrollTop).toBe(1000);

    height = 1200;
    grow();
    expect(box.scrollTop).toBe(1200);

    // A picture loads before the browser tells of the scroll down.
    height = 1300;
    box.dispatchEvent(new Event("scroll"));
    grow();
    expect(box.scrollTop).toBe(1300);

    box.scrollTop = 300;
    box.dispatchEvent(new Event("scroll"));
    height = 1400;
    grow();
    expect(box.scrollTop).toBe(300);
    stop?.();
    vi.unstubAllGlobals();
  });
});

describe("work", () => {
  it("says plainly what is empty and hides empty backlog/suggestions noise", () => {
    render(<WorkTab detail={detail()} />);
    for (const words of [
      /Nothing is being built/,
      /Nothing yet\. A change shows here/,
      /Nothing yet\. Press Edit/,
    ])
      expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing waits for you/)).toBeNull();
    expect(screen.queryByText(/Nothing is planned/)).toBeNull();
    expect(screen.queryByText(/No suggestions now/)).toBeNull();
  });

  it("numbers what is next in the order the server builds it", () => {
    render(
      <WorkTab
        detail={detail({
          changes: [
            change({ id: "new", title: "Newer", status: "queued" }),
            change({
              id: "old",
              title: "Older",
              status: "queued",
              createdAt: "2026-01-02T00:00:00.000Z",
            }),
            change({ id: "fix", title: "Fix", status: "queued", kind: "fix" }),
          ],
        })}
      />,
    );
    expect(
      within(screen.getByRole("region", { name: "Up next" }))
        .getAllByRole("article")
        .map((card) => card.textContent),
    ).toEqual([
      expect.stringMatching(/^Fix.*1$/),
      expect.stringMatching(/^Older.*2$/),
      expect.stringMatching(/^Newer.*3$/),
    ]);
  });

  it("asks for a change in the chat", async () => {
    const user = userEvent.setup();
    render(<WorkTab detail={detail()} />);
    await user.click(button("Ask for a change"));
    await user.type(
      screen.getByRole("textbox", { name: /What should change/ }),
      "Bigger map",
    );
    await user.click(button("Ask"));
    expect(sent()).toEqual([
      ["POST", "/boats/messages", { text: "Bigger map" }],
    ]);
    await waitFor(() =>
      expect(useProducts.getState().place).toMatchObject({ tab: "chat" }),
    );
  });

  it("shows whether past changes helped, and asks before undoing one", async () => {
    const user = userEvent.setup();
    render(
      <WorkTab
        detail={detail({
          changes: [
            change({
              status: "live",
              prNumber: 12,
              liveAt: "2026-03-04T00:00:00.000Z",
            }),
            change({
              id: "c2",
              title: "Louder horn",
              status: "dropped",
              note: "Too loud already",
            }),
          ],
          releases: [
            release({
              title: "Spring",
              titles: ["Tide (#12)"],
              verdict: "worked",
            }),
            // 123 is another pull request than 12, and an undo is not the change.
            release({
              id: "r2",
              title: "4 changes",
              titles: [
                "New paint (#123)",
                "Undo: Show the tide (#14)",
                "Wider deck",
                "Deeper hull",
              ],
            }),
          ],
        })}
      />,
    );
    const line = (title: string) =>
      screen.getByText(title).closest("li") as HTMLElement;
    expect(line("Show the tide")).toHaveTextContent("Worked");
    expect(line("Louder horn")).toHaveTextContent("Too loud already");
    expect(line("4 changes")).toHaveTextContent(
      "New paint (#123) · Undo: Show the tide (#14) · Wider deck · and more",
    );
    expect(screen.queryByText("Spring")).not.toBeInTheDocument();

    await user.click(button("Dropped"));
    expect(screen.queryByText("Show the tide")).not.toBeInTheDocument();
    noButton(/^Undo/);

    await user.click(button("Everything"));
    await user.click(button("Undo Show the tide"));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "opens a new pull request",
    );
    expect(sent()).toEqual([]);
    await user.click(button("Undo it"));
    expect(sent()).toEqual([["POST", "/changes/c1/undo", {}]]);
  });
});

describe("undoing", () => {
  it("is not offered twice, unless the first undo was dropped", () => {
    const live = change({ status: "live", liveAt: NOW });
    const undo = (status: Change["status"]) =>
      change({ id: "u1", kind: "undo", title: "Undo", undoes: "c1", status });
    const { rerender } = render(
      <WorkTab detail={detail({ changes: [undo("building"), live] })} />,
    );
    noButton("Undo Show the tide");
    rerender(<WorkTab detail={detail({ changes: [undo("dropped"), live] })} />);
    expect(button("Undo Show the tide")).toBeInTheDocument();
  });
});

describe("one change in full", () => {
  const ready = change({
    status: "ready",
    prNumber: 12,
    prUrl: "https://github.com/harbour/app/pull/12",
    checks: [
      { id: "a", text: "Tests pass", detail: "On a phone too", state: "ok" },
      { id: "b", text: "How it prints", detail: "", state: "unknown" },
    ],
    files: [{ path: "src/map.ts", added: 60, removed: 1 }],
    costUsd: 4.3,
  });

  it("looks at GitHub again when a person comes back, until it is merged", () => {
    const looks = () =>
      vi
        .mocked(callHqServer)
        .mock.calls.filter(([, path]) => path.endsWith("/c1/look")).length;
    const { rerender } = render(
      <ReviewPage detail={detail()} change={ready} />,
    );
    expect(looks()).toBe(1);
    fireEvent.focus(window);
    expect(looks()).toBe(2);
    rerender(
      <ReviewPage
        detail={detail()}
        change={change({ ...ready, status: "merged" })}
      />,
    );
    fireEvent.focus(window);
    expect(looks()).toBe(2);
  });

  it("leaves merging to a person on GitHub", async () => {
    const user = userEvent.setup();
    render(
      <ReviewPage
        detail={detail({ product: product({ mayDecide: false }) })}
        change={ready}
      />,
    );
    expect(screen.getByText("The map shows the tide")).toBeInTheDocument();
    expect(screen.getByText("Not checked:")).toBeVisible();
    noButton("Drop it");
    await user.click(button("Merge on GitHub"));
    expect(openExternalUrl).toHaveBeenCalledWith(ready.prUrl);
    expect(sent()).toEqual([]);
  });

  it("names each file that somebody should look at on a line of its own", () => {
    const detailText =
      "src/login.ts. It signs people in\nvite.config.ts. A check";
    render(
      <ReviewPage
        detail={detail()}
        change={change({
          ...ready,
          checks: [
            {
              id: "limits",
              text: "Look at these files closely",
              detail: detailText,
              state: "unknown",
            },
          ],
        })}
      />,
    );
    expect(screen.getByText(/It signs people in/).textContent).toBe(detailText);
    expect(screen.getByText(/It signs people in/)).toHaveClass(
      "whitespace-pre-line",
    );
  });

  it("sends it back with what should be different", async () => {
    const user = userEvent.setup();
    render(<ReviewPage detail={detail()} change={ready} />);
    await user.click(button("Ask for a change"));
    await user.type(
      screen.getByRole("textbox", { name: "What should be different?" }),
      "Use metres",
    );
    await user.click(button("Send"));
    expect(sent()).toEqual([
      ["POST", "/changes/c1/revise", { text: "Use metres" }],
    ]);
  });

  it("takes the wish of someone who may not decide to the chat", async () => {
    const user = userEvent.setup();
    render(
      <ReviewPage
        detail={detail({ product: product({ mayDecide: false }) })}
        change={ready}
      />,
    );
    await user.click(button("Ask for a change"));
    await user.type(screen.getByRole("textbox"), "Use metres");
    await user.click(button("Send"));
    expect(sent()).toEqual([
      ["POST", "/boats/messages", { text: "Use metres", changeId: "c1" }],
    ]);
    expect(useProducts.getState().place).toMatchObject({ tab: "chat" });
  });

  it("loads the lines when asked and folds long files", async () => {
    const user = userEvent.setup();
    const patch = [
      "-old",
      ...Array.from({ length: 60 }, (_, i) => `+new ${i}`),
    ];
    vi.mocked(callHqServer).mockResolvedValue({
      files: [{ path: "src/map.ts", patch: patch.join("\n") }],
    });
    render(<ReviewPage detail={detail()} change={ready} />);
    const lines = () =>
      vi
        .mocked(callHqServer)
        .mock.calls.filter(([, path]) => path.endsWith("/diff"));
    expect(lines()).toHaveLength(0);
    await user.click(button("Show the lines"));
    expect(await screen.findByText("-old")).toBeInTheDocument();
    expect(screen.queryByText("+new 59")).not.toBeInTheDocument();
    await user.click(button("Show all 61 lines"));
    expect(screen.getByText("+new 59")).toBeInTheDocument();
  });

  it("shows summary chips and verified must-keeps on a ready change", () => {
    render(<ReviewPage detail={detail()} change={ready} />);
    expect(screen.getByText("1 of 2 checks passed")).toBeInTheDocument();
    expect(screen.getAllByText("1 file · +60 −1").length).toBeGreaterThan(0);
    expect(screen.getByText("Cost $4.30")).toBeInTheDocument();
    expect(screen.getByText("Must-keeps verified")).toBeInTheDocument();
    expect(screen.getByText("The map opens fast")).toBeInTheDocument();
  });

  it("shows the plan instead of a decision while there is nothing to merge", () => {
    render(<ReviewPage detail={detail()} change={change()} />);
    expect(button("Build it")).toBeInTheDocument();
    expect(screen.queryByText("Your call")).not.toBeInTheDocument();
  });
});

describe("how a change is made", () => {
  beforeEach(() =>
    useModels.setState({
      providers: [
        account("harbour", "Harbour One"),
        account("quay", "Quay One"),
        { ...account("dock", "Dock One"), connected: false },
      ],
      agents: {},
    }),
  );

  it("sends what was chosen before it starts, and only that", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <PlanCard change={change()} detail={detail()} />,
    );
    await user.click(button("Options"));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Build it",
      }),
    );
    expect(sent()).toEqual([["POST", "/changes/c1/build", {}]]);

    vi.mocked(callHqServer).mockClear();
    rerender(
      <PlanCard
        change={change({
          // Gone since: sent back, it would be refused.
          agents: {
            check: {
              provider: "dock",
              model: { id: "dock-1", name: "Dock One" },
            },
          },
        })}
        detail={detail()}
      />,
    );
    await user.click(button("Options"));
    expect(screen.getByText(/Dock One is no longer available/)).toBeVisible();
    await user.click(screen.getByRole("radio", { name: /^Deep/ }));
    expect(screen.getByText(/One agent wrote the plan/)).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Builds"), "Quay One");
    await user.click(button("Make a new plan"));
    expect(sent()).toEqual([
      [
        "PATCH",
        "/changes/c1",
        {
          deep: true,
          agents: { build: { provider: "quay", model: "quay-1" } },
        },
      ],
      ["POST", "/changes/c1/plan", {}],
    ]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says what each way costs, and offers only connected accounts", async () => {
    const user = userEvent.setup();
    render(
      <PlanCard
        change={change()}
        detail={detail({ product: product({ paused: true }) })}
      />,
    );
    await user.click(button("Options"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/After \$10 it stops and asks/)).toBeVisible();
    expect(dialog.getByText(/after \$40 it stops and asks/)).toBeVisible();
    expect(
      within(dialog.getByLabelText("Checks"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["As usual (Harbour One)", "Harbour One", "Quay One"]);
    // Paused means that nothing is built. A plan builds nothing.
    expect(dialog.getByRole("button", { name: "Build it" })).toBeDisabled();
    expect(dialog.getByText(/This product is paused/)).toBeVisible();
    await user.click(dialog.getByRole("radio", { name: /^Deep/ }));
    expect(dialog.getByText(/One agent wrote the plan/)).not.toHaveTextContent(
      "Build it",
    );
    expect(
      dialog.getByRole("button", { name: "Make a new plan" }),
    ).toBeEnabled();
  });

  it("is for people who may decide", () => {
    render(
      <PlanCard
        change={change()}
        detail={detail({ product: product({ mayDecide: false }) })}
      />,
    );
    noButton("Options");
  });

  it("shows several agents at work, what they turned down and a way to stop", async () => {
    const user = userEvent.setup();
    const planning = change({
      status: "planning",
      deep: true,
      steps: [{ text: "Three agents each write a plan", state: "now" }],
    });
    const { rerender } = render(
      <PlanCard change={planning} detail={detail()} />,
    );
    expect(screen.getByText("Three agents each write a plan")).toBeVisible();
    expect(screen.getByText("Deep")).toBeVisible();
    await user.click(button("Stop"));
    expect(sent()).toEqual([["POST", "/changes/c1/stop", {}]]);

    rerender(
      <PlanCard
        change={change({
          plan: {
            why: "",
            what: "",
            mustStay: [],
            workedIf: "",
            deep: true,
            others: ["A page of its own: nobody would find it", "A banner"],
          },
        })}
        detail={detail()}
      />,
    );
    expect(screen.getByText("Decided against")).toBeVisible();
    expect(
      screen.getByText("A page of its own: nobody would find it. A banner."),
    ).toBeVisible();
  });

  it("says what a plan waits for that has not begun", () => {
    const waiting = change({ status: "planning", plan: null });
    const first = change({
      id: "c0",
      title: "Show the wind",
      status: "planning",
      steps: [{ text: "One agent writes the plan", state: "now" }],
    });
    const { rerender } = render(
      <PlanCard
        change={waiting}
        detail={detail({ changes: [waiting, first] })}
      />,
    );
    expect(screen.getByText(/It waits for “Show the wind”/)).toBeVisible();
    rerender(
      <PlanCard change={waiting} detail={detail({ changes: [waiting] })} />,
    );
    expect(screen.getByText("It starts soon")).toBeVisible();
  });

  it("says what Deep leaves alone once there is a plan", async () => {
    const user = userEvent.setup();
    render(<PlanCard change={change({ status: "stuck" })} detail={detail()} />);
    await user.click(button("Options"));
    const note = /The plan stays as it is/;
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /^Deep/ }));
    expect(screen.getByText(note)).toBeVisible();
    // It is not planned again, so there is nothing to pick for that.
    expect(screen.queryByLabelText("Plans")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Builds")).toBeVisible();
  });

  it("names no model that is gone, also when the product picked it", async () => {
    const user = userEvent.setup();
    const { settings } = product();
    const gone = {
      provider: "dock",
      model: { id: "dock-1", name: "Dock One" },
    };
    render(
      <PlanCard
        change={change()}
        detail={detail({
          product: product({
            settings: { ...settings, agents: { check: gone } },
          }),
        })}
      />,
    );
    await user.click(button("Options"));
    expect(screen.getByLabelText("Checks")).toHaveDisplayValue("As usual");
    expect(screen.getByText(/Dock One is no longer available/)).toBeVisible();
    expect(screen.getByLabelText("Builds")).toHaveDisplayValue(
      "As usual (Harbour One)",
    );
  });

  it("goes on planning while work is paused, but not building", async () => {
    const user = userEvent.setup();
    const paused = detail({ product: product({ paused: true }) });
    const { rerender } = render(
      <PlanCard change={change({ status: "stuck" })} detail={paused} />,
    );
    expect(button("Go on")).toBeDisabled();
    rerender(
      <PlanCard
        change={change({ status: "stuck", plan: null })}
        detail={paused}
      />,
    );
    expect(button("Go on")).toBeEnabled();
    expect(screen.queryByText(/is paused/)).not.toBeInTheDocument();
    await user.click(button("Options"));
    expect(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Go on" }),
    ).toBeEnabled();
  });

  it("works with the answer of an older server during an update", async () => {
    const user = userEvent.setup();
    const { deep: _d, agents: _a, ...old } = change();
    const { settings, ...rest } = product();
    const { deepLimitUsd: _l, agents: _p, ...before } = settings;
    vi.mocked(callHqServer).mockResolvedValue({
      ...detail(),
      product: { ...rest, settings: before },
      changes: [old],
    });
    await act(() => useProducts.getState().refresh("boats"));
    const read = useProducts.getState().details.boats;
    render(<PlanCard change={read.changes[0]} detail={read} />);
    await user.click(button("Options"));
    expect(screen.getByText(/after \$40 it stops and asks/)).toBeVisible();
  });

  it("goes on with the limit of its own kind", () => {
    render(
      <PlanCard
        change={change({ status: "stuck", deep: true })}
        detail={detail()}
      />,
    );
    expect(screen.getByText(/up to \$40 more/)).toBeVisible();
  });
});
