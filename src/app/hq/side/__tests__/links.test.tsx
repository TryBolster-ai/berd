import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { type LinkHost, LinkHostProvider } from "@/shared/ui/LinkHost";
import { changed } from "../../browser/__tests__/examples";
import { asked, tell } from "../../browser/__tests__/fakeBrowser";
import { useBrowser } from "../../browser/store";
import { FileTab } from "../FileTab";
import { InPanelProvider, type Markable } from "../inPanel";
import { useLinksToPanel } from "../linksToPanel";
import { runsAt } from "../preview/addressOfPreview";
import { closeSide, forgetSide, showTab, sideOf } from "../side";
import { openLinksHere } from "../sideChoices";

const { system, openPath } = vi.hoisted(() => ({
  system: {
    pathExists: vi.fn(),
    readTextFile: vi.fn(),
    statFile: vi.fn(),
  },
  openPath: vi.fn(),
}));
vi.mock("@/shared/api/system", async (original) => ({
  ...(await original<object>()),
  ...system,
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  convertFileSrc: (path: string) => path,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openPath, openUrl: vi.fn() }));
vi.mock(
  "@/shared/api/browser",
  () => import("../../browser/__tests__/fakeBrowser"),
);
vi.mock("@/features/bolster-hq/platform/bridge", async (original) => ({
  ...(await original<object>()),
  openExternalUrl: vi.fn(),
}));

/** What is on the disk, by its path. */
let disk: Record<string, { text: string; version: number }>;
let host: LinkHost | null;

function Conversation() {
  host = useLinksToPanel("c1");
  return null;
}
const tabs = () => useBrowser.getState().pages.map(({ target }) => target);

beforeEach(async () => {
  disk = {};
  forgetSide("c1");
  // The pages of the test before close in the app.
  await new Promise((done) => setTimeout(done));
  openLinksHere(true);
  useBrowser.setState({ has: true, pages: [] });
  asked.length = 0;
  document.elementFromPoint = () => null;
  system.pathExists
    .mockReset()
    .mockImplementation(async (p: string) => p in disk);
  system.readTextFile.mockReset().mockImplementation(async (p: string) => ({
    contents: disk[p].text,
    truncated: false,
  }));
  system.statFile.mockReset().mockImplementation(async (p: string) => {
    if (!disk[p]) throw { kind: "missing" };
    return {
      byteSize: String(disk[p].text.length),
      modifiedAtNs: String(disk[p].version),
      changedAtNs: "0",
    };
  });
  openPath.mockReset().mockResolvedValue(undefined);
  vi.mocked(openExternalUrl).mockReset();
});

describe("a link in the conversation", () => {
  beforeEach(() => void render(<Conversation />));
  const press = (address: string) =>
    act(async () => void host?.openPage(address));

  it("opens a page in the panel, and an address that agents write without http", async () => {
    await press("https://example.com/a");
    await press("localhost:5173");
    expect(tabs()).toEqual([
      { url: "https://example.com/a" },
      { url: "http://localhost:5173/" },
    ]);
    expect(sideOf("c1")).toMatchObject({ isOpen: true, isChosen: true });
  });

  it("comes back to the page that is open there, wherever it was opened from", async () => {
    await press("https://example.com/");
    const { front } = sideOf("c1");
    const [{ id }] = useBrowser.getState().pages;
    await act(async () => tell(changed(id, "https://example.com/settings")));
    await press("https://example.org/");
    await press("https://example.com/settings/");
    expect(sideOf("c1").front).toBe(front);
    expect(tabs()).toHaveLength(2);
    // It has gone on from there.
    await press("https://example.com/");
    expect(tabs()).toHaveLength(3);
  });

  it("goes to Preview for the address of what runs, and only for that one", async () => {
    const forget = runsAt("c1", "http://127.0.0.1:1540/");
    await press("http://localhost:1540");
    expect(sideOf("c1").front).toBe("preview");
    expect(tabs()).toEqual([]);
    await press("http://localhost:1540/settings");
    expect(sideOf("c1").front).toMatch(/^page:/);
    forget();
    await press("http://localhost:1540");
    expect(sideOf("c1").front).toMatch(/^page:/);
  });

  it("opens the panel also after the person closed it, because they press it", async () => {
    showTab("c1", "changes");
    closeSide("c1", "person");
    await press("https://example.com/");
    expect(sideOf("c1").isOpen).toBe(true);
  });

  it("stays with whoever asked when it is no address", () => {
    expect(host?.openPage("https://")).toBe(false);
    expect(sideOf("c1").isOpen).toBe(false);
  });

  it("is as it was without a panel when the switch is off, or without a browser", async () => {
    const before = host;
    expect(before).not.toBeNull();
    act(() => openLinksHere(false));
    expect(host).toBeNull();
    act(() => openLinksHere(true));
    act(() => useBrowser.setState({ has: false }));
    expect(host).toBeNull();
  });
});

describe("a file in the conversation", () => {
  beforeEach(() => void render(<Conversation />));

  it("opens in the panel when that can show it, and otherwise in its own program", () => {
    expect(host?.openFile("/w/Plan.md", true)).toBe(true);
    expect(host?.openFile("/w/app.ts", true)).toBe(false);
    expect(sideOf("c1")).toMatchObject({
      front: "file:/w/Plan.md",
      opened: ["file:/w/Plan.md"],
      isChosen: true,
    });
  });

  it("does not take the place of what the person looks at when the agent wrote it", () => {
    showTab("c1", "design");
    expect(host?.openFile("/w/Plan.md", false)).toBe(true);
    expect(sideOf("c1")).toMatchObject({
      front: "design",
      opened: ["file:/w/Plan.md"],
    });
  });
});

describe("a file in the panel", () => {
  const named = vi.fn<(it: Markable) => void>();
  function Shown({ path }: { path: string }) {
    return (
      <LinkHostProvider host={useLinksToPanel("c1")}>
        <InPanelProvider
          value={{
            changeId: "c1",
            tab: `file:${path}`,
            agent: "claude-acp",
            takesWords: true,
            onMarkable: (it) => it && named(it),
          }}
        >
          <FileTab path={path} folder="/w" />
        </InPanelProvider>
      </LinkHostProvider>
    );
  }
  const show = (path: string, text: string) => {
    disk[path] = { text, version: 1 };
    return render(<Shown path={path} />);
  };

  it("has links that lead to a page or a file beside it, counted from where it lies", async () => {
    disk["/w/docs/Next.md"] = { text: "Later", version: 1 };
    show(
      "/w/docs/Plan.md",
      "[The site](https://example.com/) and [Next](Next.md)",
    );
    await userEvent.click(await screen.findByText("The site"));
    expect(tabs()).toEqual([{ url: "https://example.com/" }]);
    await userEvent.click(screen.getByText("Next"));
    await waitFor(() =>
      expect(sideOf("c1").front).toBe("file:/w/docs/Next.md"),
    );
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("shows HTML as a page and follows it while the agent writes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show("/w/out/page.html", "<p>One</p>");
    expect(await screen.findByText("out/page.html")).toBeInTheDocument();
    const id = "file:c1:/w/out/page.html";
    await waitFor(() =>
      expect(asked[0]?.slice(0, 3)).toEqual([
        "open",
        id,
        { html: "<p>One</p>" },
      ]),
    );
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    const moves = () => asked.filter(([what]) => what === "move");
    expect(moves()).toEqual([]);
    disk["/w/out/page.html"] = { text: "<p>Two</p>", version: 2 };
    await act(() => vi.advanceTimersByTimeAsync(2_100));
    expect(moves()).toEqual([["move", id, { to: { html: "<p>Two</p>" } }]]);
    // What was shown last stays, with a word about it.
    delete disk["/w/out/page.html"];
    await act(() => vi.advanceTimersByTimeAsync(2_100));
    expect(screen.getByRole("status")).toHaveTextContent(
      "It is not there any more",
    );
    vi.useRealTimers();
  });

  it("is named by the website once a link in it led there", async () => {
    named.mockClear();
    show("/w/page.html", "<a href='https://example.com/a'>There</a>");
    await screen.findByText("page.html");
    const name = () => named.mock.lastCall?.[0]?.of;
    await waitFor(() => expect(name()).toBe("page.html"));
    await act(async () =>
      tell(changed("file:c1:/w/page.html", "https://example.com/a")),
    );
    expect(screen.getByText("This is not the file any more")).toBeVisible();
    expect(name()).toBe("example.com");
  });

  it("does not load it again when the person comes back to it", async () => {
    const { unmount } = show("/w/clip.mov", "");
    await screen.findByText("clip.mov");
    await waitFor(() =>
      expect(asked.find(([what]) => what === "open")?.[2]).toEqual({
        file: "/w/clip.mov",
      }),
    );
    unmount();
    asked.length = 0;
    render(<Shown path="/w/clip.mov" />);
    await waitFor(() => expect(system.statFile).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(
      asked.filter(([what]) => what === "open" || what === "move"),
    ).toEqual([]);
  });

  it("says when parts of an HTML file are missing here, with the way to see all of it", async () => {
    show("/w/page.html", '<link rel="stylesheet" href="look.css">');
    expect(
      await screen.findByText("Parts of it are missing here"),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Open in my browser" }),
    );
    expect(openPath).toHaveBeenCalledWith("/w/page.html");
  });

  it("leads back when a link in it left for a website", async () => {
    show("/w/page.html", "<a href='https://example.com/'>Out</a>");
    await screen.findByText("page.html");
    const id = "file:c1:/w/page.html";
    await act(async () => tell(changed(id, "https://example.com/")));
    asked.length = 0;
    await userEvent.click(
      screen.getByRole("button", { name: "Back to the file" }),
    );
    expect(asked[0]).toEqual([
      "move",
      id,
      { to: { html: "<a href='https://example.com/'>Out</a>" } },
    ]);
  });

  it.each([
    [
      "does not open",
      {
        type: "failed",
        address: "http://localhost:3000/",
        words: "Nothing answers there",
      },
    ],
    [
      "is only a download",
      { type: "cannotShow", address: "https://example.com/all.zip" },
    ],
  ] as const)("leads back from a link that %s, also after it was tried again", async (_what, news) => {
    const file = { html: "<a href='http://localhost:3000/'>Out</a>" };
    show("/w/page.html", file.html);
    await screen.findByText("page.html");
    const id = "file:c1:/w/page.html";
    // The text of the file has no address, so nothing of it is left to show.
    await act(async () => tell({ ...news, page: id }));
    expect(screen.getByText("This is not the file any more")).toBeVisible();
    const again = screen.queryByRole("button", { name: "Try again" });
    if (again) await userEvent.click(again);
    await act(async () => tell({ ...news, page: id }));
    asked.length = 0;
    await userEvent.click(
      screen.getByRole("button", { name: "Back to the file" }),
    );
    await waitFor(() => expect(asked[0]).toEqual(["move", id, { to: file }]));
    expect(screen.queryByText("This is not the file any more")).toBeNull();
  });

  it("says why one that is not there does not open", async () => {
    render(<Shown path="/w/gone.pdf" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This file did not openIt is not there any more",
    );
    // No other program finds it either.
    expect(screen.queryByRole("button")).toBeNull();
  });
});
