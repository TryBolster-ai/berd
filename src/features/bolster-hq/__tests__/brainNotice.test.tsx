import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { SlackChatView } from "../components/SlackChatView";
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

  it("opens the page that was saved from it", () => {
    hq().openDm("agent:coder");
    const key = dmThreadKey("agent:coder", hq().currentUserId);
    useBolsterHqStore.setState({
      messages: {
        [key]: [
          {
            id: "saved",
            author: "@coder",
            badge: "Agent",
            isAgent: true,
            time: "9:00 AM",
            text: "I saved this to the company brain",
            card: { title: "Shipping", sub: "", fileId: "file-1" },
            reactions: [],
            replies: [],
          },
        ],
      },
    });
    show("dm");
    fireEvent.click(screen.getByRole("button", { name: "Open page" }));
    expect(hq()).toMatchObject({ view: "file", activeFileId: "file-1" });
  });
});
