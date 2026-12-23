import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it } from "vitest";
import { useLeavePeek } from "../database/peek/useLeavePeek";
import { peekActions, usePeek } from "../database/peek/usePeek";

/** A table with a row open beside it, as far as the keys are concerned. */
function Panel({ isChosen = false }: { isChosen?: boolean }) {
  const panel = useRef<HTMLElement>(null);
  useLeavePeek(panel);
  return (
    <aside ref={panel}>
      <textarea
        aria-label="Text"
        // Its own Escape, as the text of a page has one that selects the block.
        onKeyDown={(e) => e.key === "Escape" && e.preventDefault()}
      />
      {isChosen && <p className="b-chosen">A selected block</p>}
    </aside>
  );
}
function View({ isChosen }: { isChosen?: boolean }) {
  const isOpen = usePeek((s) => s.id !== null);
  return (
    <>
      <button type="button">Table</button>
      {isOpen && <Panel isChosen={isChosen} />}
    </>
  );
}
const openFrom = (isChosen = false) => {
  const view = render(<View isChosen={isChosen} />);
  screen.getByText("Table").focus();
  peekActions.open("view", "row", "side");
  view.rerender(<View isChosen={isChosen} />);
};
const press = (target: Element) => fireEvent.keyDown(target, { key: "Escape" });

afterEach(peekActions.close);

it("Escape closes the row from anywhere in the view", () => {
  openFrom();
  press(screen.getByText("Table"));
  expect(usePeek.getState().id).toBeNull();
});

it("Escape in the text is for the text, until a block is selected", () => {
  openFrom();
  press(screen.getByLabelText("Text"));
  expect(usePeek.getState().id).toBe("row");
});

it("with a block selected it leaves, and the keys go on where the row was opened", () => {
  openFrom(true);
  screen.getByLabelText("Text").focus();
  press(screen.getByLabelText("Text"));
  expect(usePeek.getState().id).toBeNull();
  expect(document.activeElement).toBe(screen.getByText("Table"));
});
