import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import { ListPicker } from "../database/ui/ListPicker";
import { Popup } from "../ui/Menu";

/* Who has the keyboard after something closes or changes. Nobody having it looks like
   nothing at all until the next key does nothing. */

const ITEMS = [
  { id: "todo", text: "To do" },
  { id: "doing", text: "In progress" },
];

/** A cell with a list of options, which closes with the first choice. */
function Cell({
  onPick,
  onTab,
}: {
  onPick: (id: string) => void;
  onTab?: () => void;
}) {
  const table = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  return (
    // biome-ignore lint/a11y/useSemanticElements: the table of a database is a grid too
    <div ref={table} role="grid" aria-label="Table" tabIndex={0}>
      {open && (
        <ListPicker
          label="Status"
          items={ITEMS}
          onPick={(id) => {
            onPick(id);
            setOpen(false);
            table.current?.focus();
          }}
          onTab={onTab}
        />
      )}
    </div>
  );
}

it("choosing an option gives the keys back to the table", () => {
  const onPick = vi.fn();
  render(<Cell onPick={onPick} />);
  const field = screen.getByLabelText("Status", { selector: "input" });
  fireEvent.change(field, { target: { value: "prog" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(onPick).toHaveBeenCalledWith("doing");
  expect(document.activeElement).toBe(screen.getByRole("grid"));
});

it("Tab keeps what was typed, and nothing when nothing was typed", () => {
  const onPick = vi.fn();
  const onTab = vi.fn();
  const { unmount } = render(<Cell onPick={onPick} onTab={onTab} />);
  const field = () => screen.getByLabelText("Status", { selector: "input" });
  fireEvent.keyDown(field(), { key: "Tab" });
  expect(onPick).not.toHaveBeenCalled();
  fireEvent.change(field(), { target: { value: "to" } });
  fireEvent.keyDown(field(), { key: "Tab" });
  expect(onPick).toHaveBeenCalledWith("todo");
  expect(onTab).toHaveBeenCalledTimes(2);
  unmount();
});

function TwoPages() {
  const [second, setSecond] = useState(false);
  return (
    <Popup open trigger={<button type="button">Open</button>}>
      {second ? (
        <input aria-label="Name" defaultValue="Status" />
      ) : (
        <button type="button" onClick={() => setSecond(true)}>
          Next
        </button>
      )}
    </Popup>
  );
}

it("a pop-up that shows something else keeps the keyboard in it", async () => {
  render(<TwoPages />);
  const next = screen.getByText("Next");
  next.focus();
  fireEvent.click(next);
  const name = screen.getByLabelText<HTMLInputElement>("Name");
  await waitFor(() => expect(document.activeElement).toBe(name));
  // Typing replaces the name it had.
  expect([name.selectionStart, name.selectionEnd]).toEqual([0, 6]);
});
