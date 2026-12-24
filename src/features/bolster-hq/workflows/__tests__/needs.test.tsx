import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setConnected } from "../../apps/__tests__/connected";
import { useApps } from "../../apps/useApps";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import type { Connector } from "../types";
import { WorkflowsView } from "../WorkflowsView";

const connectors: Connector[] = [
  {
    id: "hq",
    name: "Bolster HQ",
    description: "",
    connection: null,
    triggers: [
      { id: "form.submitted", name: "A form is sent", config: [], outputs: [] },
    ],
    actions: [
      { id: "post_message", name: "Post a message", input: [], outputs: [] },
    ],
  },
  {
    id: "github",
    name: "GitHub",
    description: "",
    connection: {},
    triggers: [],
    actions: [
      { id: "create_issue", name: "Create an issue", input: [], outputs: [] },
    ],
  },
];

beforeEach(() => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ workflows: [], lists: [], connectors }),
  );
  useBolsterHqStore.setState({
    controlPlaneUrl: "http://hq.test",
    serverAuthenticated: false,
  });
  setConnected({});
});

const button = (name: string) => screen.getByRole("button", { name });

describe("what a workflow needs", () => {
  it("asks for GitHub before a bug tracker, and goes on once it is there", async () => {
    const user = userEvent.setup();
    render(<WorkflowsView channelId="general" />);
    await user.click(button("Add bug tracker"));
    await user.click(button("Connect GitHub"));
    expect(useApps.getState().opened).toEqual(["github"]);
    act(() => setConnected({ github: [{ id: "g1", name: "Our GitHub" }] }));
    expect(screen.getByLabelText("GitHub connection")).toHaveValue("g1");
    expect(screen.getByLabelText("Repository")).toBeInTheDocument();
  });

  it("asks at the step that uses an app nobody connected", async () => {
    const user = userEvent.setup();
    render(<WorkflowsView channelId="general" />);
    await vi.waitFor(() => expect(button("New workflow")).toBeEnabled());
    await user.click(button("New workflow"));
    expect(
      screen.queryByRole("button", { name: "Connect GitHub" }),
    ).not.toBeInTheDocument();
    await user.selectOptions(
      screen.getAllByLabelText("Action")[1],
      "github/create_issue",
    );
    expect(button("Connect GitHub")).toBeInTheDocument();
    act(() => setConnected({ github: [{ id: "g1", name: "Our GitHub" }] }));
    expect(screen.getByLabelText("Connection")).toBeInTheDocument();
  });
});
