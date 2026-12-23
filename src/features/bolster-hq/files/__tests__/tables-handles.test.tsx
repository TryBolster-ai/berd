import type { Transaction } from "@tiptap/pm/state";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { expect, it, vi } from "vitest";
import { useHandles } from "../editors/page/features/tables/handles/useHandles";
import {
  deleteLines,
  insertRows,
} from "../editors/page/features/tables/model/change";
import {
  selectLines,
  tableById,
} from "../editors/page/features/tables/model/grid";
import { putTable } from "../editors/page/features/tables/putTable";
import { open } from "./blocksPage";

const pointer = (type: string, target: Element, x: number, y: number) => {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pointerType", { value: "mouse" });
  act(() => {
    target.dispatchEvent(event);
  });
};

/** A page with one table in it, whose handles go by the mouse. */
function openTable() {
  vi.spyOn(window, "matchMedia").mockReturnValue({
    matches: true,
  } as MediaQueryList);
  const editor = open("");
  putTable(editor);
  const page = document.body.appendChild(document.createElement("div"));
  page.className = "b-page-scroll";
  if (editor.view.dom.parentElement) page.append(editor.view.dom.parentElement);
  return { editor, page };
}

it("the handles of a table come and go with one move of the mouse each", async () => {
  const { editor, page } = openTable();
  const { result, rerender } = renderHook(
    ({ isHeld }) => useHandles(editor, isHeld, null),
    { wrapper: StrictMode, initialProps: { isHeld: false } },
  );
  const cell = page.querySelectorAll("td")[1];

  pointer("pointermove", cell, 5, 5);
  await waitFor(() =>
    expect(result.current?.spot).toEqual({ row: 1, column: 1 }),
  );
  // An open menu keeps them where they are.
  rerender({ isHeld: true });
  pointer("pointermove", page, 700, 700);
  rerender({ isHeld: false });
  expect(result.current?.spot).toEqual({ row: 1, column: 1 });

  pointer("pointermove", page, 700, 700);
  await waitFor(() => expect(result.current).toBeNull());
  editor.destroy();
});

it("the handle whose menu is open stays with its row, and goes when the row is gone", async () => {
  const { editor, page } = openTable();
  const { result, rerender } = renderHook(
    ({ about }: { about: "row" | null }) =>
      useHandles(editor, about !== null, about),
    { initialProps: { about: null as "row" | null } },
  );
  pointer("pointermove", page.querySelectorAll("td")[1], 5, 5);
  await waitFor(() => expect(result.current?.spot.row).toBe(1));
  const id = result.current?.id ?? "";
  const table = () => {
    const at = tableById(editor.state.doc, id);
    if (!at) throw new Error("The table is gone");
    return at;
  };
  const change = (edit: (tr: Transaction) => void) =>
    act(() => {
      const { tr } = editor.state;
      edit(tr);
      editor.view.dispatch(tr);
    });
  change((tr) =>
    tr.setSelection(
      selectLines(tr.doc, table(), { axis: "row", from: 1, to: 1 }),
    ),
  );
  rerender({ about: "row" });
  change((tr) => insertRows(tr, table(), 0));
  await waitFor(() => expect(result.current?.spot.row).toBe(2));
  change((tr) => deleteLines(tr, table(), { axis: "row", from: 2, to: 2 }));
  await waitFor(() => expect(result.current).toBeNull());
  editor.destroy();
});
