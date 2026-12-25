import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/render";
import { FileDiffView } from "../FileDiffView";

describe("FileDiffView", () => {
  it("shows the whole path, what came and what went", () => {
    const { container } = renderWithProviders(
      <FileDiffView
        diff={{ path: "/work/src/a.ts", oldText: "a\nb", newText: "a\nc" }}
      />,
    );
    expect(screen.getByText("/work/src/a.ts")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Lines added: 1, lines removed: 1" }),
    ).toHaveTextContent("+1 -1");
    expect(
      [...container.querySelectorAll("[data-diff-row]")].map((row) => [
        row.getAttribute("data-diff-row"),
        row.textContent,
      ]),
    ).toEqual([
      ["same", " a"],
      ["removed", "-b"],
      ["added", "+c"],
    ]);
    expect(screen.queryByText("Whole file")).not.toBeInTheDocument();
  });

  it("says so when only the new file is known", () => {
    renderWithProviders(
      <FileDiffView
        diff={{ path: "/work/a.ts", oldText: null, newText: "a" }}
      />,
    );
    expect(screen.getByText("Whole file")).toBeInTheDocument();
  });

  it("never cuts a long change without saying so", async () => {
    const lines = Array.from({ length: 1_000 }, (_, index) => `line ${index}`);
    renderWithProviders(
      <FileDiffView
        diff={{ path: "/work/a.ts", oldText: null, newText: lines.join("\n") }}
      />,
    );
    const changes = screen.getByRole("region", {
      name: "Changes in /work/a.ts",
    });
    expect(within(changes).queryByText("line 999")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Show all 1000 lines" }),
    );
    expect(within(changes).getByText("line 999")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("writes out characters that would hide what a line does", () => {
    renderWithProviders(
      <FileDiffView
        diff={{ path: "/work/a.ts", oldText: null, newText: "if (\u202eok)" }}
      />,
    );
    expect(screen.getByText("if (\\u{202e}ok)")).toBeInTheDocument();
  });
});
