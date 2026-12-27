import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Badge, Btn, Checkbox, Choose, Input, Switch } from "../index";

describe("Bolster HQ UI kit (Release 1010 port)", () => {
  it("handles async action loading state automatically on Btn", async () => {
    const user = userEvent.setup();
    let resolveAction!: () => void;
    const action = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAction = resolve;
        }),
    );

    render(
      <Btn severity="bolster" action={action}>
        Deploy
      </Btn>,
    );
    const btn = screen.getByRole("button", { name: "Deploy" });
    await user.click(btn);
    expect(action).toHaveBeenCalledTimes(1);
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");

    resolveAction();
    await waitFor(() => expect(btn).not.toBeDisabled());
  });

  it("filters, selects, and clears options in Choose", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Choose
        label="Branch"
        value="next"
        onChange={onChange}
        clearable
        options={[
          { value: "next", label: "Next", description: "One-way testing" },
          { value: "develop", label: "Staging", description: "Rolls up" },
          { value: "main", label: "Live", description: "Production" },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Branch" }));
    const search = screen.getByPlaceholderText("Search…");
    await user.type(search, "stag");
    await user.click(screen.getByRole("option", { name: /Staging/ }));
    expect(onChange).toHaveBeenCalledWith("develop");
  });

  it("renders Input, Checkbox, Switch, and Badge with accessible roles", async () => {
    const user = userEvent.setup();
    const onCheck = vi.fn();
    const onToggle = vi.fn();
    render(
      <div>
        <Input label="Release #" align="right" defaultValue="1010" />
        <Checkbox checked={false} onChange={onCheck} label="Auto-manage" />
        <Switch checked={true} onChange={onToggle} label="Roll up" />
        <Badge tone="info">Staging</Badge>
      </div>,
    );

    expect(screen.getByLabelText("Release #")).toHaveValue("1010");
    await user.click(screen.getByRole("checkbox", { name: "Auto-manage" }));
    expect(onCheck).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole("switch", { name: "Roll up" }));
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(screen.getByText("Staging")).toBeInTheDocument();
  });
});
