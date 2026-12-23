import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AskPassword } from "../editors/office/AskPassword";
import type { HqFile } from "../types";

const file = { id: "file-1", title: "Costs", kind: "sheet" } as HqFile;
afterEach(cleanup);

test("the password goes to the editor when somebody presses Open", () => {
  const onGive = vi.fn();
  render(<AskPassword file={file} problem={null} onGive={onGive} />);
  const field = screen.getByLabelText(/Type it to open the file/);
  const open = screen.getByRole("button", { name: "Open" });
  expect((open as HTMLButtonElement).disabled).toBe(true);
  expect(field.getAttribute("type")).toBe("password");
  fireEvent.change(field, { target: { value: "a&b <c" } });
  fireEvent.click(open);
  expect(onGive).toHaveBeenCalledExactlyOnceWith("a&b <c");
});

test("a wrong one is said where a screen reader finds it", () => {
  const problem = "That is not the password.";
  render(<AskPassword file={file} problem={problem} onGive={() => {}} />);
  const says = screen.getByRole("alert");
  expect(says.textContent).toBe(problem);
  const field = screen.getByLabelText(/Type it to open the file/);
  expect(field.getAttribute("aria-describedby")).toBe(says.id);
  expect(field.getAttribute("aria-invalid")).toBe("true");
});
