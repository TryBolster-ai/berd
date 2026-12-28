import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { lazy } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setConnected } from "../../apps/__tests__/connected";
import { OpensLater } from "../../components/OpensLater";
import { callHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { clearSent, editDraft, useDrafts } from "../drafts";
import { ProductsView } from "../ProductsView";
import { SidebarProducts } from "../SidebarProducts";
import type { Product, ProductDetail, ProductsHome } from "../types";
import { openProduct, productApi, useProducts } from "../useProducts";
import { product as example } from "./examples";

vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: vi.fn(),
}));
const server = vi.mocked(callHqServer);

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

/** Opens a product as somebody would from the sidebar. */
function open(own: Partial<Product>, home: Partial<ProductsHome> = {}) {
  const product = {
    id: "p1",
    name: "Visits",
    handle: "visits",
    stage: "on",
    paused: false,
    responsibleId: null,
    covers: "",
    words: [],
    settings: {
      build: "ask",
      changeLimitUsd: 10,
      deepLimitUsd: 40,
      monthLimitUsd: 100,
      designSystemId: "s1",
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
    needsYou: 0,
    nextCheckAt: "2026-01-05T06:00:00Z",
    mayDecide: true,
    usage: [],
    keeps: { confirmed: 0, unread: 0 },
    ...own,
  } as unknown as Product;
  const detail = {
    product,
    messages: [],
    changes: [],
    screens: [],
    mockups: [],
    keeps: [],
    bugs: [],
    releases: [],
    people: [],
    routines: [],
    competitors: { readAt: null, names: [], rows: [] },
    lessons: [],
    spentThisMonth: 0,
    busy: null,
    setup: {
      repos: false,
      northStar: false,
      count: "todo",
      countChangeId: null,
      baseline: "todo",
      left: ["Tie a repo"],
    },
  } as unknown as ProductDetail;
  server.mockImplementation(async (_method, path) =>
    path.endsWith("/p1") ? detail : useProducts.getState().home,
  );
  useProducts.setState({
    home: {
      products: [product],
      systems: [],
      allPaused: false,
      ...home,
    } as unknown as ProductsHome,
    details: { p1: detail },
    place: { page: "all" },
  });
  openProduct("p1");
  render(<ProductsView />);
}

beforeEach(() => {
  server.mockReset();
  useDrafts.setState({}, true);
  setConnected({ github: [{}], anthropic: [{}] });
  useBolsterHqStore.setState({ serverAuthenticated: false, people: [] });
});

describe("the pages of a product", () => {
  it("open on Overview with inline setup until it is on, with Build and Product chat beside it", async () => {
    const user = userEvent.setup();
    open({ stage: "setup" });
    expect(button(/Overview/)).toHaveAttribute("aria-current", "page");
    expect(
      screen.getByRole("region", { name: "Product setup" }),
    ).toBeInTheDocument();
    await user.click(button("Build"));
    await user.click(button("Product chat"));
    expect(screen.getByRole("log", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByText(/builds nothing you ask for/)).toBeInTheDocument();
  });

  it("open on Overview once it is on, with Overview, Build, and Settings tabs", () => {
    open({});
    noButton("Set up");
    expect(button("Overview")).toHaveAttribute("aria-current", "page");
    const pages = within(
      screen.getByRole("navigation", { name: "Pages of this product" }),
    );
    expect(pages.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Overview",
      "Build",
      "Settings",
    ]);
    expect(screen.getByText(/Next check/)).toBeInTheDocument();
  });

  it("say at the top of each what is not connected yet", async () => {
    const user = userEvent.setup();
    setConnected({ anthropic: [{}] });
    open({});
    expect(button("Connect GitHub")).toBeInTheDocument();
    noButton("Connect an AI account");
    await user.click(button("Build"));
    expect(button("Connect GitHub")).toBeInTheDocument();
  });

  it("promise no check while everything is paused", () => {
    open({}, { allPaused: true });
    expect(screen.getByText(/Everything is paused/)).toBeInTheDocument();
    expect(screen.queryByText(/Next check/)).not.toBeInTheDocument();
    noButton("Pause");
  });

  it("keep what somebody has written while they look at another one", async () => {
    const user = userEvent.setup();
    open({});
    await user.click(button("Build"));
    await user.click(button("Product chat"));
    await user.type(screen.getByLabelText(/Ask @visits/), "Show the tide");
    await user.click(button("Overview"));
    await user.click(button("Build"));
    await user.click(button("Product chat"));
    expect(screen.getByLabelText(/Ask @visits/)).toHaveValue("Show the tide");
  });

  it("opens Master spec, Designs, and Settings under the 3-tab header", async () => {
    const user = userEvent.setup();
    open({});
    await user.click(button("Build"));
    const strip = within(
      screen.getByRole("region", {
        name: "Master spec, designs, and design system",
      }),
    );
    await user.click(strip.getByRole("button", { name: "Open" }));
    expect(useProducts.getState().place).toMatchObject({ tab: "spec" });
    expect(
      within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText(
        "Master spec",
      ),
    ).toBeInTheDocument();

    await user.click(button("Build"));
    await user.click(
      within(
        screen.getByRole("region", {
          name: "Master spec, designs, and design system",
        }),
      ).getByRole("button", { name: "Canvas" }),
    );
    expect(useProducts.getState().place).toMatchObject({ tab: "design" });

    await user.click(button("Settings"));
    expect(useProducts.getState().place).toMatchObject({ settings: true });
    expect(button("Settings")).toHaveAttribute("aria-current", "page");
  });
});

describe("a product without a product manager", () => {
  const repo = {
    id: "r1",
    repo: "harbour/app",
    connectionId: "c1",
    access: "change",
    isHq: false,
  };
  const pages = () =>
    within(screen.getByRole("navigation", { name: "Pages of this product" }));
  const withRepo = (over = {}) =>
    ({ repos: [{ ...repo, ...over }] }) as unknown as Partial<Product>;

  it("opens on Build when code may be changed, with 3 tabs (Overview, Build, Settings)", async () => {
    const user = userEvent.setup();
    open({ stage: "off", ...withRepo() });
    expect(button("Build")).toHaveAttribute("aria-current", "page");
    expect(
      pages()
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Overview", "Build", "Settings"]);
    // Inline setup lives at the top of Overview until turned on.
    await user.click(button(/Overview/));
    expect(
      screen.getByRole("region", { name: "Product setup" }),
    ).toBeInTheDocument();
  });

  it("opens on Overview with inline setup while that is what people do there", () => {
    open({ stage: "setup", ...withRepo() });
    expect(button(/Overview/)).toHaveAttribute("aria-current", "page");
  });

  it("opens on Overview with inline setup when nobody may change the code", () => {
    open({ stage: "off", ...withRepo({ access: "read" }) });
    expect(pages().getByRole("button", { name: /Overview/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("asks for GitHub on Coding desk, and for no AI account", async () => {
    const user = userEvent.setup();
    setConnected({});
    open({ stage: "off", ...withRepo() });
    expect(button("Connect GitHub")).toBeInTheDocument();
    expect(
      screen.getByText(/opens the pull request there/),
    ).toBeInTheDocument();
    noButton("Connect an AI account");
    await user.click(button(/Overview/));
    expect(button("Connect an AI account")).toBeInTheDocument();
  });

  it("is in the sidebar once somebody codes on it, and HQ itself always is", () => {
    const off = { stage: "off", coding: 0 } as const;
    const list = [
      example({ ...off, id: "a", name: "Anchors" }),
      example({ ...off, id: "b", name: "Buoys", ...withRepo() }),
      example({ ...off, id: "c", name: "Charts", ...withRepo(), coding: 1 }),
      example({ ...off, id: "d", name: "Dock", ...withRepo({ isHq: true }) }),
    ];
    useProducts.setState({
      home: {
        products: list,
        unsorted: [],
        systems: [],
      } as unknown as ProductsHome,
      place: { page: "all" },
    });
    render(<SidebarProducts title="Products" />);
    expect(button("Charts")).toBeInTheDocument();
    expect(button("Dock")).toBeInTheDocument();
    noButton("Anchors");
    noButton("Buoys");
  });
});

describe("a draft", () => {
  it("loses only what was sent", () => {
    const sent = { text: "Fix it ", pictureId: "one", marks: [] };
    editDraft("k", () => sent);
    editDraft("k", (now) => ({ text: `${now.text}and more` }));
    clearSent("k", sent);
    expect(useDrafts.getState().k).toMatchObject({
      text: "and more",
      pictureId: null,
    });
    editDraft("k", () => ({ text: "Something else", pictureId: "two" }));
    clearSent("k", sent);
    expect(useDrafts.getState().k).toMatchObject({
      text: "Something else",
      pictureId: "two",
    });
  });
});

describe("what somebody does on the server", () => {
  it("counts as done when only the reading after it fails", async () => {
    server.mockImplementation(async (method) => {
      if (method === "POST") return { product: { id: "p9" } };
      throw new Error("The server is restarting");
    });
    await expect(
      productApi.create({ name: "Orders", covers: "" }),
    ).resolves.toEqual({ product: { id: "p9" } });
  });
});

describe("a part that is fetched when it is opened", () => {
  it("is missing alone when it cannot be fetched", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const Gone = lazy(() => Promise.reject(new Error("404")));
    render(
      <>
        <p>The rest of HQ</p>
        <OpensLater>
          <Gone />
        </OpensLater>
      </>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /could not be opened/,
    );
    expect(button("Reload HQ")).toBeInTheDocument();
    expect(screen.getByText("The rest of HQ")).toBeInTheDocument();
    quiet.mockRestore();
  });
});
