import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanySetupScreen } from "../components/CompanySetupScreen";
import { signInFromDesktop } from "../platform/desktopSignIn";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

vi.mock("../components/GloopieVideo", () => ({ GloopieVideo: () => null }));
vi.mock("../platform/bridge", async (original) => ({
  ...(await original<typeof import("../platform/bridge")>()),
  fetchGoogleSsoConfigApi: async () => ({
    configured: true,
    allowedDomains: ["example.com"],
  }),
  // Where a browser goes instead. Nothing here can go there.
  getGoogleSsoStartUrl: () => "",
}));
vi.mock("../platform/desktopSignIn", () => ({ signInFromDesktop: vi.fn() }));

const finishSignIn = vi.fn(async () => {});

beforeEach(() => {
  vi.mocked(signInFromDesktop).mockReset();
  finishSignIn.mockClear();
  useBolsterHqStore.setState({ finishSignIn });
});
afterEach(() => vi.unstubAllEnvs());

const pressGoogle = async () => {
  render(<CompanySetupScreen />);
  await userEvent.click(
    await screen.findByRole("button", { name: /with Google \(@example/ }),
  );
};

it("signs in to an HQ that is being tried in the person's own browser, and waits", async () => {
  vi.stubEnv("VITE_HQ_TRIED", "1");
  const user = { id: "u1", name: "Sam" };
  let agreed = (_user: typeof user) => {};
  vi.mocked(signInFromDesktop).mockReturnValue(
    new Promise((resolve) => {
      agreed = resolve;
    }),
  );
  await pressGoogle();
  // A second page has opened for it. This one stays.
  expect(signInFromDesktop).toHaveBeenCalledOnce();
  expect(
    screen.getByRole("button", { name: "Open the browser again" }),
  ).toBeInTheDocument();
  agreed(user);
  await waitFor(() => expect(finishSignIn).toHaveBeenCalledWith(user));
});

it("leaves HQ in a browser as it is", async () => {
  await pressGoogle();
  expect(signInFromDesktop).not.toHaveBeenCalled();
});
