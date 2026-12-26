import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCuratedAgentProviders } from "@/features/providers/curatedProviders";
import { callHqServer } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { HqPerson } from "../../types";
import { agentName } from "../code/agents";
import { CodeButton } from "../code/CodeButton";
import { CodeTab } from "../code/CodeTab";
import { ChangeStatusPill } from "../parts";
import { ProductsView } from "../ProductsView";
import type { Change, ProductRepo } from "../types";
import { openProduct, productApi, useProducts } from "../useProducts";
import { stepsOf } from "../health/bugs";
import { DropForm } from "../work/changeParts";
import { codedByPeople, waitsFor, whyNotCoded } from "../work/changes";
import { Patch } from "../work/Patch";
import { PlanCard } from "../work/PlanCard";
import { ReviewPage } from "../work/ReviewPage";
import { WorkTab } from "../work/WorkTab";
import { change, detail, home, NOW, product } from "./examples";

vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: vi.fn(),
  openExternalUrl: vi.fn(),
}));

// The desk itself needs the desktop app. What the tab gives it shows alone.
vi.mock("@/app/hq/CodingDesk", () => ({
  default: ({ codingId = "nothing" }: { codingId?: string }) => (
    <p>The desk, with {codingId} open</p>
  ),
}));

const server = vi.mocked(callHqServer);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

/** What was asked of the server, without looks at GitHub and without readings. */
const sent = () =>
  server.mock.calls
    .filter(([method, path]) => method !== "GET" && !path.endsWith("/look"))
    .map(([method, path, body]) => [
      method,
      path.replace("/api/v1/products", ""),
      body,
    ]);
const readings = () =>
  server.mock.calls.filter(([method]) => method === "GET").length;

const repo = (over: Partial<ProductRepo> = {}): ProductRepo => ({
  id: "r1",
  repo: "harbour/app",
  connectionId: "g1",
  access: "change",
  baseBranch: "main",
  liveBranch: "main",
  folders: [],
  note: "",
  isHq: false,
  ...over,
});
const boats = (over: Parameters<typeof product>[0] = {}) =>
  product({ repos: [repo()], ...over });
/** The product that is HQ itself, as it is before anybody set up a manager for it. */
const hq = () => boats({ stage: "off", repos: [repo({ isHq: true })] });

const coding = (over: Partial<Change> = {}) =>
  change({
    status: "coding",
    coder: { personId: "ada", harness: "claude-acp" },
    approvedBy: "ada",
    plan: null,
    seenAt: NOW,
    steps: [
      { text: "Working on it", state: "done" },
      { text: "Waiting for an answer", state: "now" },
    ],
    ...over,
  });
const PASSED = {
  id: "tests",
  text: "Tests on GitHub",
  detail: "",
  state: "ok",
} as const;
const ready = (over: Partial<Change> = {}) =>
  change({
    status: "ready",
    prNumber: 12,
    prUrl: "https://github.com/harbour/app/pull/12",
    sha: "a1b2c3",
    checks: [PASSED],
    ...over,
  });

/** On GitHub, with its tests still to come. */
const tested = (over: Partial<Change> = {}) =>
  ready({
    status: "building",
    checks: [{ ...PASSED, state: "waiting" }],
    ...over,
  });

const desktop = (on: boolean) => {
  if (on) window.__TAURI_INTERNALS__ = {};
  else delete window.__TAURI_INTERNALS__;
};

beforeEach(() => {
  desktop(false);
  server
    .mockReset()
    .mockImplementation(async (method) =>
      method === "GET" ? useProducts.getState().home : {},
    );
  useBolsterHqStore.setState({
    currentUserId: "ada",
    serverAuthenticated: true,
    people: [
      { id: "ada", name: "Ada Brook", initials: "AB", permissions: ["admin"] },
      { id: "cole", name: "Cole Reed", initials: "CR", permissions: [] },
    ] as unknown as HqPerson[],
  });
  useProducts.setState({
    home: home(),
    details: {},
    place: { page: "all" },
    error: "",
  });
});

describe("the Code tab", () => {
  it("shows in a browser who codes what, above the words that say what it needs", () => {
    render(
      <CodeTab
        detail={detail({
          product: boats(),
          changes: [
            coding(),
            // HQ's own agent is not somebody.
            change({ id: "c2", title: "Louder horn", status: "building" }),
          ],
        })}
      />,
    );
    const line = screen.getByRole("listitem", { name: "Show the tide" });
    expect(line).toHaveTextContent("Coded by Ada Brook with Claude Code");
    expect(line).toHaveTextContent("Waiting for an answer");
    expect(line).toHaveTextContent(/Last seen today at/);
    expect(line).not.toHaveTextContent("Working on it");
    expect(screen.queryByText("Louder horn")).not.toBeInTheDocument();
    expect(
      screen.getByText(/needs the Bolster HQ app on your computer/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The desk/)).not.toBeInTheDocument();
  });

  it("leads back to the change it was opened for", async () => {
    const user = userEvent.setup();
    render(
      <CodeTab
        detail={detail({ product: boats(), changes: [change()] })}
        codingId="c1"
      />,
    );
    expect(screen.getByText(/Open “Show the tide” there/)).toBeInTheDocument();
    await user.click(button("Back to the change"));
    expect(useProducts.getState().place).toMatchObject({
      tab: "work",
      changeId: "c1",
    });
  });

  it("is the desk on a desktop", async () => {
    desktop(true);
    const all = detail({ product: boats({ stage: "off", paused: true }) });
    const { rerender } = render(<CodeTab detail={all} />);
    expect(await screen.findByText(/with nothing open/)).toBeInTheDocument();
    rerender(<CodeTab detail={all} codingId="c1" />);
    expect(screen.getByText(/with c1 open/)).toBeInTheDocument();
  });

  it("has the conversation still open after a look at another page of HQ", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const user = userEvent.setup();
    const all = detail({ product: boats(), changes: [coding()] });
    useProducts.setState({ details: { boats: all } });
    server.mockResolvedValue(all);
    openProduct("boats", { tab: "code", codingId: "c1" });
    render(<ProductsView />);
    expect(await screen.findByText(/with c1 open/)).toBeInTheDocument();
    // Active coding sessions hide the tall product header to maximize vertical space;
    // switching to another product tab and back to Build keeps the open change.
    act(() => openProduct("boats", { tab: "design" }));
    expect(screen.queryByText(/The desk/)).not.toBeInTheDocument();
    await user.click(button("Build"));
    expect(await screen.findByText(/with c1 open/)).toBeInTheDocument();
    // As from the sidebar, after a channel.
    act(() => useBolsterHqStore.getState().switchView("channel"));
    act(() => openProduct("boats"));
    expect(await screen.findByText(/with c1 open/)).toBeInTheDocument();
    // Clearing codingId returns to the list of everything being coded.
    act(() => openProduct("boats", { tab: "code", codingId: undefined }));
    expect(await screen.findByText(/with nothing open/)).toBeInTheDocument();
  });

  it("says on a desktop too what is missing before somebody can code", async () => {
    desktop(true);
    const user = userEvent.setup();
    const { rerender } = render(
      <CodeTab
        detail={detail({
          product: boats({ repos: [repo({ access: "read" })] }),
        })}
      />,
    );
    expect(
      screen.getByText(/None of its repos may be changed yet/),
    ).toBeInTheDocument();
    await user.click(button("Open the settings"));
    expect(useProducts.getState().place).toMatchObject({ settings: true });

    rerender(
      <CodeTab detail={detail({ product: boats({ mayDecide: false }) })} />,
    );
    expect(
      screen.getByText("Only Ada Brook or an admin can code here."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The desk/)).not.toBeInTheDocument();
  });

  it("follows what people sent until it is with everybody", () => {
    const coder = { personId: "ada", harness: "goose" };
    const at = (status: Change["status"], over: Partial<Change> = {}) =>
      change({ id: status, status, coder, ...over });
    const release = { ...PASSED, id: "release" };
    expect(
      codedByPeople([
        at("coding", { createdAt: "2026-01-02T00:00:00.000Z" }),
        at("building", { createdAt: "2026-01-03T00:00:00.000Z" }),
        at("live", { checks: [release] }),
        at("dropped"),
        // Only HQ can see that itself is still being released.
        at("merged"),
        at("merged", { id: "hq", checks: [release], createdAt: NOW }),
      ]).map((c) => c.id),
    ).toEqual(["hq", "building", "coding"]);
  });
});

describe("the names of the agents", () => {
  it("are those of the desktop app", () => {
    for (const { id, label } of getCuratedAgentProviders())
      expect(agentName(id)).toBe(label);
    expect(agentName("newer-one")).toBe("newer-one");
  });
});

describe("a change that somebody codes", () => {
  it("says who, how far and when they were last seen, and can be stopped", async () => {
    const user = userEvent.setup();
    render(
      <ReviewPage detail={detail({ product: boats() })} change={coding()} />,
    );
    expect(screen.getByText("Being coded")).toBeInTheDocument();
    expect(screen.getByText("How far it is")).toBeInTheDocument();
    expect(
      screen.getAllByText("Coded by Ada Brook with Claude Code"),
    ).not.toHaveLength(0);
    expect(screen.getByText("Waiting for an answer")).toBeInTheDocument();
    expect(screen.getByText(/Last seen today at/)).toBeInTheDocument();
    // They code with their own plan.
    expect(screen.queryByText(/stops at/)).not.toBeInTheDocument();
    await user.click(button("Stop"));
    expect(sent()).toEqual([["POST", "/changes/c1/stop", {}]]);
    await user.click(button("Continue on my computer"));
    expect(useProducts.getState().place).toMatchObject({
      tab: "code",
      codingId: "c1",
    });
  });

  it("is taken over by name when it is somebody else's", () => {
    const theirs = coding({ coder: { personId: "cole", harness: "goose" } });
    render(<PlanCard change={theirs} detail={detail({ product: boats() })} />);
    expect(button("Take it over on my computer")).toBeInTheDocument();
    noButton("Continue on my computer");
  });

  it("stands under Coding sessions, beside what the product manager builds", () => {
    render(
      <WorkTab detail={detail({ product: boats(), changes: [coding()] })} />,
    );
    const column = screen.getByRole("region", { name: "Coding sessions" });
    const card = within(column).getByRole("article");
    expect(card).toHaveTextContent("Coded by Ada Brook with Claude Code");
    expect(card).not.toHaveTextContent("Build it pressed by");
    expect(card).not.toHaveTextContent(/stops at/);
  });

  it("shows as such in the steps of the bug it fixes", () => {
    const bug = { status: "open", sortedBy: "" } as Parameters<
      typeof stepsOf
    >[0];
    expect(stepsOf(bug, coding(), "Boats")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Fix built",
          detail: "Somebody is coding it now",
        }),
      ]),
    );
  });
});

describe("which changes a person can take to their computer", () => {
  it("is what the server says too", () => {
    for (const status of ["suggested", "plan", "stuck", "ready"] as const)
      expect(whyNotCoded(change({ status })), status).toBeNull();
    expect(whyNotCoded(coding())).toBeNull();
    // Whoever built it, a person who sees a mistake need not wait for the tests.
    expect(whyNotCoded(tested())).toBeNull();
    expect(
      whyNotCoded(tested({ coder: { personId: "cole", harness: "goose" } })),
    ).toBeNull();

    for (const status of ["planning", "queued", "building"] as const)
      expect(whyNotCoded(change({ status })), status).toMatch(
        /^The product manager /,
      );
    for (const status of ["merged", "live"] as const)
      expect(whyNotCoded(change({ status }))).toMatch(/merged already/);
    expect(whyNotCoded(change({ status: "dropped" }))).toMatch(/was dropped/);
  });

  it("decides whether there is a button for it, and what that says", () => {
    const words = (one: Change) => {
      const { unmount } = render(<CodeButton change={one} product={boats()} />);
      const found = screen.queryByRole("button")?.textContent ?? null;
      unmount();
      return found;
    };
    const coder = { personId: "cole", harness: "codex-acp" };
    expect(words(change())).toBe("Build it on my computer");
    expect(words(change({ status: "stuck" }))).toBe("Build it on my computer");
    // Somebody coded it, and it goes on from what they sent.
    expect(words(change({ status: "stuck", coder }))).toBe(
      "Continue on my computer",
    );
    expect(words(ready())).toBe("Continue on my computer");
    expect(words(coding())).toBe("Continue on my computer");
    expect(words(coding({ coder }))).toBe("Take it over on my computer");
    // It used to lead to a page that only said that it is merged.
    expect(words(ready({ status: "merged", coder }))).toBeNull();
    expect(words(change({ status: "building" }))).toBeNull();
  });
});

describe("a change that waits to be built", () => {
  const queued = change({ id: "c2", title: "Louder horn", status: "queued" });
  const waits = (first: Change) =>
    waitsFor(
      queued,
      detail({ product: boats(), changes: [first, queued] }),
      false,
    );

  it("does not wait for the tests of what a person sent", () => {
    expect(
      waits(tested({ coder: { personId: "cole", harness: "goose" } })),
    ).toBe("It starts soon");
    // One thing at a time still holds for what HQ's own agent makes.
    expect(waits(tested())).toMatch(/It waits for “Show the tide”/);
  });
});

describe("dropping a change", () => {
  it("ends what goes with it on this computer only once it worked", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    server.mockRejectedValueOnce(new Error("The HQ server is away"));
    render(
      <DropForm
        change={coding()}
        label="Drop it"
        onCancel={() => {}}
        onDone={onDone}
      />,
    );
    await user.click(button("Drop it"));
    expect(await screen.findByRole("alert")).toHaveTextContent("away");
    expect(onDone).not.toHaveBeenCalled();
    await user.click(button("Drop it"));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  });
});

describe("a status", () => {
  it("that came with a newer release does not take the page down", () => {
    render(
      <ChangeStatusPill
        change={change({ status: "sailing" as Change["status"] })}
      />,
    );
    expect(screen.getByText("In progress")).toBeInTheDocument();
  });
});

describe("building on one's own computer", () => {
  it("is offered beside Build it, also while work is paused", async () => {
    const user = userEvent.setup();
    const paused = detail({ product: boats({ paused: true }) });
    const { rerender } = render(<PlanCard change={change()} detail={paused} />);
    expect(button("Build it")).toBeDisabled();
    await user.click(button("Build it on my computer"));
    expect(useProducts.getState().place).toMatchObject({
      productId: "boats",
      tab: "code",
      codingId: "c1",
    });
    expect(sent()).toEqual([]);

    rerender(<PlanCard change={change({ status: "stuck" })} detail={paused} />);
    expect(button("Build it on my computer")).toBeEnabled();
  });

  it("is only for people who may decide, and for a repo that may be changed", () => {
    const { rerender } = render(
      <PlanCard
        change={change()}
        detail={detail({ product: boats({ mayDecide: false }) })}
      />,
    );
    noButton(/my computer/);
    rerender(
      <PlanCard
        change={change()}
        detail={detail({
          product: boats({ repos: [repo({ access: "read" })] }),
        })}
      />,
    );
    expect(button("Build it")).toBeEnabled();
    noButton(/my computer/);
  });

  it("is the only way where no product manager is on", () => {
    const { rerender } = render(
      <PlanCard
        change={change({ status: "stuck", note: "Ada Brook stopped it" })}
        detail={detail({ product: hq() })}
      />,
    );
    noButton("Go on");
    noButton("Options");
    expect(button("Build it on my computer")).toBeInTheDocument();
    expect(button("Drop it")).toBeInTheDocument();
    expect(
      screen.getByText(/no product manager yet, so a person has to build it/),
    ).toBeInTheDocument();
    rerender(
      <ReviewPage detail={detail({ product: hq() })} change={ready()} />,
    );
    noButton("Ask for a change");
    expect(button("Continue on my computer")).toBeInTheDocument();
    // Taking something back needs no agent.
    rerender(
      <PlanCard
        change={change({ status: "stuck", kind: "undo" })}
        detail={detail({ product: hq() })}
      />,
    );
    expect(button("Go on")).toBeInTheDocument();
  });
});

describe("merging", () => {
  it("takes one press when everything passed, and names the version", async () => {
    const user = userEvent.setup();
    render(
      <ReviewPage detail={detail({ product: boats() })} change={ready()} />,
    );
    const names = within(
      screen.getByText("Your call").closest("section") as HTMLElement,
    )
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names.slice(0, 2)).toEqual(["Merge", "Merge on GitHub"]);
    await user.click(button("Merge"));
    expect(sent()).toEqual([["POST", "/changes/c1/merge", { sha: "a1b2c3" }]]);
    // GitHub's answer takes a moment. Nobody should press it again meanwhile.
    expect(screen.getByText(/It is merged\. This page/)).toBeInTheDocument();
    noButton("Merge");
  });

  it("asks again and says what is open when something did not pass", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ReviewPage
        detail={detail({ product: boats() })}
        change={ready({
          checks: [
            PASSED,
            { id: "a", text: "Prints", detail: "", state: "unknown" },
            { id: "b", text: "Fits a phone", detail: "", state: "problem" },
          ],
        })}
      />,
    );
    await user.click(button("Merge"));
    expect(sent()).toEqual([]);
    const question = screen.getByRole("group", { name: "Merge it anyway?" });
    expect(question).toHaveTextContent("Not checked: Prints");
    expect(question).toHaveTextContent("Problem: Fits a phone");
    expect(question).not.toHaveTextContent("Tests on GitHub");

    await user.click(button("Cancel"));
    await user.click(button("Merge"));
    // A newer version that arrives now was not agreed to.
    rerender(
      <ReviewPage
        detail={detail({ product: boats() })}
        change={ready({ sha: "newer" })}
      />,
    );
    await user.click(button("Merge anyway"));
    expect(sent()).toEqual([
      ["POST", "/changes/c1/merge", { sha: "a1b2c3", anyway: true }],
    ]);
  });

  it("asks again too when nothing was checked", async () => {
    const user = userEvent.setup();
    render(
      <ReviewPage
        detail={detail({ product: boats() })}
        change={ready({ checks: [] })}
      />,
    );
    await user.click(button("Merge"));
    expect(
      screen.getByRole("group", { name: "Merge it anyway?" }),
    ).toHaveTextContent("Nothing was checked");
  });

  it("says why it was refused", async () => {
    const user = userEvent.setup();
    server.mockRejectedValue(new Error("Somebody sent a newer version"));
    render(
      <ReviewPage detail={detail({ product: boats() })} change={ready()} />,
    );
    await user.click(button("Merge"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Somebody sent a newer version",
    );
    expect(button("Merge")).toBeEnabled();
  });

  it("is for people who may decide, and needs a server that can", () => {
    const { rerender } = render(
      <ReviewPage
        detail={detail({ product: boats({ mayDecide: false }) })}
        change={ready()}
      />,
    );
    noButton("Merge");
    noButton(/my computer/);
    expect(button("Merge on GitHub")).toBeInTheDocument();
    expect(
      screen.getByText(/Only Ada Brook or an admin can merge it here/),
    ).toBeInTheDocument();
    rerender(
      <ReviewPage
        detail={detail({ product: boats() })}
        change={ready({ sha: null })}
      />,
    );
    noButton("Merge");
    expect(button("Merge on GitHub")).toBeInTheDocument();
  });

  it("is not offered once the repo may not be changed any more", () => {
    render(
      <ReviewPage
        detail={detail({
          product: boats({ repos: [repo({ access: "read" })] }),
        })}
        change={ready()}
      />,
    );
    noButton("Merge");
    expect(button("Merge on GitHub")).toBeInTheDocument();
  });

  it("shows afterwards who did it", () => {
    render(
      <ReviewPage
        detail={detail({ product: boats() })}
        change={ready({ status: "merged", mergedBy: "cole" })}
      />,
    );
    expect(screen.getByText(/merged by Cole Reed/)).toBeInTheDocument();
  });
});

describe("a change of HQ itself", () => {
  const show = (over: Partial<Change>) =>
    render(
      <ReviewPage detail={detail({ product: hq() })} change={ready(over)} />,
    );
  const check = (id: string, state: "ok" | "waiting" | "problem") => ({
    id,
    text: id,
    detail: "",
    state,
  });

  it("says before merging how people will get it", () => {
    show({});
    expect(
      screen.getByText(/After it is merged, the tests run once more/),
    ).toHaveTextContent("Then “Update available” shows at the top");
    expect(screen.getByText(/the next version of HQ/)).toBeInTheDocument();
  });

  it("promises no update for what only an installer brings", () => {
    show({ checks: [PASSED, check("installer", "problem")] });
    const words = screen.getByText(/After it is merged/);
    expect(words).toHaveTextContent("with a new installer");
    expect(words).not.toHaveTextContent("Update available");
  });

  it("goes on saying it until it is released", () => {
    const { unmount } = show({
      status: "merged",
      checks: [PASSED, check("release", "waiting")],
    });
    expect(screen.getByText(/It is merged\. The tests/)).toBeInTheDocument();
    unmount();
    const failed = show({
      status: "merged",
      checks: [PASSED, check("release", "problem")],
    });
    expect(
      screen.getByText(/It is merged, but HQ was not released with it/),
    ).toBeInTheDocument();
    failed.unmount();
    show({ status: "live", checks: [PASSED] });
    expect(screen.getByText(/^It is released/)).toHaveTextContent(
      "Update available",
    );
  });

  it("is not said of any other product", () => {
    render(
      <ReviewPage detail={detail({ product: boats() })} change={ready()} />,
    );
    expect(screen.queryByText(/Update available/)).not.toBeInTheDocument();
  });
});

describe("the changed lines", () => {
  it("say what the place they are shown in says when there are none", () => {
    const { rerender } = render(<Patch patch="" empty="A picture" />);
    expect(screen.getByText("A picture")).toBeInTheDocument();
    rerender(<Patch patch={undefined} />);
    expect(screen.getByText(/cannot be shown/)).toBeInTheDocument();
    rerender(<Patch patch={"@@ -1 +1 @@\n-old\n+new"} />);
    expect(screen.getByText("+new")).toBeInTheDocument();
  });
});

describe("what coding asks of the server", () => {
  it("is what the server knows it by", async () => {
    const start = { changeId: "c9", claim: "k", branch: "hq/boats/tide-1" };
    server.mockImplementation(async (method) =>
      method === "GET" ? useProducts.getState().home : start,
    );
    const one = change({ sha: "a1b2c3" });
    await expect(
      productApi.startCode("boats", {
        title: "Tide",
        harness: "codex-acp",
        attempt: "a-1",
      }),
    ).resolves.toEqual(start);
    await productApi.codeChange(one, { harness: "goose", repoId: "r1" });
    await productApi.sendCode(one, {
      claim: "k",
      sha: "a1b2c3",
      title: "Tide",
      what: "The map shows the tide",
    });
    await productApi.merge(one);
    expect(sent()).toEqual([
      [
        "POST",
        "/boats/code",
        { title: "Tide", harness: "codex-acp", attempt: "a-1" },
      ],
      ["POST", "/changes/c1/code", { harness: "goose", repoId: "r1" }],
      [
        "POST",
        "/changes/c1/send",
        {
          claim: "k",
          sha: "a1b2c3",
          title: "Tide",
          what: "The map shows the tide",
        },
      ],
      ["POST", "/changes/c1/merge", { sha: "a1b2c3" }],
    ]);
  });

  it("reads nothing again for a sign of life, which comes often", async () => {
    await productApi.codeStep("c1", { claim: "k", text: "Working on it" });
    expect(sent()).toEqual([
      ["POST", "/changes/c1/code/step", { claim: "k", text: "Working on it" }],
    ]);
    expect(readings()).toBe(0);
  });
});

describe("what the server says of a change that somebody codes", () => {
  // The way it says it is for apps from before, see `shownChange` in
  // server/products/view.mjs.
  it("is that it is being built, with a sign of life", async () => {
    const { coder } = coding();
    const changes = [
      { ...coding(), status: "building" },
      tested({ id: "c2", coder }),
    ];
    server.mockImplementation(async (_method, path) =>
      path.endsWith("/boats") ? { ...detail(), changes } : home(),
    );
    await act(() => useProducts.getState().refresh("boats"));
    expect(
      useProducts.getState().details.boats.changes.map((c) => c.status),
    ).toEqual(["coding", "building"]);
  });
});

describe("an older server", () => {
  it("says nothing of coding, and the pages work all the same", async () => {
    const {
      coder: _c,
      seenAt: _s,
      branch: _b,
      sha: _v,
      mergedBy: _m,
      ...old
    } = ready();
    const { isHq: _h, ...oldRepo } = repo();
    const { coding: _n, ...rest } = boats({ stage: "off" });
    const before = { ...rest, repos: [oldRepo] };
    server.mockImplementation(async (_method, path) =>
      path.endsWith("/boats")
        ? { ...detail(), product: before, changes: [old] }
        : { ...home(), products: [before] },
    );
    await act(async () => {
      await useProducts.getState().refreshHome();
      await useProducts.getState().refresh("boats");
    });
    const { home: read, details } = useProducts.getState();
    expect(read?.products[0]).toMatchObject({
      coding: 0,
      repos: [{ isHq: false }],
    });
    expect(details.boats.changes[0]).toMatchObject({
      coder: null,
      seenAt: null,
      branch: null,
      sha: null,
      mergedBy: null,
    });
    render(
      <ReviewPage detail={details.boats} change={details.boats.changes[0]} />,
    );
    noButton("Merge");
    await waitFor(() => expect(button("Merge on GitHub")).toBeInTheDocument());
  });
});
