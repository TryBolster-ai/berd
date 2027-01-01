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
import { HqDialog } from "../../components/HqDialog";
import { useMods } from "../../mods/useMods";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPerson, SidebarItem } from "../../types";
import { AppWindow } from "../AppDialog";
import { hasLogo } from "../AppLogo";
import { PageNeeds } from "../AppNeeds";
import { AppsView } from "../AppsView";
import { CATALOG } from "../catalog";
import { marketApps, stateOf } from "../market";
import { neededBy, PAGES, pagesLost, type Need } from "../needs";
import type { OutsideApp } from "../types";
import { openApp, useApps } from "../useApps";
import { OUTSIDE, setConnected, withConnected } from "./connected";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

/** What the server was asked to change, and how it answers. */
let sent: { method: string; path: string; body: unknown }[];
let answer: () => Response;
/** What it says is connected when it is asked again. */
let after: OutsideApp[];

const person = (permissions: HqPerson["permissions"]) =>
  useBolsterHqStore.setState({
    serverAuthenticated: true,
    currentUserId: "ada",
    people: [{ id: "ada", name: "Ada Cole", permissions } as HqPerson],
  });

beforeEach(() => {
  sent = [];
  answer = () => Response.json({ id: "c1", secret: null, secretName: "" });
  after = OUTSIDE;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("http://hq.test/api/v1/apps", "");
    if (init.method === "GET") return Response.json({ apps: after });
    sent.push({
      method: String(init.method),
      path,
      body: init.body && JSON.parse(String(init.body)),
    });
    return answer();
  });
  vi.spyOn(window, "open").mockImplementation(() => null);
  useBolsterHqStore.setState({
    controlPlaneUrl: "http://hq.test",
    sidebarItems: [],
  });
  person(["admin"]);
  setConnected({});
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const link = (over: Partial<SidebarItem>) =>
  ({ id: "l1", kind: "link", title: "GitHub", ...over }) as SidebarItem;

describe("the marketplace", () => {
  it("has each app once, also one that is a website as well", () => {
    const items = [link({ appId: "github", url: "https://github.com" })];
    const apps = marketApps(OUTSIDE, items);
    const ids = apps.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const github = apps.filter((a) => /^GitHub$/.test(a.name));
    expect(github).toHaveLength(1);
    expect(github[0]).toMatchObject({
      outside: { id: "github" },
      item: { id: "l1" },
      site: { catalogId: "github" },
    });
    // Nothing in the catalog is lost: it is there itself, or as its connection.
    const shown = new Set(apps.map((a) => a.site?.catalogId ?? a.id));
    expect(CATALOG.filter((a) => !shown.has(a.id))).toEqual([]);
  });

  it("puts what somebody added first, with its address", () => {
    const items = [link({ title: "Wiki", url: "https://wiki.test/" })];
    expect(marketApps([], items)[0]).toMatchObject({
      name: "Wiki",
      detail: "wiki.test",
      category: null,
      outside: null,
    });
  });

  it("has a logo for every company that can be connected", () => {
    const companies = marketApps(OUTSIDE, []).filter(
      (a) => a.outside && a.site,
    );
    expect(companies.map((a) => a.id)).toEqual([
      "github",
      "anthropic",
      "openai",
      "google",
      "meta-ads",
      "google-ads",
      "bolster",
    ]);
    expect(companies.filter((a) => !hasLogo(a.logo ?? ""))).toEqual([]);
  });

  it("says the worst of several connections", () => {
    const github = (...connections: object[]) =>
      marketApps(withConnected({ github: connections }), []).find(
        (a) => a.id === "github",
      );
    const say = (...connections: object[]) => {
      const app = github(...connections);
      return app && stateOf(app)?.text;
    };
    expect(say()).toBeUndefined();
    expect(say({ id: "a" })).toBe("Connected");
    expect(say({ id: "a" }, { id: "b", status: "waiting" })).toBe("Waiting");
    expect(say({ id: "a" }, { id: "b", status: "broken" })).toBe(
      "Needs attention",
    );
  });

  // Not under "All apps": hundreds of cards make each look at the page slow.
  it("has the same card for each, pin toggles, and a button only for who may use it", () => {
    setConnected({ github: [{}] });
    useApps.setState({ pageMode: "marketplace" });
    const { unmount } = render(<AppsView />);
    fireEvent.click(screen.getByText("Featured"));
    const works = within(screen.getByLabelText("Works with HQ"));
    expect(works.getAllByRole("article")).toHaveLength(OUTSIDE.length);
    expect(works.getByText("Connected")).toBeInTheDocument();
    noButton("Connect GitHub");
    expect(button("Pin GitHub to sidebar")).toBeInTheDocument();
    fireEvent.click(button("Pin GitHub to sidebar"));
    expect(button("Unpin GitHub from sidebar")).toBeInTheDocument();
    fireEvent.click(button("Unpin GitHub from sidebar"));
    expect(button("Pin GitHub to sidebar")).toBeInTheDocument();
    expect(button("Connect Anthropic")).toBeInTheDocument();
    expect(button("Connect Google sign-in")).toBeInTheDocument();
    unmount();

    person([]);
    useApps.setState({ pageMode: "marketplace" });
    render(<AppsView />);
    fireEvent.click(screen.getByText("Featured"));
    noButton(/^Connect /);
    noButton(/Pin .* to sidebar/);
    expect(button("Anthropic")).toBeInTheDocument();
  });

  it("finds an app by its other name, in whatever tab", () => {
    useApps.setState({ pageMode: "marketplace" });
    render(<AppsView />);
    fireEvent.click(screen.getByText("Mods"));
    const find = (value: string) =>
      fireEvent.change(screen.getByLabelText("Search apps"), {
        target: { value },
      });
    find("gemini");
    expect(button("Google")).toBeInTheDocument();
    find("companycam");
    expect(button("Pin CompanyCam to sidebar")).toBeInTheDocument();
    act(() => person([]));
    noButton("Pin CompanyCam to sidebar");
  });
});

describe("the multifunction add app launcher", () => {
  it("pins tools from the dock, adds websites, asks HQ agents, and opens integrations", async () => {
    const user = userEvent.setup();
    useApps.setState({ pageMode: "launcher" });
    useBolsterHqStore.setState({
      agents: [
        {
          id: "ceo",
          handle: "@ceo",
          name: "Bolton",
          harness: "Bolster HQ",
          private: false,
          memberIds: [],
          status: "idle",
          unread: false,
          task: "Ready",
          x: 0,
          y: 0,
        },
      ],
    });
    render(<AppsView />);

    // Quick-pin dock checkbox pins and unpins tools straight to the sidebar.
    await user.click(button("Pin QuickBooks to sidebar"));
    expect(
      useBolsterHqStore
        .getState()
        .sidebarItems.some((i) => i.title === "QuickBooks"),
    ).toBe(true);
    await user.click(button("Unpin QuickBooks from sidebar"));
    expect(
      useBolsterHqStore
        .getState()
        .sidebarItems.some((i) => i.title === "QuickBooks"),
    ).toBe(false);

    // Entering a URL with Pin to sidebar checked pins the website.
    const bar = screen.getByLabelText(
      "Ask Bolton anything, search tools, or enter a website",
    );
    await user.type(bar, "linear.app{Enter}");
    expect(
      useBolsterHqStore
        .getState()
        .sidebarItems.some((i) => i.url === "https://linear.app/"),
    ).toBe(true);

    // Entering a natural-language question opens the HQ agent DM.
    act(() => useApps.setState({ pageMode: "launcher" }));
    await user.clear(bar);
    await user.type(bar, "Summarize open blockers{Enter}");
    expect(useBolsterHqStore.getState().activeDmId).toBe("agent:ceo");

    // Clicking Integrations opens the full Marketplace, and Back returns to the launcher.
    act(() => useApps.setState({ pageMode: "launcher" }));
    await user.click(button("Integrations"));
    expect(useApps.getState().pageMode).toBe("marketplace");
    await user.click(button("Back"));
    expect(useApps.getState().pageMode).toBe("launcher");

    // Clicking Add a Mod opens the Mod builder panel.
    await user.click(button("Add a Mod"));
    expect(useMods.getState().panelOpen).toBe(true);
    act(() => useMods.getState().closePanel());
  });
});

describe("what a page needs", () => {
  it("names only apps that HQ can be connected to", () => {
    const known = OUTSIDE.map((a) => a.id);
    const needs = Object.values(PAGES).flatMap((p) => p.needs as Need[]);
    expect(
      needs.flatMap((n) => n.apps).filter((a) => !known.includes(a)),
    ).toEqual([]);
  });

  it("is asked for until it is there, and any AI account will do", () => {
    const { container } = render(<PageNeeds page="product" />);
    expect(button("Connect GitHub")).toBeInTheDocument();
    // GitHub, and the three AI accounts. None of them as initials.
    expect(container.querySelectorAll("img")).toHaveLength(4);
    expect(button("Connect an AI account")).toBeInTheDocument();
    act(() => setConnected({ openai: [{}] }));
    noButton("Connect an AI account");
    act(() => setConnected({ openai: [{}], github: [{ status: "waiting" }] }));
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("is not asked for while nobody knows what is connected", () => {
    useApps.setState({ loaded: false, apps: [] });
    render(<PageNeeds page="product" />);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("says what is wrong with one that stopped working", async () => {
    const user = userEvent.setup();
    setConnected({
      google: [{ status: "broken", note: "It refused this key." }],
    });
    render(<PageNeeds page="agents" />);
    expect(screen.getByText("Google needs attention")).toBeInTheDocument();
    expect(screen.getByText("It refused this key.")).toBeInTheDocument();
    await user.click(button("Fix Google"));
    expect(useApps.getState().opened).toEqual(["google"]);
  });

  it("sends everyone but admins to one", () => {
    person([]);
    render(<PageNeeds page="agents" />);
    expect(screen.getByText("Ask an admin to connect it")).toBeInTheDocument();
    noButton(/Connect/);
  });

  it("is lost only with the last connection that meets it", () => {
    const both = withConnected({
      anthropic: [{ id: "a" }],
      openai: [{ id: "o" }],
      github: [{ id: "g" }],
    });
    // The others cannot look things up on the web.
    expect(pagesLost(both, "anthropic", "a")).toEqual(["Competitors"]);
    expect(pagesLost(both, "openai", "o")).toEqual([]);
    expect(pagesLost(both, "github", "g")).toEqual([
      "Products",
      "Coding on products",
      "Bug trackers",
    ]);
    const one = withConnected({ anthropic: [{ id: "a" }] });
    expect(pagesLost(one, "anthropic", "a")).toEqual([
      "Products",
      "Competitors",
      "Agents",
      "Writing in Files",
      "Routines",
      "Hooks in Marketing",
      "Customize",
    ]);
    expect(neededBy("bolster").map((n) => n.page)).toEqual(["Product health"]);
  });
});

describe("the window of an app", () => {
  const open = (...ids: string[]) => {
    render(<AppWindow />);
    act(() => openApp(...ids));
  };

  it("lets a person pick when any of several will do", async () => {
    const user = userEvent.setup();
    open("anthropic", "openai", "google");
    expect(
      screen.getByRole("dialog", { name: "Which one do you have?" }),
    ).toBeInTheDocument();
    await user.click(button(/^OpenAI/));
    expect(screen.getByRole("dialog", { name: "OpenAI" })).toBeInTheDocument();
    expect(screen.getByText("Needed for")).toBeInTheDocument();
  });

  it("connects, and says so where it stood", async () => {
    const user = userEvent.setup();
    open("github");
    await user.type(screen.getByLabelText("Access token"), "made-up-token");
    after = withConnected({ github: [{ name: "GitHub" }] });
    await user.click(button("Connect"));
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/github/connections",
        body: { name: "GitHub", config: {}, secret: "made-up-token" },
      },
    ]);
    expect(screen.queryByDisplayValue("made-up-token")).not.toBeInTheDocument();
  });

  it("keeps what was typed when the server refuses it", async () => {
    const user = userEvent.setup();
    open("github");
    await user.type(screen.getByLabelText("Access token"), "made-up-token");
    answer = () =>
      Response.json({ error: "GitHub refused it" }, { status: 400 });
    await user.click(button("Connect"));
    expect(await screen.findByText("GitHub refused it")).toBeInTheDocument();
    expect(screen.getByLabelText("Access token")).toHaveValue("made-up-token");
    expect(button("Connect")).toBeEnabled();
  });

  it("shows a key that HQ made once", async () => {
    const user = userEvent.setup();
    answer = () =>
      Response.json({ id: "c1", secret: "made-up-key", secretName: "Key" });
    open("bolster");
    after = withConnected({
      bolster: [
        {
          status: "waiting",
          note: "Nothing came yet.",
          addresses: [{ name: "Usage", url: "https://hq.test/usage" }],
        },
      ],
    });
    await user.click(button("Connect"));
    expect(await screen.findByDisplayValue("made-up-key")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("https://hq.test/usage"),
    ).toBeInTheDocument();
    await user.click(button("Done"));
    act(() => openApp("bolster"));
    expect(screen.getByText("Nothing came yet.")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("made-up-key")).not.toBeInTheDocument();
  });

  it("puts in another secret for the same connection", async () => {
    const user = userEvent.setup();
    setConnected({ github: [{}] });
    after = withConnected({ github: [{}] });
    open("github");
    await user.click(button("Replace access token"));
    await user.type(screen.getByLabelText("Access token"), "a-newer-one");
    await user.click(button("Save"));
    await waitFor(() => noButton("Save"));
    expect(sent).toEqual([
      {
        method: "PATCH",
        path: "/github/connections/c1",
        body: { secret: "a-newer-one" },
      },
    ]);
  });

  it("says which pages stop before it disconnects", async () => {
    const user = userEvent.setup();
    setConnected({ github: [{}] });
    open("github");
    await user.click(button("Disconnect"));
    expect(
      screen.getByText(
        /Products, Coding on products and Bug trackers cannot work without it/,
      ),
    ).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.click(button("Keep it"));
    await user.click(button("Disconnect"));
    await user.click(button("Disconnect"));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          method: "DELETE",
          path: "/github/connections/c1",
          body: undefined,
        },
      ]),
    );
  });

  it("changes nothing that was set where the server was started", () => {
    setConnected({ anthropic: [{ fixed: true, createdAt: null }] });
    open("anthropic");
    noButton(/Replace/);
    noButton("Disconnect");
  });

  it("only shows itself to everyone but admins", () => {
    person([]);
    setConnected({ github: [{}] });
    open("github");
    expect(screen.getByText("Connected")).toBeInTheDocument();
    noButton(/Replace/);
    noButton("Disconnect");
    noButton("Connect another");
  });

  it("goes to Settings for what takes more than a form", async () => {
    const user = userEvent.setup();
    open("google-sign-in");
    await user.click(button("Set it up"));
    expect(useBolsterHqStore.getState()).toMatchObject({
      view: "settings",
      settingsSection: "members",
    });
    expect(useApps.getState().opened).toBeNull();
  });

  it("closes alone when it was opened over another dialog", async () => {
    const user = userEvent.setup();
    const closeForm = vi.fn();
    render(
      <>
        <HqDialog title="A form" onClose={closeForm}>
          <input aria-label="Title" />
        </HqDialog>
        <AppWindow />
      </>,
    );
    act(() => openApp("github"));
    await user.keyboard("{Escape}");
    expect(useApps.getState().opened).toBeNull();
    expect(closeForm).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(closeForm).toHaveBeenCalledOnce();
  });
});
