import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SlackChatView } from "../components/SlackChatView";
import { useFileDialog } from "../files/drive/dialogs";
import { dmThreadKey } from "../lib/directMessages";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

const hq = () => useBolsterHqStore.getState();
const NOTICE = /HQ saves what helps others to the company brain/;
const show = (mode: "channel" | "dm") =>
  render(
    <SlackChatView
      mode={mode}
      activeVoiceTarget={null}
      onToggleVoice={() => {}}
    />,
  );

describe("a private conversation", () => {
  beforeEach(() => hq().resetWorkspaceData());
  afterEach(() => vi.unstubAllGlobals());

  it("says who reads it and what happens with it, as all private ones do", () => {
    const notice = (mode: "channel" | "dm") => {
      const { unmount } = show(mode);
      const text = screen.queryByText(NOTICE)?.textContent ?? null;
      unmount();
      return text;
    };
    hq().openDm("agent:coder");
    expect(notice("dm")).toMatch(/^Only you can read this chat\./);
    hq().openDm("person:marcus");
    expect(notice("dm")).toMatch(/^Only the two of you can read/);
    hq().openDm(`person:${hq().currentUserId}`);
    expect(notice("dm")).toMatch(/^Only you can read this chat\./);

    const channel = (isPrivate: boolean) =>
      hq().channels.find(
        (c) =>
          c.private === isPrivate &&
          (!isPrivate || c.memberIds.includes(hq().currentUserId)),
      )?.id ?? "";
    hq().openChannel(channel(true));
    expect(notice("channel")).toMatch(/^Only its members can read/);
    hq().openChannel(channel(false));
    expect(notice("channel")).toBeNull();
  });

  /** Shows a chat in which HQ told about a page that it saved. */
  const showSaved = (canTakeBack: boolean) => {
    hq().openDm("agent:coder");
    const key = dmThreadKey("agent:coder", hq().currentUserId);
    useBolsterHqStore.setState({
      messages: {
        [key]: [
          {
            id: "saved",
            author: "Bolster HQ",
            badge: "Agent",
            isAgent: true,
            time: "9:00 AM",
            text: "Saved to the company brain",
            card: { title: "Shipping", sub: "", fileId: "file-1", canTakeBack },
            reactions: [],
            replies: [],
          },
        ],
      },
    });
    show("dm");
    return () => hq().messages[key].map((m) => m.id);
  };
  const press = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const answer = (id: string | null) =>
    act(async () => {
      const { dialog } = useFileDialog.getState();
      if (dialog?.kind !== "ask") throw new Error("It did not ask");
      dialog.answer(id);
      await new Promise((done) => setTimeout(done, 0));
    });

  it("opens the page that was saved from it", () => {
    showSaved(false);
    expect(screen.queryByRole("button", { name: "Delete page" })).toBeNull();
    press("Open page");
    expect(hq()).toMatchObject({ view: "file", activeFileId: "file-1" });
  });

  it("deletes that page for everyone, but not without asking", async () => {
    const server = vi.fn(async (..._: Parameters<typeof fetch>) =>
      Response.json({ error: "It is in use" }, { status: 409 }),
    );
    vi.stubGlobal("fetch", server);
    const left = showSaved(true);
    useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" });
    const calls = () =>
      server.mock.calls
        .filter(([, init]) => init?.method === "DELETE")
        .map(([url]) => url);

    press("Delete page");
    await answer(null);
    expect(calls()).toEqual([]);

    // It says so when it did not work, and can be tried again.
    press("Delete page");
    await answer("yes");
    expect(calls()).toEqual(["http://hq.test/api/v1/messages/saved/page"]);
    expect(left()).toEqual(["saved"]);

    server.mockImplementation(async () => Response.json({ ok: true }));
    press("Delete page");
    await answer("yes");
    expect(calls()).toHaveLength(2);
  });
});
