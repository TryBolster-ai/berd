import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactViewer } from "../ArtifactViewer";

// jsdom has no app around it that could turn a path into an address.
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => path,
  invoke: vi.fn(),
}));

vi.mock("@/shared/api/system", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api/system")>()),
  readTextFile: vi.fn(async () => ({ contents: "# The plan" })),
  statFile: vi.fn(async () => ({ byteSize: "20", modifiedAtNs: "1" })),
}));

const onClose = vi.fn();
const plan = { resolvedPath: "/p/plan.md", filename: "plan.md", revision: 0 };

/** True when nobody took the key, so that something else on the page still can. */
const pressEscape = () => fireEvent.keyDown(document.body, { key: "Escape" });

beforeEach(() => {
  onClose.mockClear();
});

describe("ArtifactViewer in a tab", () => {
  it("has no ✕ of its own and leaves Escape alone", async () => {
    render(<ArtifactViewer artifact={plan} onClose={onClose} inTab />);
    await screen.findByRole("heading", { name: "The plan" });

    expect(screen.queryByRole("button", { name: "Close viewer" })).toBeNull();
    expect(pressEscape()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes with both where it is a panel of its own", async () => {
    render(<ArtifactViewer artifact={plan} onClose={onClose} />);
    await screen.findByRole("heading", { name: "The plan" });

    fireEvent.click(screen.getByRole("button", { name: "Close viewer" }));
    expect(pressEscape()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
