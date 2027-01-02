import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { HqCanvasView } from "../components/HqCanvasView";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

const toast = vi.hoisted(() => ({ message: vi.fn() }));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    message: toast.message,
    error: vi.fn(),
    success: vi.fn(),
  }),
}));

/** jsdom has no button and no place in its pointer events. */
const pointer = (
  kind: "down" | "move" | "up",
  on: Element,
  at: MouseEventInit = {},
) =>
  fireEvent(
    on,
    new MouseEvent(`pointer${kind}`, { bubbles: true, button: 0, ...at }),
  );

/** Who has the pointer. A browser sends the click there, and jsdom does not know. */
const taken = vi.fn();
const managerOf = (id: string) =>
  useBolsterHqStore.getState().agents.find((a) => a.id === id)?.reportsTo;

beforeEach(async () => {
  vi.clearAllMocks();
  HTMLElement.prototype.setPointerCapture = taken;
  await useBolsterHqStore.getState().resetWorkspaceData();
  useBolsterHqStore.setState((s) => ({
    canvasFilter: "all",
    agents: s.agents.map((a) =>
      a.id === "ads-optimizer" ? { ...a, reportsTo: "marketing" } : a,
    ),
  }));
  render(<HqCanvasView />);
});

const cross = () =>
  screen.queryByRole("button", { name: "Unlink ads-optimizer from marketing" });

it("takes a line away with its ×, and brings it back", () => {
  const button = cross() as HTMLElement;
  pointer("down", button);
  // Or the canvas would be dragged, and no click would follow.
  expect(taken).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(managerOf("ads-optimizer")).toBeNull();
  expect(cross()).toBeNull();

  const [said, { action }] = toast.message.mock.lastCall ?? [];
  expect(said).toBe("Unlinked @ads-optimizer from @marketing");
  act(() => action.onClick());
  expect(managerOf("ads-optimizer")).toBe("marketing");
  expect(cross()).toBeInTheDocument();
});

it("still drags the canvas from an empty place", () => {
  const svg = screen.getByLabelText("Org chart reporting lines");
  pointer("down", svg);
  expect(taken).toHaveBeenCalledTimes(1);
});

it("does not select a character again after every later drag", () => {
  const character = document.querySelector(
    '[data-org-node-id="marketing"]',
  ) as HTMLElement;
  const selected = () => useBolsterHqStore.getState().selectedDollId;
  pointer("down", character);
  pointer("up", character);
  expect(selected()).toBe("agent:marketing");
  // What a click leaves behind used to answer to the end of a drag too.
  act(() => useBolsterHqStore.getState().setSelectedDollId(null));
  pointer("down", character);
  pointer("move", character, { clientX: 40 });
  pointer("up", character);
  expect(selected()).toBeNull();
});
