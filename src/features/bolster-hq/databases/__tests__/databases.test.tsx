import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { DatabaseDialog } from "../DatabaseDialog";
import { DatabaseView } from "../DatabaseView";
import { useDatabases } from "../useDatabases";

const server = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: server.call,
}));

/** A server with one database, which lets only one password in. */
let password: string | undefined;
let added: { name: string } | null;
beforeEach(() => {
  password = undefined;
  added = null;
  useDatabases.setState(useDatabases.getInitialState(), true);
  server.call.mockImplementation(async (method, path, body) => {
    if (body?.secrets?.password) password = body.secrets.password;
    if (path.endsWith("/tables")) {
      if (password !== "right") throw new Error("Access denied");
      return { tables: [{ name: "projects", kind: "table", rowCount: 2 }] };
    }
    if (path.endsWith("/runs")) return { runs: [] };
    if (method !== "GET")
      added = {
        id: "db-1",
        config: {},
        members: [],
        role: "owner",
        hasSecrets: true,
        ...body,
      };
    return method === "GET"
      ? { databases: added ? [added] : [] }
      : { database: added };
  });
});

it("says why a new database cannot be read, until its password is right", async () => {
  const user = userEvent.setup();
  const dialog = render(<DatabaseDialog onClose={() => {}} />);
  await user.type(screen.getByLabelText("Connection name"), "main");
  await user.type(screen.getByLabelText("Password"), "wrong");
  await user.click(screen.getByRole("button", { name: "Connect database" }));
  await waitFor(() => expect(useDatabases.getState().activeId).toBe("db-1"));
  dialog.unmount();

  render(<DatabaseView />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "HQ could not connect to this database: Access denied",
  );
  await user.click(screen.getByRole("button", { name: "Tables (0)" }));
  expect(screen.queryByText("No tables found.")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Connection" }));
  await user.type(screen.getByLabelText("Password"), "right");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(
    await screen.findByRole("button", { name: "Tables (1)" }),
  ).toBeInTheDocument();
});
