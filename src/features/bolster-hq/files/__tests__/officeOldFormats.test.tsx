import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { createStore } from "zustand";
import { CopyBar } from "../editors/office/CopyBar";
import type { OfficeSession, OfficeView } from "../editors/office/session";
import type { HqFile } from "../types";

afterEach(cleanup);

function above(ext: string, start: Partial<OfficeView>) {
  const view = createStore(
    () => ({ phase: "opening", losses: [], ...start }) as unknown as OfficeView,
  );
  const file = { id: "f1", title: "Offer", kind: "document", ext } as HqFile;
  render(
    <CopyBar
      file={file}
      isVersion={false}
      session={{ view } as unknown as OfficeSession}
    />,
  );
  const isEditOn = () => {
    const button = screen.queryByRole("button", { name: "Edit" });
    return button && !(button as HTMLButtonElement).disabled;
  };
  return { isEditOn, set: (now: Partial<OfficeView>) => view.setState(now) };
}

test("an old format says what Edit does, once the file is there", () => {
  const { isEditOn, set } = above("odt", {});
  expect(isEditOn()).toBe(false);
  act(() => set({ phase: "open" }));
  expect(isEditOn()).toBe(true);
  expect(screen.getByText(/Edit makes a new Word document/)).toBeTruthy();
});

test("nothing says that a file can be read when it cannot be opened", () => {
  const { set } = above("odt", {});
  for (const phase of ["failed", "refused", "missing", "locked"] as const) {
    act(() => set({ phase }));
    expect(screen.queryByText(/You can read/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  }
});

test("a new format has the bar only while it is open with a password", () => {
  const { set } = above("docx", { phase: "open" });
  expect(screen.queryByRole("button")).toBeNull();
  act(() => set({ isLocked: true }));
  expect(screen.getByText(/This file has a password/)).toBeTruthy();
});
