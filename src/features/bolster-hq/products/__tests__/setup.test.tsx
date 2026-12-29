import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setConnected } from "../../apps/__tests__/connected";
import type { ModelProvider } from "../../models/types";
import { useModels } from "../../models/useModels";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPerson } from "../../types";
import { SettingsPage } from "../setup/SettingsPage";
import { SetupPage } from "../setup/SetupPage";
import { SpecTab } from "../setup/SpecTab";
import type {
  Change,
  MustKeep,
  Product,
  ProductDetail,
  ProductsHome,
  SetupState,
} from "../types";
import { useProducts } from "../useProducts";

const PRODUCT: Product = {
  id: "p1",
  name: "Warehouse",
  handle: "warehouse",
  covers: "Shelves",
  words: ["shelf", "pallet"],
  position: 1,
  stage: "on",
  paused: false,
  responsibleId: "ada",
  settings: {
    build: "ask",
    changeLimitUsd: 12,
    monthLimitUsd: 90,
    designSystemId: "s1",
    deepLimitUsd: 40,
    agents: {},
  },
  spec: {
    purpose: "",
    always: "",
    goal: "",
    northStar: null,
    oldNorthStars: [],
    updatedBy: null,
    updatedAt: null,
  },
  repos: [],
  setupBy: "ada",
  setupAt: "2026-02-03T09:00:00.000Z",
  mayDecide: true,
  needsYou: 0,
  coding: 0,
  openBugs: 0,
  keeps: { confirmed: 0, unread: 0 },
  usage: [],
  nextCheckAt: null,
};
const SETUP: SetupState = {
  repos: false,
  northStar: false,
  count: "todo",
  countChangeId: null,
  baseline: "todo",
  left: ["Pick a repo"],
};
const detailOf = (
  product: Partial<Product>,
  rest: Partial<Omit<ProductDetail, "product">> = {},
): ProductDetail => ({
  product: { ...PRODUCT, ...product },
  keeps: [],
  bugs: [],
  changes: [],
  messages: [],
  lessons: [],
  routines: [],
  screens: [],
  mockups: [],
  releases: [],
  people: [],
  competitors: { readAt: null, names: [], rows: [] },
  spentThisMonth: 4,
  busy: null,
  setup: SETUP,
  ...rest,
});
const HOME: ProductsHome = {
  products: [],
  unsorted: [],
  systems: [],
  needsYou: [],
  allPaused: false,
};
const keepOf = (id: string, more: Partial<MustKeep> = {}): MustKeep => ({
  id,
  text: `Keep ${id}`,
  place: "",
  why: "",
  confirmedBy: "ada",
  confirmedAt: "2026-02-03T09:00:00.000Z",
  droppedBy: null,
  droppedAt: null,
  droppedWhy: "",
  ...more,
});
const unread = { confirmedBy: null, confirmedAt: null };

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

/** What the server was asked to change, and what it answers. */
let sent: { method: string; path: string; body: unknown }[];
let refusal: string;
beforeEach(() => {
  sent = [];
  refusal = "";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("http://hq.test/api/v1/products", "");
    if (path.startsWith("/github/"))
      return Response.json({
        repos: [
          { name: "acme/crates", defaultBranch: "trunk", private: true },
          { name: "acme/labels", defaultBranch: "main", private: false },
        ],
      });
    if (init.method === "GET") return Response.json(HOME);
    sent.push({
      method: String(init.method),
      path,
      body: init.body && JSON.parse(String(init.body)),
    });
    return refusal
      ? Response.json({ error: refusal }, { status: 400 })
      : Response.json({});
  });
  useBolsterHqStore.setState({
    controlPlaneUrl: "http://hq.test",
    serverAuthenticated: false,
    people: [{ id: "ada", name: "Ada Cole" } as HqPerson],
  });
  useProducts.setState({ home: HOME, details: {}, place: { page: "all" } });
  setConnected({ github: [{ id: "g1", name: "Our GitHub" }], anthropic: [{}] });
});
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const step = (name: string) => within(screen.getByRole("region", { name }));

describe("setting up a product manager", () => {
  const setupOf = (
    setup: Partial<SetupState>,
    product: Partial<Product> = {},
    rest: Partial<ProductDetail> = {},
  ) =>
    detailOf(
      { stage: "setup", ...product },
      { ...rest, setup: { ...SETUP, ...setup } },
    );

  it("holds every step back until the one before it is done", () => {
    const { rerender } = render(<SetupPage detail={setupOf({})} />);
    expect(screen.getByText("After step 1")).toBeInTheDocument();
    expect(screen.getByText("After step 3")).toBeInTheDocument();
    noButton("Let it pick");
    noButton("Write the pull request");
    expect(button("Turn on @warehouse")).toBeDisabled();

    rerender(<SetupPage detail={setupOf({ repos: true })} />);
    expect(button("Let it pick")).toBeEnabled();
    expect(screen.queryByText("After step 1")).not.toBeInTheDocument();
    noButton("Write the pull request");
  });

  it("adds a repo with the branches GitHub has and one folder for each line", async () => {
    const user = userEvent.setup();
    render(<SetupPage detail={setupOf({})} />);
    await user.click(button("Add a repo"));
    await screen.findByText("acme/labels");
    await user.type(screen.getByLabelText("Find a repo"), "crat");
    expect(screen.queryByText("acme/labels")).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "acme/crates" }));
    await user.click(screen.getByRole("radio", { name: /Reads only/ }));
    await user.type(
      screen.getByLabelText(/Folders that belong/),
      "src/shelves{Enter} {Enter}src/pallets",
    );
    await user.click(button("Add repo"));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/p1/repos",
        body: {
          connectionId: "g1",
          repo: "acme/crates",
          access: "read",
          baseBranch: "trunk",
          liveBranch: "trunk",
          folders: ["src/shelves", "src/pallets"],
          note: "",
        },
      },
    ]);
  });

  it("opens the finished count for review, and lets the reading start meanwhile", async () => {
    const user = userEvent.setup();
    const count = {
      id: "c1",
      status: "ready",
      steps: [{ text: "Counts who opens it", state: "done" }],
      prUrl: "https://github.com/acme/crates/pull/4",
      liveAt: null,
    } as unknown as Change;
    render(
      <SetupPage
        detail={setupOf(
          { repos: true, northStar: true, count: "ready", countChangeId: "c1" },
          {},
          { changes: [count] },
        )}
      />,
    );
    const counting = step("Start counting");
    expect(counting.getByText("Ready for you")).toBeInTheDocument();
    expect(counting.getByText("Counts who opens it")).toBeInTheDocument();
    expect(
      counting.getByRole("link", { name: "Open in GitHub" }),
    ).toHaveAttribute("href", count.prUrl);
    expect(button("Read the code and write it down")).toBeEnabled();
    await user.click(button("Review"));
    expect(useProducts.getState().place).toMatchObject({
      productId: "p1",
      tab: "work",
      changeId: "c1",
    });
  });

  it("has a person confirm what it wrote down, line by line", async () => {
    const user = userEvent.setup();
    render(
      <SetupPage
        detail={setupOf(
          { repos: true, northStar: true, count: "done", baseline: "read" },
          {},
          { keeps: [keepOf("a"), keepOf("b", unread), keepOf("c", unread)] },
        )}
      />,
    );
    const written = step("Write down what exists today");
    expect(written.getByText("Read 2 lines")).toBeInTheDocument();
    await user.click(button("Read and confirm"));
    expect(written.queryByText("Keep a")).not.toBeInTheDocument();
    const [first, second] = written.getAllByRole("listitem");
    await user.click(within(first).getByRole("button", { name: /^Yes/ }));
    await user.click(within(second).getByRole("button", { name: /^Not one/ }));
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      "POST /p1/keeps/b/confirm",
      "DELETE /p1/keeps/c",
    ]);
  });

  it("says what is missing, and offers no button that would be refused", () => {
    setConnected({});
    const { rerender } = render(
      <SetupPage detail={setupOf({}, { stage: "off" })} />,
    );
    // The tab above it has the same name.
    expect(
      screen.getByRole("button", { name: "Set up", current: false }),
    ).toBeDisabled();

    rerender(<SetupPage detail={setupOf({ repos: true })} />);
    expect(button("Connect GitHub")).toBeInTheDocument();
    expect(button("Connect an AI account")).toBeInTheDocument();
    noButton("Add a repo");
    expect(button("Let it pick")).toBeDisabled();
    expect(button("Type one")).toBeEnabled();

    rerender(
      <SetupPage detail={setupOf({ repos: true }, { mayDecide: false })} />,
    );
    noButton("Type one");
    noButton(/Turn on/);
    expect(
      screen.getByText("This waits for Ada Cole or an admin."),
    ).toBeInTheDocument();
  });
});

describe("the spec", () => {
  it("shows what nobody confirmed first, and eight at most", async () => {
    const user = userEvent.setup();
    const keeps = Array.from({ length: 10 }, (_, n) => keepOf(`k${n}`));
    render(
      <SpecTab
        detail={detailOf({}, { keeps: [...keeps, keepOf("new", unread)] })}
      />,
    );
    expect(screen.getAllByText(/^Keep /).map((k) => k.textContent)).toEqual([
      "Keep new",
      ...keeps.slice(0, 7).map((k) => k.text),
    ]);
    await user.click(button("Show 3 more"));
    expect(screen.getAllByText(/^Keep /)).toHaveLength(11);
    await user.click(button("Confirm"));
    expect(sent[0].path).toBe("/p1/keeps/new/confirm");
  });

  it("offers to count a new north star, and nothing while it is counted", async () => {
    const user = userEvent.setup();
    const detail = detailOf({
      spec: {
        ...PRODUCT.spec,
        northStar: {
          name: "Crates packed",
          why: "",
          turnedDown: [],
          since: "2026-02-03T09:00:00.000Z",
          pickedBy: "ada",
        },
      },
    });
    const { rerender } = render(
      <SpecTab
        detail={{ ...detail, setup: { ...detail.setup, count: "done" } }}
      />,
    );
    expect(screen.getByText("Crates packed")).toBeInTheDocument();
    expect(screen.queryByText(/does not count it yet/)).toBeNull();
    rerender(
      <SpecTab
        detail={{ ...detail, setup: { ...detail.setup, count: "todo" } }}
      />,
    );
    expect(screen.getByText(/does not count it yet/)).toBeInTheDocument();
    await user.click(button("It is counted already"));
    expect(sent[0]).toMatchObject({
      path: "/p1/setup/count",
      body: { alreadyCounted: true },
    });
  });

  it("drops a must-keep only with a reason", async () => {
    const user = userEvent.setup();
    render(<SpecTab detail={detailOf({}, { keeps: [keepOf("a")] })} />);
    await user.click(button("Change: Keep a"));
    await user.click(button("Drop it on purpose"));
    expect(button("Drop it")).toBeDisabled();
    await user.type(
      screen.getByLabelText("Why customers can do without it"),
      "Labels do this now",
    );
    await user.click(button("Drop it"));
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/p1/keeps/a/drop",
        body: { why: "Labels do this now" },
      },
    ]);
  });

  it("can be read by everyone and changed by those who may decide", () => {
    render(
      <SpecTab
        detail={detailOf(
          { mayDecide: false },
          { keeps: [keepOf("a"), keepOf("b", unread)] },
        )}
      />,
    );
    expect(screen.getByText("Not confirmed")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});

describe("the settings", () => {
  it("saves a field when the person leaves it, and keeps what was refused", async () => {
    const user = userEvent.setup();
    render(<SettingsPage detail={detailOf({})} />);
    await user.click(button("Agents & limits"));
    const limit = screen.getByLabelText("Each change pauses after");
    await user.click(limit);
    await user.tab();
    expect(sent).toEqual([]);

    await user.clear(limit);
    await user.type(limit, "none{Enter}");
    expect(await screen.findByText("Use a number above 0")).toBeInTheDocument();
    expect(limit).toHaveValue("none");
    expect(sent).toEqual([]);

    refusal = "That is more than the month";
    await user.clear(limit);
    await user.type(limit, "$400");
    await user.tab();
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(limit).toHaveValue("$400");
    expect(sent).toEqual([
      {
        method: "PATCH",
        path: "/p1",
        body: { settings: { changeLimitUsd: 400 } },
      },
    ]);
  });

  it("calls a source connected only when something came from it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SettingsPage detail={detailOf({})} />);
    await user.click(button("Agents & limits"));
    expect(screen.getAllByText("Not connected")).toHaveLength(2);
    expect(screen.queryByText("Recordings")).not.toBeInTheDocument();

    act(() =>
      setConnected({
        github: [{ id: "g1" }],
        bolster: [{ usedAt: "2026-02-03T09:00:00.000Z" }],
      }),
    );
    expect(screen.getByText(/none for this product yet/)).toBeInTheDocument();

    const week = {
      week: "2026-02-02",
      people: 3,
      uses: 9,
      everyone: null,
      firstTime: null,
      started: null,
      finished: null,
      failed: null,
      northStar: "",
    };
    rerender(<SettingsPage detail={detailOf({ usage: [week] })} />);
    expect(screen.getAllByText("Not connected")).toHaveLength(1);
  });

  it("picks a model of any connected account for each role", async () => {
    const user = userEvent.setup();
    useModels.setState({
      providers: [account("crane", "Crane One"), account("lift", "Lift One")],
      agents: {},
    });
    const picked = {
      build: { provider: "lift", model: { id: "lift-1", name: "Lift One" } },
      check: { provider: "lift", model: { id: "lift-0", name: "Lift Zero" } },
    };
    const settings = { ...PRODUCT.settings, agents: picked };
    const { rerender } = render(
      <SettingsPage detail={detailOf({ settings })} />,
    );
    await user.click(button("Agents & limits"));
    expect(screen.getByLabelText("Talks and plans")).toHaveTextContent(
      "HQ's pick (Crane One)",
    );
    expect(screen.getByLabelText("Builds")).toHaveTextContent("Lift One");
    expect(screen.getByText(/Lift Zero is no longer available/)).toBeVisible();

    await user.click(screen.getByLabelText("Talks and plans"));
    await user.click(screen.getByRole("option", { name: /Lift One/ }));
    await user.click(screen.getByLabelText("Builds"));
    await user.click(
      screen.getByRole("option", { name: /HQ's pick \(Crane One\)/ }),
    );
    expect(sent.map((s) => s.body)).toEqual([
      { settings: { agents: { plan: { provider: "lift", model: "lift-1" } } } },
      { settings: { agents: { build: null } } },
    ]);

    rerender(
      <SettingsPage detail={detailOf({ settings, mayDecide: false })} />,
    );
    expect(screen.queryByLabelText("Builds")).not.toBeInTheDocument();
    expect(screen.getByText("Lift One")).toBeVisible();
    // It names nothing that they cannot do.
    expect(screen.queryByText(/Pick from/)).not.toBeInTheDocument();
    expect(screen.getByText(/^To change one, ask .*an admin\.$/)).toBeVisible();
  });

  it("removes only a product nobody set up", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SettingsPage detail={detailOf({})} />);
    noButton("Remove");
    rerender(<SettingsPage detail={detailOf({ stage: "off" })} />);
    await user.click(button("Remove"));
    expect(sent).toEqual([]);
    await user.click(button("Remove it"));
    expect(sent[0]).toMatchObject({ method: "DELETE", path: "/p1" });
    expect(useProducts.getState().place).toEqual({ page: "all" });
  });
});
