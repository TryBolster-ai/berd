import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkLayer } from "@/features/bolster-hq/markup/MarkLayer";
import type { Mark } from "@/features/bolster-hq/markup/marks";
import { drawMarkUp } from "../drawMarkUp";
import { MarkUp } from "../MarkUp";
import { beginMarkUp, dropMarkUp } from "../markUps";

// The test page has no canvas to draw on. See drawMarkUp.test.ts.
vi.mock("../drawMarkUp", () => ({ drawMarkUp: vi.fn() }));

const picture = () => new Blob(["x"], { type: "image/png" });
const file = new File(["x"], "mark-up.png", { type: "image/png" });

beforeEach(() => {
  vi.mocked(drawMarkUp).mockReset().mockResolvedValue(file);
  Element.prototype.setPointerCapture = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:picture");
  URL.revokeObjectURL = vi.fn();
  // The test page loads no pictures. One screen pixel is one of the picture here.
  for (const [name, value] of [
    ["naturalWidth", 900],
    ["naturalHeight", 600],
  ] as const)
    Object.defineProperty(HTMLImageElement.prototype, name, {
      configurable: true,
      get: () => value,
    });
});
afterEach(() => act(() => dropMarkUp("c1")));

function open(props: Partial<Parameters<typeof MarkUp>[0]> = {}) {
  act(() => beginMarkUp("c1", picture()));
  const onPut = vi.fn();
  const onClose = vi.fn();
  const page = render(
    <MarkUp
      changeId="c1"
      of="localhost:5173/settings"
      onPut={onPut}
      onClose={onClose}
      {...props}
    />,
  );
  fireEvent.load(screen.getByRole("img", { name: /^Picture of/ }));
  return { onPut, onClose, ...page };
}

/** The test page has no pointer events, and a mouse event by that name carries all that is
    read here. */
const drag = (...path: [number, number][]) =>
  path.forEach(([clientX, clientY], i) => {
    const type =
      i === 0
        ? "pointerdown"
        : i === path.length - 1
          ? "pointerup"
          : "pointermove";
    fireEvent(
      screen.getByTestId("drawing"),
      new MouseEvent(type, { bubbles: true, clientX, clientY }),
    );
  });
const drawBox = (x: number, y: number) =>
  drag([x, y], [x + 20, y + 10], [x + 40, y + 20]);
const field = () => screen.queryByLabelText("What should change here?");
const put = () =>
  userEvent.click(
    screen.getByRole("button", { name: "Put it in the message" }),
  );

describe("marking up a picture", () => {
  it("has the box in hand and asks at each mark what should change", async () => {
    const { onPut } = open();
    expect(screen.getByRole("button", { name: "Box" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    drawBox(30, 30);
    expect(field()).toHaveFocus();
    await userEvent.keyboard("Make it green{Enter}");
    expect(field()).toBeNull();
    // Not nowhere: the next key would go to the page.
    expect(screen.getByRole("region", { name: "Mark up" })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Point" }));
    fireEvent.click(screen.getByTestId("drawing"), {
      clientX: 450,
      clientY: 300,
    });
    await userEvent.keyboard("Too much room{Enter}");
    await put();
    expect(onPut).toHaveBeenCalledWith(
      expect.stringContaining("1. Box near the top left: Make it green"),
      file,
    );
    expect(onPut).toHaveBeenCalledWith(
      expect.stringContaining("2. Point in the middle: Too much room"),
      file,
    );
  });

  it("keeps what was typed when somebody goes on without Return", async () => {
    const { onPut } = open();
    drawBox(30, 30);
    await userEvent.keyboard("Half a sent");
    await userEvent.click(screen.getByRole("button", { name: "Line" }));
    expect(field()).toBeNull();
    await put();
    expect(onPut).toHaveBeenCalledWith(
      expect.stringContaining("1. Box near the top left: Half a sent"),
      file,
    );
  });

  it("takes a slip back: Escape, a press that is no box, and undo", async () => {
    const { onPut } = open();
    drawBox(30, 30);
    await userEvent.keyboard("Oh no{Escape}");
    drag([50, 50], [51, 50]);
    expect(
      screen.getByRole("button", { name: "Undo the last mark" }),
    ).toBeDisabled();
    drawBox(30, 30);
    drawBox(300, 30);
    await userEvent.click(
      screen.getByRole("button", { name: "Undo the last mark" }),
    );
    await put();
    expect(vi.mocked(drawMarkUp).mock.calls[0][1]).toHaveLength(1);
    expect(onPut).toHaveBeenCalledOnce();
  });

  it("never draws outside the picture", async () => {
    const { onPut } = open();
    await userEvent.click(screen.getByRole("button", { name: "Line" }));
    drag([-400, -400], [2000, 100], [2000, 2000]);
    await put();
    const [, [line]] = vi.mocked(drawMarkUp).mock.calls[0];
    if (line.kind !== "pen") throw new Error("Not a line");
    for (const { x, y } of line.points) {
      expect(x > 0 && x < 900).toBe(true);
      expect(y > 0 && y < 600).toBe(true);
    }
    expect(onPut).toHaveBeenCalledOnce();
  });

  it("puts one file and the words in the message, and is gone", async () => {
    const { onPut, onClose, container } = open();
    drawBox(30, 30);
    await userEvent.keyboard("Make it green{Enter}");
    await put();
    expect(onPut.mock.calls).toEqual([
      [
        "On the picture of localhost:5173/settings:\n1. Box near the top left: Make it green",
        file,
      ],
    ]);
    expect(onClose).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it("works without a mark", async () => {
    const { onPut } = open();
    await put();
    expect(onPut).toHaveBeenCalledWith(
      "On the picture of localhost:5173/settings:",
      file,
    );
  });

  it("keeps everything when no picture can be made of it", async () => {
    vi.mocked(drawMarkUp).mockRejectedValue(new Error("out of memory"));
    const { onPut } = open();
    drawBox(30, 30);
    await put();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Try again/);
    expect(onPut).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Undo the last mark" }),
    ).toBeEnabled();
  });

  it("is still there after a look at something else, until it is cancelled", async () => {
    const first = open();
    drawBox(30, 30);
    await userEvent.keyboard("Make it green");
    first.unmount();
    const onClose = vi.fn();
    const props = { of: "x", onPut: vi.fn(), onClose };
    const { rerender, container } = render(<MarkUp changeId="c2" {...props} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<MarkUp changeId="c1" {...props} />);
    expect(
      screen.getByRole("button", { name: "Undo the last mark" }),
    ).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(container).toBeEmptyDOMElement();
  });

  it("says when the agent only gets the words", () => {
    open({ onlyWords: "Cursor only gets the words" });
    expect(screen.getByText("Cursor only gets the words")).toBeInTheDocument();
  });
});

describe("marks on what they are about", () => {
  const marks: Mark[] = [
    {
      kind: "box",
      box: { x: 0, y: 0, width: 50, height: 50 },
      scale: 1,
      says: "Not shown here",
    },
    { kind: "note", at: { x: 9, y: 9 }, text: "A note", scale: 1 },
  ];

  it("have numbers on a picture, and their words on the canvas", () => {
    const { container, rerender } = render(<MarkLayer marks={marks} />);
    expect(within(container).getByText("A note")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/1|2|Not shown/);
    rerender(<MarkLayer marks={marks} isNumbered />);
    expect(container).toHaveTextContent(/^Your marks12$/);
  });
});
