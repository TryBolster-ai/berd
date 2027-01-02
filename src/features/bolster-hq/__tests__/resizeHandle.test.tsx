import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { ResizeHandle } from "../components/ResizeHandle";

function Edge({ direction }: { direction: "left" | "right" | "up" }) {
  const [width, setWidth] = useState(300);
  return (
    <ResizeHandle
      label="Edge"
      direction={direction}
      getSize={() => width}
      onResize={setWidth}
      onReset={() => setWidth(300)}
    />
  );
}

describe("the edge between two parts of the window", () => {
  it("can be reached and moved without a mouse, and says how wide it is", async () => {
    const user = userEvent.setup();
    render(<Edge direction="left" />);
    const edge = screen.getByRole("separator", { name: "Edge" });
    await user.tab();
    expect(edge).toHaveFocus();
    expect(edge).toHaveAttribute("aria-valuetext", "300 pixels wide");
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowLeft}");
    expect(edge).toHaveAttribute("aria-valuenow", "324");
    await user.keyboard("{Enter}");
    expect(edge).toHaveAttribute("aria-valuenow", "300");
  });

  it("goes where the arrow points, also when that makes its part smaller", async () => {
    const user = userEvent.setup();
    render(<Edge direction="right" />);
    await user.tab();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("separator")).toHaveAttribute(
      "aria-valuenow",
      "276",
    );
  });

  it("stands between two parts above each other as well", async () => {
    const user = userEvent.setup();
    render(<Edge direction="up" />);
    const edge = screen.getByRole("separator");
    expect(edge).toHaveAttribute("aria-orientation", "horizontal");
    await user.tab();
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}{ArrowLeft}");
    expect(edge).toHaveAttribute("aria-valuetext", "324 pixels tall");
  });
});
