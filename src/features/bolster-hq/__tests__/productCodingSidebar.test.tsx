import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setFoldersOpen } from "../files/drive/openFolders";
import { useFiles } from "../files/useFiles";
import { SidebarProducts } from "../products/SidebarProducts";
import type { Product, ProductsHome } from "../products/types";
import { openProduct, useProducts } from "../products/useProducts";
import {
  type LocalChangeSummary,
  useLocalChangesSummary,
} from "../store/localChangesSummary";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { StuffTree } from "../stuff/StuffTree";
import { useStuff } from "../stuff/useStuff";
import { useStuffTree } from "../stuff/useStuffTree";
import type { SidebarItem } from "../types";

vi.mock("../files/drive/useOuterRows", () => ({
  useOuterRows: (_list: unknown, count: number) => ({
    height: 0,
    show: () => {},
    lines: Array.from({ length: count }, (_, index) => ({ index, top: 0 })),
  }),
}));

const product = (overrides: Partial<Product> = {}): Product => ({
  id: "hq",
  name: "Bolster HQ",
  handle: "bolster-hq",
  covers: "",
  words: [],
  position: 0,
  stage: "on",
  paused: false,
  responsibleId: null,
  settings: {
    build: "ask",
    changeLimitUsd: 5,
    deepLimitUsd: 40,
    monthLimitUsd: 100,
    designSystemId: "default",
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
  repos: [
    {
      id: "r1",
      repo: "harbour/hq",
      connectionId: "gh1",
      access: "change",
      baseBranch: "main",
      liveBranch: "main",
      folders: [],
      note: "",
      isHq: true,
    },
  ],
  setupBy: null,
  setupAt: null,
  mayDecide: true,
  needsYou: 2,
  coding: 1,
  openBugs: 0,
  keeps: { confirmed: 0, unread: 0 },
  usage: [],
  nextCheckAt: null,
  ...overrides,
});

const session = (
  overrides: Partial<LocalChangeSummary> = {},
): LocalChangeSummary => ({
  changeId: "c1",
  productId: "hq",
  title: "Fix sidebar layout",
  status: "Working",
  attention: "working",
  commitState: "in_progress",
  isWorking: true,
  ...overrides,
});

const ITEMS: SidebarItem[] = [
  {
    id: "products",
    kind: "builtin",
    title: "Products",
    position: 1,
    hidden: false,
  },
  {
    id: "channels",
    kind: "builtin",
    title: "Channels",
    position: 2,
    hidden: false,
  },
];

function StuffTreeHarness({ mayArrange = true }: { mayArrange?: boolean }) {
  const { tree } = useStuffTree(ITEMS);
  return (
    <StuffTree
      tree={tree}
      title="Stuff"
      mayArrange={mayArrange}
      mayAddProducts={false}
      openDialog={vi.fn()}
      put={vi.fn()}
    />
  );
}

beforeEach(() => {
  localStorage.clear();
  useBolsterHqStore.setState({
    currentUserId: "ada",
    view: "channel",
    activeChannelId: "general",
    activeChannelTab: "chat",
    channels: [],
    dashboards: [],
  });
  useFiles.setState({ files: {}, loaded: true, problem: null });
  useStuff.setState({
    places: [
      { id: "folder:hq", parentId: null, position: 1000, title: "HQ" },
      { id: "product:hq", parentId: "folder:hq", position: 1000, title: "" },
    ],
    settled: true,
  });
  useProducts.setState({
    home: {
      products: [
        product(),
        product({ id: "boats", name: "Boats", needsYou: 0, coding: 0 }),
      ],
      unsorted: [],
      systems: [],
      needsYou: [],
      allPaused: false,
    } as ProductsHome,
    details: {},
    place: { page: "all" },
  });
  useLocalChangesSummary.setState({
    items: [
      session(),
      session({
        changeId: "c2",
        title: "Polish buttons",
        status: "Waits for your answer",
        attention: "waiting",
        isWorking: false,
      }),
    ],
    shortcutsOpen: false,
  });
  setFoldersOpen(["folder:hq"], true);
  setFoldersOpen(["closed:product:hq"], false);
});

describe("products acting like folders for coding sessions in StuffTree", () => {
  it("shows coding sessions under their product by default and folds them with the chevron", async () => {
    const user = userEvent.setup();
    render(<StuffTreeHarness />);

    expect(screen.getByRole("button", { name: /^Bolster HQ/ })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Fix sidebar layout" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Polish buttons" }),
    ).toBeVisible();
    // A product without local coding sessions has no chevron.
    expect(
      screen.queryByRole("button", { name: /^(Open|Close) Boats$/ }),
    ).not.toBeInTheDocument();
    // Coding sessions do not get Stuff arrangement action menus.
    expect(
      screen.queryByRole("button", { name: "Actions for Fix sidebar layout" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close Bolster HQ" }));
    expect(
      screen.queryByRole("button", { name: "Fix sidebar layout" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Polish buttons" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open Bolster HQ" }));
    expect(
      screen.getByRole("button", { name: "Fix sidebar layout" }),
    ).toBeVisible();
  });

  it("opens a coding session on click, opens the product without codingId on product click, and auto-expands when jumping to a session", async () => {
    const user = userEvent.setup();
    render(<StuffTreeHarness />);

    await user.click(
      screen.getByRole("button", { name: "Fix sidebar layout" }),
    );
    expect(useBolsterHqStore.getState().view).toBe("product");
    expect(useProducts.getState().place).toMatchObject({
      page: "product",
      productId: "hq",
      tab: "code",
      codingId: "c1",
    });

    // Clicking the product itself returns to the product rather than staying on codingId.
    await user.click(screen.getByRole("button", { name: /^Bolster HQ/ }));
    expect(useProducts.getState().place).toMatchObject({
      page: "product",
      productId: "hq",
      codingId: undefined,
    });

    // Collapse the product and jump to a coding session: it re-opens automatically.
    await user.click(screen.getByRole("button", { name: "Close Bolster HQ" }));
    expect(
      screen.queryByRole("button", { name: "Polish buttons" }),
    ).not.toBeInTheDocument();
    act(() => openProduct("hq", { tab: "code", codingId: "c2" }));
    expect(
      await screen.findByRole("button", { name: "Polish buttons" }),
    ).toBeVisible();
  });
});

describe("products acting like folders for coding sessions in SidebarProducts", () => {
  it("folds and unfolds coding sessions under their product with a chevron", async () => {
    const user = userEvent.setup();
    render(<SidebarProducts title="Products" />);

    expect(
      screen.getByRole("button", { name: /Fix sidebar layout/ }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close Bolster HQ" }));
    expect(
      screen.queryByRole("button", { name: /Fix sidebar layout/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open Bolster HQ" }));
    expect(
      screen.getByRole("button", { name: /Fix sidebar layout/ }),
    ).toBeVisible();
  });
});
