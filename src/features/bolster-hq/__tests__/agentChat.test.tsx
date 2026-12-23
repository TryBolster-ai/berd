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

describe("a chat with an agent", () => {
  beforeEach(() => hq().resetWorkspaceData());

  it("says what happens with what they write, and other chats do not", () => {
    hq().openDm("agent:coder");
    const { unmount } = show("dm");
    expect(screen.getByText(NOTICE)).toBeTruthy();
    unmount();

    hq().openDm("person:marcus");
    show("dm");
    expect(screen.queryByText(NOTICE)).toBeNull();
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
