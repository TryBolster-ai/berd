import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BolsterHqApp } from "../BolsterHqApp";
import { newPagePath } from "../lib/fileTree";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

describe("sidebar sections and files", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await act(async () => {
      await useBolsterHqStore.getState().resetWorkspaceData();
      useBolsterHqStore.setState({
        hydrated: true,
        view: "canvas",
        activeFilePath: null,
      });
    });
  });

  it("starts with Files closed and the other sections open", () => {
    render(<BolsterHqApp />);
    const section = (name: string) => screen.getByRole("button", { name });
    expect(section("Channels")).toHaveAttribute("aria-expanded", "true");
    expect(section("Direct messages")).toHaveAttribute("aria-expanded", "true");
    expect(section("Files")).toHaveAttribute("aria-expanded", "false");
  });

  it("remembers a closed section", async () => {
    const user = userEvent.setup();
    const first = render(<BolsterHqApp />);
    await user.click(screen.getByRole("button", { name: "Channels" }));
    first.unmount();
    render(<BolsterHqApp />);
    expect(screen.getByRole("button", { name: "Channels" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("opens a page and keeps its decisions when the text is edited", async () => {
    const user = userEvent.setup();
    render(<BolsterHqApp />);
    await user.click(screen.getByRole("button", { name: "Files" }));
    await user.click(screen.getByRole("button", { name: "Company" }));
    await user.click(screen.getByRole("button", { name: "Strategy" }));
    await user.click(
      screen.getByRole("button", { name: "2026 Q1 company OKRs" }),
    );
    const page = screen.getByRole("article");
    await user.click(within(page).getByRole("button", { name: "Edit" }));
    await user.type(screen.getByLabelText("Page content"), " Updated.");
    await user.click(within(page).getByRole("button", { name: "Save" }));

    const doc =
      useBolsterHqStore.getState().brainDocs[
        "company/strategy/2026-q1-okrs.md"
      ];
    expect(doc.summary).toMatch(/Updated\.$/);
    expect(doc.decisions).toHaveLength(1);
  });

  it("never reuses an existing page's path", () => {
    expect(newPagePath("Road map", ["pages/road-map.md"])).toBe(
      "pages/road-map-2.md",
    );
  });
});
