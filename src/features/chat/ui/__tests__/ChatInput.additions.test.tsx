import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToComposer,
  takeComposerAdditions,
} from "../../stores/composerAdditions";
import { ChatInput } from "./chatInputTestUtils";

vi.mock("@/features/chat/lib/resizeImage", () => ({
  resizeImage: async () => ({ base64: "abc", mimeType: "image/png" }),
}));

const onSend = vi.fn(() => true);

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const add = (addition: Parameters<typeof addToComposer>[1], to = "s1") =>
  act(() => addToComposer(to, addition));
const picture = (name: string) =>
  new File(["png"], name, { type: "image/png" });

/** A picture that goes along with the message. */
const SHOWN = { name: /view attachment/i };

beforeEach(() => {
  onSend.mockClear();
  takeComposerAdditions("s1");
  takeComposerAdditions("s2");
  URL.createObjectURL = vi.fn(() => "blob:picture");
  URL.revokeObjectURL = vi.fn();
});

describe("what other parts of the app add to the message box", () => {
  it("stands in an empty box, with the cursor behind it", () => {
    render(<ChatInput sessionId="s1" onSend={onSend} />);
    box().blur();
    add({ text: "1. Box: this should be green\n" });

    expect(box()).toHaveValue("1. Box: this should be green");
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe(box().value.length);
  });

  it("stands below what the person wrote, twice in a row, and is kept as a draft", () => {
    const onDraftChange = vi.fn();
    render(
      <ChatInput
        sessionId="s1"
        onSend={onSend}
        initialValue="Look at this: "
        onDraftChange={onDraftChange}
      />,
    );
    act(() => {
      addToComposer("s1", { text: "First" });
      addToComposer("s1", { text: "Second" });
    });
    expect(box()).toHaveValue("Look at this:\n\nFirst\n\nSecond");

    add({ text: "Third" });
    expect(box()).toHaveValue("Look at this:\n\nFirst\n\nSecond\n\nThird");
    expect(onDraftChange).toHaveBeenLastCalledWith(box().value);
  });

  it("brings pictures as if they were pasted, also without words", async () => {
    render(
      <ChatInput sessionId="s1" onSend={onSend} initialValue="As it is" />,
    );
    add({ files: [picture("one.png"), picture("two.png")] });

    expect(await screen.findAllByRole("button", SHOWN)).toHaveLength(2);
    expect(box()).toHaveValue("As it is");
    expect(box()).toHaveFocus();
  });

  it("leaves pictures out where the box takes none, and keeps the words", () => {
    render(
      <ChatInput sessionId="s1" onSend={onSend} attachmentsEnabled={false} />,
    );
    add({ text: "Words", files: [picture("one.png")] });
    expect(box()).toHaveValue("Words");
    expect(screen.queryByRole("button", SHOWN)).toBeNull();
  });

  it("waits for the box to be there, and for its own conversation", () => {
    add({ text: "Early" });
    add({ text: "For another" }, "s2");
    const { rerender } = render(<ChatInput onSend={onSend} />);
    expect(box()).toHaveValue("");

    rerender(<ChatInput sessionId="s1" onSend={onSend} />);
    expect(box()).toHaveValue("Early");
    expect(takeComposerAdditions("s2")).toEqual([{ text: "For another" }]);
  });

  it("is added once, also when the box comes a second time", () => {
    const { unmount } = render(<ChatInput sessionId="s1" onSend={onSend} />);
    add({ text: "Once" });
    unmount();
    render(<ChatInput sessionId="s1" onSend={onSend} />);
    expect(box()).toHaveValue("");
  });

  it("does not notice an addition of nothing", () => {
    render(
      <ChatInput sessionId="s1" onSend={onSend} initialValue="As it is" />,
    );
    box().blur();
    add({ text: "  ", files: [] });
    expect(box()).toHaveValue("As it is");
    expect(box()).not.toHaveFocus();
  });

  it("waits while a waiting message is edited, and comes after it", async () => {
    const user = userEvent.setup();
    const onUpdateQueue = vi.fn(() => true);
    render(
      <ChatInput
        sessionId="s1"
        onSend={onSend}
        queuedMessages={[
          {
            recordId: "q1",
            payload: { persona: { kind: "none" }, text: "Waiting" },
          },
        ]}
        onEditQueue={() => true}
        onCancelQueueEdit={vi.fn(() => true)}
        onDismissQueue={vi.fn()}
        onUpdateQueue={onUpdateQueue}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Edit queued message" }),
    );
    add({ text: "Added" });
    expect(box()).toHaveValue("Waiting");

    await user.keyboard("{Enter}");
    expect(onUpdateQueue).toHaveBeenCalledExactlyOnceWith(
      "q1",
      expect.objectContaining({ text: "Waiting" }),
    );
    await waitFor(() => expect(box()).toHaveValue("Added"));
  });

  it("is never sent by itself, only by the person", async () => {
    const user = userEvent.setup();
    render(<ChatInput sessionId="s1" onSend={onSend} />);
    add({ text: "On the picture", files: [picture("one.png")] });
    await screen.findByRole("button", SHOWN);
    expect(onSend).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledExactlyOnceWith("On the picture", null, [
      expect.objectContaining({ kind: "image", name: "one.png" }),
    ]);
  });
});
