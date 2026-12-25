import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { openPath } from "@tauri-apps/plugin-opener";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@/shared/types/messages";
import { type LinkHost, LinkHostProvider } from "@/shared/ui/LinkHost";
import { MessageResponse } from "@/shared/ui/ai-elements/message";
import { useArtifactViewerStore } from "../../stores/artifactViewerStore";
import {
  ArtifactPolicyProvider,
  useArtifactActionsContext,
} from "../ArtifactPolicyContext";
import { useArtifactAutoOpen } from "../useArtifactAutoOpen";
import { useArtifactLinkHandler } from "../useArtifactLinkHandler";

const mockPathExists = vi.hoisted(() =>
  vi.fn<(path: string) => Promise<boolean>>(),
);

vi.mock("@/shared/api/system", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api/system")>()),
  pathExists: mockPathExists,
}));

function hostThatSays(isShown: boolean) {
  return {
    openPage: vi.fn(() => isShown),
    openFile: vi.fn(() => isShown),
  } satisfies LinkHost;
}

/** The three ways a file is opened in the chat: a link, "see it", and "in my own program". */
function Conversation() {
  const { openInApp, openResolvedPath } = useArtifactActionsContext();
  const { handleContentClick, pathNotice } = useArtifactLinkHandler();
  useArtifactAutoOpen("s1", false, { sessionCwd: "/work" });
  return (
    <>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: as in the chat */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: as in the chat */}
      <div onClick={handleContentClick}>
        <MessageResponse mode="static">{"[the plan](plan.md)"}</MessageResponse>
      </div>
      <p>{pathNotice}</p>
      <button type="button" onClick={() => void openInApp("plan.md")}>
        See it
      </button>
      <button type="button" onClick={() => void openResolvedPath("plan.md")}>
        Open in editor
      </button>
    </>
  );
}

const written = (path: string): Message => ({
  id: "m1",
  role: "assistant",
  created: 1,
  content: [
    {
      type: "toolRequest",
      id: "t1",
      name: "write",
      toolKind: "edit",
      arguments: {},
      status: "completed",
      locations: [{ path }],
    },
  ],
});

const NOTHING: Message[] = [];

const conversation = (host: LinkHost | null, messages = NOTHING) => (
  <LinkHostProvider host={host}>
    <ArtifactPolicyProvider
      messages={messages}
      sessionCwd="/work"
      sessionId="s1"
    >
      <Conversation />
    </ArtifactPolicyProvider>
  </LinkHostProvider>
);

const inViewer = () =>
  useArtifactViewerStore.getState().openBySession.s1?.resolvedPath;

beforeEach(() => {
  mockPathExists.mockReset().mockResolvedValue(true);
  vi.mocked(openPath).mockReset().mockResolvedValue(undefined);
  useArtifactViewerStore.setState({
    openBySession: {},
    lastClosedPathBySession: {},
  });
});

describe("a link to a file", () => {
  const press = () =>
    fireEvent.click(screen.getByRole("link", { name: "the plan" }));

  it("is shown by the host", async () => {
    const host = hostThatSays(true);
    render(conversation(host));
    press();

    await waitFor(() =>
      expect(host.openFile).toHaveBeenCalledExactlyOnceWith(
        "/work/plan.md",
        true,
      ),
    );
    expect(openPath).not.toHaveBeenCalled();
  });

  it("is shown by the host after a middle click, too", async () => {
    const host = hostThatSays(true);
    render(conversation(host));
    fireEvent(
      screen.getByRole("link", { name: "the plan" }),
      new MouseEvent("auxclick", { button: 1, bubbles: true }),
    );
    await waitFor(() => expect(host.openFile).toHaveBeenCalledOnce());
  });

  it.each([
    ["the host does not show it", () => hostThatSays(false)],
    ["there is no host", () => null],
  ])("opens in its own program when %s", async (_, host) => {
    render(conversation(host()));
    press();
    await waitFor(() =>
      expect(openPath).toHaveBeenCalledExactlyOnceWith("/work/plan.md"),
    );
  });

  it("says so when the file is gone, and offers nothing to the host", async () => {
    mockPathExists.mockResolvedValue(false);
    const host = hostThatSays(true);
    render(conversation(host));
    press();

    expect(await screen.findByText(/File not found/)).toBeInTheDocument();
    expect(host.openFile).not.toHaveBeenCalled();
  });
});

describe("seeing a file", () => {
  const press = () => fireEvent.click(screen.getByText("See it"));

  it("is the host's", async () => {
    const host = hostThatSays(true);
    render(conversation(host));
    press();

    await waitFor(() =>
      expect(host.openFile).toHaveBeenCalledExactlyOnceWith(
        "/work/plan.md",
        true,
      ),
    );
    expect(inViewer()).toBeUndefined();
  });

  it.each([
    ["the host does not show it", () => hostThatSays(false)],
    ["there is no host", () => null],
  ])("is the chat's viewer when %s", async (_, host) => {
    render(conversation(host()));
    press();
    await waitFor(() => expect(inViewer()).toBe("/work/plan.md"));
  });
});

it("opens in the person's own program when that is asked for, also with a host", async () => {
  const host = hostThatSays(true);
  render(conversation(host));
  fireEvent.click(screen.getByText("Open in editor"));

  await waitFor(() =>
    expect(openPath).toHaveBeenCalledExactlyOnceWith("/work/plan.md"),
  );
  expect(host.openFile).not.toHaveBeenCalled();
});

describe("a document the agent just wrote", () => {
  function write(host: LinkHost | null) {
    const { rerender } = render(conversation(host));
    act(() => rerender(conversation(host, [written("/work/plan.md")])));
  }

  it("is offered to the host as something nobody asked for", () => {
    const host = hostThatSays(true);
    write(host);

    expect(host.openFile).toHaveBeenCalledExactlyOnceWith(
      "/work/plan.md",
      false,
    );
    expect(inViewer()).toBeUndefined();
  });

  it.each([
    ["the host does not show it", () => hostThatSays(false)],
    ["there is no host", () => null],
  ])("opens in the chat's viewer when %s", (_, host) => {
    write(host());
    expect(inViewer()).toBe("/work/plan.md");
  });

  it("is not offered when it was there before", () => {
    const host = hostThatSays(true);
    render(conversation(host, [written("/work/plan.md")]));
    expect(host.openFile).not.toHaveBeenCalled();
  });
});
