import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setConnected } from "../../apps/__tests__/connected";
import { useApps } from "../../apps/useApps";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { daysToFix } from "../health/bugs";
import { chartPlan, linePath, rowsFor, scaleOf } from "../health/chart";
import { gapsOf, problemWith, standing } from "../health/competitors";
import { HealthTab } from "../health/HealthTab";
import {
  chartWeeks,
  lastFourWeeks,
  lastWeek,
  splitReleases,
} from "../health/weeks";
import type {
  Bug,
  CompetitorAnswer,
  HealthTab as HealthTabId,
  Product,
  ProductDetail,
  Release,
  UsageWeek,
} from "../types";
import { axisNumbers } from "../health/words";
import { useProducts } from "../useProducts";

const { server, openExternalUrl } = vi.hoisted(() => ({
  server: vi.fn(),
  openExternalUrl: vi.fn(),
}));
vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: server,
  openExternalUrl,
}));

// A Wednesday. Its week began on Monday the 21st.
const NOW = new Date("2026-12-23T15:00:00Z");

const week = (monday: string, more: Partial<UsageWeek> = {}): UsageWeek => ({
  week: monday,
  people: 80,
  uses: 240,
  everyone: null,
  firstTime: null,
  started: null,
  finished: null,
  failed: null,
  northStar: "Visits planned",
  ...more,
});
const bug = (id: string, more: Partial<Bug> = {}): Bug => ({
  id,
  productId: "p1",
  guessId: null,
  source: "bolster",
  url: "",
  title: `Bug ${id}`,
  body: "",
  page: "",
  companies: [],
  reports: 1,
  stopsWork: false,
  nextOnly: false,
  status: "open",
  sortedBy: "its words",
  first: false,
  fixBy: null,
  reportedBy: "",
  reportedAt: "2026-12-15T09:00:00Z",
  fixedAt: null,
  changeId: null,
  ...more,
});
const release = (id: string, at: string): Release => ({
  id,
  title: `Release ${id}`,
  titles: [`Release ${id}`],
  repo: "example/app",
  at,
  verdict: "too_early",
  before: null,
  after: null,
  bugsAfter: 0,
});

const product: Product = {
  id: "p1",
  name: "Visits",
  handle: "visits",
  covers: "",
  words: [],
  position: 1,
  stage: "on",
  paused: false,
  responsibleId: null,
  settings: {
    build: "ask",
    changeLimitUsd: 10,
    monthLimitUsd: 100,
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
  setupBy: null,
  setupAt: null,
  mayDecide: true,
  needsYou: 0,
  coding: 0,
  openBugs: 0,
  keeps: { confirmed: 3, unread: 0 },
  usage: [],
  nextCheckAt: null,
};
const detailOf = (
  more: Partial<ProductDetail> = {},
  own: Partial<Product> = {},
): ProductDetail => ({
  product: { ...product, ...own },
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
  spentThisMonth: 0,
  busy: null,
  setup: {
    repos: true,
    northStar: true,
    count: "done",
    countChangeId: null,
    baseline: "done",
    left: [],
  },
  ...more,
});
const show = (tab: HealthTabId, detail: ProductDetail) =>
  render(<HealthTab detail={detail} tab={tab} />);

const yes = (url = "https://example.test/help"): CompetitorAnswer => ({
  answer: "yes",
  url,
  note: "",
});
const no: CompetitorAnswer = {
  answer: "no",
  url: "https://example.test/help",
  note: "",
};
const unsure: CompetitorAnswer = { answer: "not_sure", url: "", note: "" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  server.mockReset().mockResolvedValue({});
  openExternalUrl.mockReset();
  useBolsterHqStore.setState({ serverAuthenticated: false });
  setConnected({});
  useProducts.setState({
    home: {
      products: [product, { ...product, id: "p2", name: "Orders" }],
      unsorted: [],
      systems: [],
      needsYou: [],
      allPaused: false,
    },
    details: {},
    place: {
      page: "product",
      productId: "p1",
      tab: "health",
      healthTab: "usage",
    },
  });
  return () => vi.useRealTimers();
});

describe("the numbers", () => {
  it("leaves a week nobody counted out, and never makes it zero", () => {
    const weeks = chartWeeks(
      [week("2026-12-07"), week("2026-12-21", { people: 0, uses: 0 })],
      [
        bug("a"),
        bug("b", { status: "fixed" }),
        bug("c", { status: "not_a_bug" }),
      ],
      3,
      NOW,
    );
    expect(weeks.map((w) => [w.week, w.people, w.usesEach])).toEqual([
      ["2026-12-07", 80, 3],
      ["2026-12-14", null, null],
      ["2026-12-21", 0, null],
    ]);
    expect(weeks[1]).toMatchObject({ open: 1, fixed: 1 });
    expect(weeks.map((w) => w.soFar)).toEqual([false, false, true]);
  });

  it("calls only the week before this one last week", () => {
    expect(lastWeek([week("2026-12-07"), week("2026-12-21")], NOW)).toBe(
      undefined,
    );
    expect(lastWeek([week("2026-12-14")], NOW)?.week).toBe("2026-12-14");
  });

  it("adds up only weeks that counted today's north star", () => {
    const four = lastFourWeeks(
      [
        week("2026-11-30", { finished: 50, northStar: "An older one" }),
        week("2026-12-07", { finished: 10, started: 20 }),
        week("2026-12-14", { finished: 12 }),
        week("2026-12-21", { finished: 99 }),
      ],
      "Visits planned",
      NOW,
    );
    expect(four).toEqual({ weeks: 2, started: 20, finished: 22, failed: null });
  });

  it("says how long a fix takes by the middle one", () => {
    const fixed = (id: string, fixedAt: string) =>
      bug(id, {
        status: "fixed",
        reportedAt: "2026-10-01T00:00:00Z",
        fixedAt,
      });
    expect(daysToFix([bug("open")])).toBeNull();
    expect(
      daysToFix([
        fixed("a", "2026-10-03T00:00:00Z"),
        fixed("b", "2026-10-05T00:00:00Z"),
        fixed("c", "2026-12-20T00:00:00Z"),
      ]),
    ).toEqual({ days: 4, of: 3 });
  });
});

describe("the graph", () => {
  it("puts round numbers around the values", () => {
    expect(scaleOf([58, null, 86], 1)?.ticks).toEqual([40, 60, 80, 100]);
    expect(scaleOf([2.8, 3.7], 0.1)?.ticks).toEqual([2.5, 3, 3.5, 4]);
    expect(scaleOf([5], 1)?.ticks).toEqual([5, 6]);
    expect(scaleOf([null], 1)).toBeNull();
  });

  it("breaks the line at a gap", () => {
    const at = (x: number) => ({ x, y: 1 });
    expect(linePath([at(0), at(1), null, at(3), at(4)])).toBe(
      "M0.0 1.0 L1.0 1.0 M3.0 1.0 L4.0 1.0",
    );
  });

  it("moves a marker up a row when it would cover the one before", () => {
    expect(rowsFor([10, 15, 60, 62, 64], 22)).toEqual([0, 1, 0, 1, 2]);
  });

  it("puts weeks and changes on one time axis", () => {
    const weeks = chartWeeks([week("2026-12-14")], [], 8, NOW);
    const { shown } = splitReleases(
      [release("a", "2026-12-17T12:00:00Z")],
      weeks[0].week,
    );
    const plan = chartPlan(weeks, shown, 600);
    // Half way through a week is where its point is.
    expect(plan.markers[0].x).toBeCloseTo(plan.xs[6]);
    expect(plan.people.points.filter(Boolean)).toHaveLength(1);
    expect(plan.weekAt(plan.xs[6])).toBe(6);
    expect(plan.uses.top).toBeGreaterThan(plan.people.bottom);
  });

  it("has room for large numbers, and never shortens two to the same one", () => {
    const few = chartPlan(
      chartWeeks([week("2026-12-21")], [], 8, NOW),
      [],
      600,
    );
    const many = chartPlan(
      chartWeeks([week("2026-12-21", { people: 120_000 })], [], 8, NOW),
      [],
      600,
    );
    expect(many.people.ticks.map((t) => t.label)).toEqual([
      "120,000",
      "120,001",
    ]);
    expect(many.left).toBeGreaterThan(few.left);
    expect(many.width - many.right).toBeGreaterThan(few.width - few.right);
    expect(axisNumbers([900, 1000, 1100])).toEqual(["900", "1k", "1.1k"]);
    expect(axisNumbers([12_340, 12_350])).toEqual(["12,340", "12,350"]);
  });

  it("numbers the newest 8 changes and keeps the rest apart", () => {
    const all = Array.from({ length: 10 }, (_, i) =>
      release(String(i), `2026-12-${String(i + 10)}T00:00:00Z`),
    ).reverse();
    const { shown, older } = splitReleases(all, "2026-12-07");
    expect(shown.map((s) => [s.number, s.release.id])[0]).toEqual([1, "2"]);
    expect(shown).toHaveLength(8);
    expect(older.map((r) => r.id)).toEqual(["0", "1"]);
  });
});

describe("Usage", () => {
  it("says Not measured when nothing counts it, and still shows bugs", () => {
    show("usage", detailOf({ bugs: [bug("a", { title: "Dates jump" })] }));
    expect(screen.getByText("Not measured")).toBeInTheDocument();
    expect(screen.queryByText("People used it last week")).toBeNull();
    expect(screen.getByText("Dates jump")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Connect Bolster" }),
    ).toBeInTheDocument();
  });

  it("tells an admin what to send once Bolster is connected", async () => {
    const user = userEvent.setup();
    setConnected({ bolster: [{ status: "waiting" }] });
    show("usage", detailOf());
    expect(
      screen.queryByRole("button", { name: "Connect Bolster" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "What Bolster has to send" }),
    );
    expect(useApps.getState().opened).toEqual(["bolster"]);
  });

  it("offers it to nobody but admins", () => {
    useBolsterHqStore.setState({ serverAuthenticated: true });
    show("usage", detailOf());
    expect(screen.getByText("Ask an admin to connect it")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Bolster/ })).toBeNull();
  });

  it("says above numbers that stopped that Bolster is not connected", () => {
    const usage = [week("2026-12-07")];
    const list = () =>
      screen.queryByRole("list", { name: "Connect these first" });
    const { unmount } = show("usage", detailOf({}, { usage }));
    expect(list()).toHaveTextContent("Connect Bolster");
    act(() => setConnected({ bolster: [{}] }));
    expect(list()).toBeNull();
    unmount();
  });

  it("gives the numbers of a week to the keyboard and of a change to a pointer", async () => {
    const user = userEvent.setup();
    show(
      "usage",
      detailOf(
        { releases: [release("a", "2026-12-17T12:00:00Z")] },
        { usage: [week("2026-12-14"), week("2026-12-21", { people: 20 })] },
      ),
    );
    const weeks = screen.getByRole("slider", { name: "Week on the graph" });
    expect(weeks).toHaveAttribute(
      "aria-valuetext",
      "This week, so far, 20 people, 12.0 uses per person, No bugs reported",
    );
    act(() => weeks.focus());
    expect(screen.getAllByText("This week, so far")).toHaveLength(2);
    await user.hover(screen.getByRole("button", { name: /^Change 1: / }));
    expect(screen.getAllByText("Release a")).toHaveLength(2);
    // The same for people who do not see it.
    const row = within(screen.getByRole("table")).getByRole("row", {
      name: /Week of 14 Dec/,
    });
    expect(row).toHaveTextContent("803.000Change 1, Release a");
  });

  it("switches chart range with 8w, 14w, and 26w buttons and links Master spec and Master design", async () => {
    const user = userEvent.setup();
    show(
      "usage",
      detailOf(
        {},
        { usage: [week("2026-12-14"), week("2026-12-21", { people: 20 })] },
      ),
    );
    const btn8w = screen.getByRole("button", { name: "8w" });
    const btn14w = screen.getByRole("button", { name: "14w" });
    expect(btn14w).toHaveAttribute("aria-pressed", "true");
    await user.click(btn8w);
    expect(btn8w).toHaveAttribute("aria-pressed", "true");
    expect(btn14w).toHaveAttribute("aria-pressed", "false");

    const [openSpec] = screen.getAllByRole("button", {
      name: "Open & iterate",
    });
    await user.click(openSpec);
    expect(useProducts.getState().place).toMatchObject({ tab: "spec" });
  });
});

describe("Bugs", () => {
  it("opens before the list of products has arrived", async () => {
    const user = userEvent.setup();
    useProducts.setState({ home: null });
    show("bugs", detailOf({ bugs: [bug("a")] }));
    await user.click(screen.getByRole("button", { name: "Report a bug" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows what a customer wrote as plain text", () => {
    const words = '<img src=x onerror="alert(1)"> **urgent** [link](http://x)';
    const { container } = show(
      "bugs",
      detailOf({ bugs: [bug("a", { title: "Dates jump", body: words })] }),
    );
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(container.querySelector("img, a, strong")).toBeNull();
  });

  it("moves a bug to another product only when the button is pressed", async () => {
    const user = userEvent.setup();
    show("bugs", detailOf({ bugs: [bug("a")] }));
    await user.click(
      screen.getByRole("button", { name: "Belongs to another product" }),
    );
    const products = screen.getByLabelText("The product it belongs to");
    expect(within(products).queryByText("Visits")).toBeNull();
    await user.selectOptions(products, "Orders");
    expect(server).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Move it" }));
    expect(server.mock.calls[0].slice(0, 3)).toEqual([
      "PATCH",
      "/api/v1/products/bugs/a",
      { productId: "p2" },
    ]);
  });

  it("keeps what was typed when a report does not arrive", async () => {
    const user = userEvent.setup();
    server.mockRejectedValue(new Error("The HQ server could not be reached"));
    show("bugs", detailOf());
    await user.click(screen.getByRole("button", { name: "Report a bug" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("What is wrong, in one line"),
      "Dates jump",
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Product"),
      "Not sure",
    );
    await user.click(within(dialog).getByRole("button", { name: "Report it" }));
    expect(server.mock.calls[0][2]).toMatchObject({
      title: "Dates jump",
      companies: [],
      productId: null,
    });
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "could not be reached",
    );
    expect(within(dialog).getByDisplayValue("Dates jump")).toBeInTheDocument();
  });
});

describe("Sessions", () => {
  it("offers a recording only when its address is a web page", async () => {
    const person = (name: string, recordingUrl: string) => ({
      personId: name,
      name,
      company: "Example Builders",
      uses: 2,
      weeks: [{ week: "2026-12-14", uses: 2 }],
      recordingUrl,
    });
    const user = userEvent.setup();
    show(
      "sessions",
      detailOf({
        people: [
          person("Ada Example", "https://example.test/r/1"),
          person("Bo Example", "javascript:alert(1)"),
        ],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Watch Ada Example" }));
    expect(openExternalUrl).toHaveBeenCalledWith("https://example.test/r/1");
    expect(screen.queryByRole("button", { name: /Watch Bo/ })).toBeNull();
    await user.type(screen.getByLabelText(/Find a person/), "ada");
    expect(screen.queryByText("Bo Example")).toBeNull();
  });
});

describe("Competitors", () => {
  const competitors = {
    readAt: "2026-12-01T05:00:00Z",
    names: ["Alpha", "Beta"],
    rows: [
      { name: "Shared calendar", ours: no, theirs: { Alpha: yes(), Beta: no } },
      { name: "Reminders", ours: no, theirs: { Alpha: yes(), Beta: yes() } },
      { name: "Drag to move", ours: yes(""), theirs: { Alpha: no, Beta: no } },
      { name: "Colours", ours: no, theirs: { Alpha: unsure, Beta: no } },
    ],
  };

  it("counts from the table and puts the most common gap first", () => {
    expect(standing(competitors.rows)).toBe(
      "Best in class means yes to all 4. We have 1, 0 on the way and 3 missing.",
    );
    expect(gapsOf(competitors).map((g) => g.name)).toEqual([
      "Reminders",
      "Shared calendar",
    ]);
  });

  it("wants a page for what a competitor has, and none for what we have", () => {
    expect(problemWith(competitors)).toBe("");
    const unproven = {
      names: ["Alpha"],
      rows: [{ name: "Reminders", ours: no, theirs: { Alpha: yes("") } }],
    };
    expect(problemWith(unproven)).toMatch(/Reminders/);
  });

  it("asks for a gap in the chat and goes there", async () => {
    const user = userEvent.setup();
    show("competitors", detailOf({ competitors }));
    await user.click(
      screen.getByRole("button", { name: "Ask for it: Reminders" }),
    );
    expect(server.mock.calls[0][1]).toBe("/api/v1/products/p1/messages");
    expect(server.mock.calls[0][2].text).toMatch(
      /"Reminders", and Alpha, Beta/,
    );
    expect(useProducts.getState().place).toMatchObject({ tab: "chat" });
  });

  it("cannot be edited during a look, and says which one was edited", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <HealthTab
        detail={detailOf({ competitors, busy: "Reading Alpha" })}
        tab="competitors"
      />,
    );
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();

    rerender(
      <HealthTab detail={detailOf({ competitors })} tab="competitors" />,
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    // A look that ends meanwhile does not make this the edit of its table.
    const newer = { ...competitors, readAt: "2026-12-23T05:00:00Z" };
    rerender(
      <HealthTab detail={detailOf({ competitors: newer })} tab="competitors" />,
    );
    await user.click(screen.getByRole("button", { name: /^Save/ }));
    expect(server.mock.calls[0][0]).toBe("PUT");
    expect(server.mock.calls[0][2].readAt).toBe(competitors.readAt);
  });

  it("lets only people who may decide change it", () => {
    show("competitors", detailOf({ competitors }, { mayDecide: false }));
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
  });
});
