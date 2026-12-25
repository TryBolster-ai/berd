import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DOCTOR_REPORT_QUERY_KEY } from "@/shared/api/useDoctorReport";
import { AgentSetup } from "../agents/AgentSetup";

/* With Berd's own cards and its own reading of who is signed in, which the tests of the
   desk leave out. */

const { runDoctor } = vi.hoisted(() => ({ runDoctor: vi.fn() }));
vi.mock("@/shared/api/doctor", () => ({
  runDoctor,
  runDoctorFresh: runDoctor,
}));

const report = (authStatus: "authenticated" | "notAuthenticated") => ({
  checks: [
    {
      id: "ai-agent-claude",
      label: "Claude Code",
      status: "pass",
      message: "",
      path: "/bin/claude-agent-acp",
      bridgePath: null,
      fixType: authStatus === "authenticated" ? null : "auth",
      authStatus,
      category: "agents",
      categoryLabel: "",
      main: null,
      bridge: null,
    },
  ],
});
const signIn = () =>
  screen.queryByRole("button", { name: "Sign in to Claude Code" });

function show() {
  const queries = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  // Claude Code was signed in when somebody last looked, which was long ago.
  queries.setQueryData(DOCTOR_REPORT_QUERY_KEY, report("authenticated"), {
    updatedAt: 0,
  });
  render(
    <QueryClientProvider client={queries}>
      <AgentSetup />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

it("offers to sign in when the sign-in ended while HQ was open", async () => {
  runDoctor.mockResolvedValue(report("notAuthenticated"));
  show();
  await waitFor(() => expect(signIn()).toBeVisible());
});

it("looks again when the person comes back from signing in somewhere else", async () => {
  runDoctor.mockResolvedValue(report("notAuthenticated"));
  show();
  await waitFor(() => expect(signIn()).toBeVisible());
  runDoctor.mockResolvedValue(report("authenticated"));
  act(() => void window.dispatchEvent(new Event("focus")));
  await waitFor(() => {
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(signIn()).not.toBeInTheDocument();
  });
});
