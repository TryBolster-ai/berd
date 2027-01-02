import { splitStatements } from "@hq-shared/databases/statements.mjs";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFileDialog } from "../../files/drive/dialogs";
import { DatabaseView } from "../DatabaseView";
import {
  connectScripts,
  runScript,
  useScripts,
  writeScript,
} from "../scripts/useScripts";
import { aboutRun, durationOf, whatIsLeft } from "../scripts/words";
import type { DbRun, DbScript, HqDatabase } from "../types";
import { useDatabases } from "../useDatabases";

const server = vi.hoisted(() => ({
  call: vi.fn(),
  request: vi.fn(),
  copied: vi.fn(async (_text: string) => true),
  toast: vi.fn(),
}));
vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: server.call,
  requestHqServer: server.request,
  copyToClipboard: server.copied,
}));
vi.mock("../../files/drive/tell", async (original) => ({
  ...(await original<typeof import("../../files/drive/tell")>()),
  tell: server.toast,
}));

const TEXT =
  "USE shop;\nUPDATE jobs SET done = 1 WHERE id = 2;\nSELECT * FROM jobs;";

const database: HqDatabase = {
  id: "db",
  name: "shop",
  engine: "mysql",
  config: { host: "db.example.com" },
  ownerId: "ana",
  visibility: "company",
  members: [],
  role: "owner",
  hasSecrets: true,
  createdAt: "",
  updatedAt: "",
};

const runOf = (more: Partial<DbRun> = {}): DbRun => ({
  id: "run-1",
  scriptId: "script-1",
  scriptName: "Script 1",
  status: "running",
  total: 3,
  done: 0,
  error: null,
  undoneFrom: null,
  startedAt: "2027-01-02T10:00:00.000Z",
  finishedAt: null,
  ...more,
});

/** What the server has. */
let scripts: (DbScript & { body: string })[];
const scriptOf = (n: number, body = ""): DbScript & { body: string } => ({
  id: `script-${n}`,
  databaseId: "db",
  name: `Script ${n}`,
  createdAt: `2027-01-0${n}T10:00:00.000Z`,
  updatedAt: "",
  lastRun: null,
  body,
});

/** A run whose lines the test sends. */
function aRun() {
  const encoder = new TextEncoder();
  let pipe: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      pipe = controller;
    },
  });
  server.request.mockResolvedValueOnce(new Response(body));
  return {
    send: (...lines: object[]) =>
      act(async () => {
        for (const line of lines)
          pipe.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        await new Promise((r) => setTimeout(r, 70));
      }),
    breaks: () => act(async () => pipe.close()),
  };
}

const THREE = splitStatements("mysql", TEXT).map(({ from, to, line }) => ({
  from,
  to,
  line,
  status: "waiting",
}));

// jsdom lays nothing out, and the editor asks where its text is.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

let stop = () => {};
beforeEach(async () => {
  stop();
  vi.clearAllMocks();
  useDatabases.setState(useDatabases.getInitialState(), true);
  useScripts.setState(useScripts.getInitialState(), true);
  useFileDialog.setState({ dialog: null });
  useDatabases.setState({ databases: [database], activeId: "db" });
  scripts = [scriptOf(1, TEXT)];
  server.call.mockImplementation(async (method, path, body) => {
    const id = path.match(/scripts\/(script-\d+)$/)?.[1];
    const script = scripts.find((s) => s.id === id);
    if (path.endsWith("/tables"))
      return { tables: [{ name: "jobs", kind: "table", rowCount: 2 }] };
    if (path.endsWith("/runs")) return { runs: [] };
    if (path.endsWith("/databases/scripts"))
      return { scripts: scripts.map(({ body: _body, ...s }) => s) };
    if (method === "POST") {
      const made = { ...scriptOf(scripts.length + 1), ...body };
      scripts.push(made);
      return { script: made };
    }
    if (!script) throw new Error("This script is no longer there");
    if (method === "PATCH") Object.assign(script, body);
    if (method === "DELETE") scripts = scripts.filter((s) => s !== script);
    return { script: { ...script, statements: [] } };
  });
  stop = connectScripts();
  await waitFor(() => expect(useScripts.getState().scripts).toHaveLength(1));
});

const openFirst = async (user: ReturnType<typeof userEvent.setup>) => {
  render(<DatabaseView />);
  const list = await screen.findByRole("region", { name: "Scripts" });
  await user.click(
    within(list).getByRole("button", { name: /Script 1.*Not run yet/ }),
  );
  return screen.findByRole("textbox", { name: "Script" });
};
const marks = () =>
  [...document.querySelectorAll(".hq-run-mark")].map(
    (el) => el.className.match(/hq-run-(?!mark)(\w+)/)?.[1],
  );

describe("the scripts of a database", () => {
  it("shows how each line goes, and the results only once it was run", async () => {
    const user = userEvent.setup();
    await openFirst(user);
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    expect(marks()).toEqual([]);

    const run = aRun();
    await user.click(screen.getByRole("button", { name: "Run script" }));
    // From the click on, before the server says anything.
    expect(marks()).toEqual(["waiting", "waiting", "waiting"]);
    expect(screen.getByRole("button", { name: "Running" })).toBeDisabled();

    await run.send(
      { run: runOf(), statements: THREE },
      { begins: 0 },
      { ends: 0, ...THREE[0], status: "done", ms: 4 },
      { begins: 1 },
    );
    expect(marks()).toEqual(["done", "running", "waiting"]);
    expect(screen.getAllByText(/^Running 2 of 3/)[0]).toBeVisible();

    await run.send(
      { ends: 1, ...THREE[1], status: "done", ms: 1500, affectedRows: 1 },
      { begins: 2 },
      {
        ends: 2,
        ...THREE[2],
        status: "done",
        ms: 9,
        rowCount: 2,
        columns: ["id", "name"],
        rows: [
          { id: 1, name: 'The "big", one' },
          { id: 2, name: null },
        ],
      },
      {
        over: runOf({
          status: "done",
          done: 3,
          finishedAt: "2027-01-02T10:00:01.513Z",
        }),
      },
    );
    expect(marks()).toEqual(["done", "done", "done"]);
    expect(
      [...document.querySelectorAll(".hq-run-said")].map(
        (el) => el.textContent,
      ),
    ).toEqual(["4 ms", "1.5 s · 1 row changed", "9 ms · 2 rows"]);
    expect(screen.getByText("Done · 3 statements · 1.5 s")).toBeInTheDocument();

    const results = screen.getByRole("region", { name: "Results" });
    await user.click(within(results).getByRole("tab", { name: "Line 3" }));
    expect(within(results).getByText('The "big", one')).toBeVisible();
    await user.click(within(results).getByRole("button", { name: "Copy CSV" }));
    expect(server.copied).toHaveBeenCalledWith(
      'id,name\r\n1,"The ""big"", one"\r\n2,',
    );
    expect(await within(results).findByText("Copied")).toBeVisible();

    // The output itself can be copied as well.
    await user.click(within(results).getByRole("tab", { name: "Output" }));
    await user.click(
      within(results).getByRole("button", { name: /Copy CSV|Copied/ }),
    );
    expect(server.copied.mock.lastCall?.[0].split("\r\n").slice(0, 3)).toEqual([
      "line,statement,status,rows,changed,ms,message",
      "1,USE shop,done,,,4,",
      "2,UPDATE jobs SET done = 1 WHERE id = 2,done,,1,1500,",
    ]);

    // They can be made larger, and put away.
    const edge = screen.getByRole("separator", { name: /Height/ });
    edge.focus();
    await user.keyboard("{ArrowUp}");
    expect(edge).toHaveAttribute("aria-valuenow", "324");
    await user.click(
      within(results).getByRole("button", { name: "Close the results" }),
    );
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  });

  it("says at which line it failed and what stays, and the marks go along with typing", async () => {
    const user = userEvent.setup();
    const editor = await openFirst(user);
    const run = aRun();
    await user.click(screen.getByRole("button", { name: "Run script" }));
    await run.send(
      { run: runOf(), statements: THREE },
      { ends: 0, ...THREE[0], status: "done", ms: 4 },
      { ends: 1, ...THREE[1], status: "failed", ms: 5, error: "Lock wait" },
      { over: runOf({ status: "failed", done: 1, error: "Lock wait" }) },
    );
    expect(marks()).toEqual(["done", "failed", "waiting"]);
    expect(document.querySelector(".hq-run-error")).toHaveTextContent(
      "Lock wait",
    );
    expect(screen.getByText("Line 2: Lock wait")).toBeVisible();
    expect(
      screen.getByText("The statement before it ran, and what it did stays."),
    ).toBeVisible();

    await user.click(editor);
    await user.keyboard("{Control>}{Home}{/Control}-- note{Enter}");
    expect(marks()).toEqual(["done", "failed", "waiting"]);
    expect(
      document.querySelector(".hq-run-line-failed")?.textContent,
    ).toContain("UPDATE jobs");
  });

  it("runs two at once, and goes on while another page is open", async () => {
    scripts.push(scriptOf(2, "SELECT 2"));
    stop();
    stop = connectScripts();
    await waitFor(() => expect(useScripts.getState().scripts).toHaveLength(2));
    useScripts.setState({ text: { "script-1": TEXT, "script-2": "SELECT 2" } });
    const one = aRun();
    const two = aRun();
    void runScript("script-1", "mysql");
    void runScript("script-2", "mysql");
    // Once is enough.
    void runScript("script-1", "mysql");
    await one.send({ run: runOf(), statements: THREE }, { begins: 0 });
    await two.send({
      over: runOf({ id: "run-2", scriptId: "script-2", status: "done" }),
    });
    expect(server.request).toHaveBeenCalledTimes(2);

    render(<DatabaseView />);
    const tab = screen.getByRole("button", { name: "Running Script 1" });
    expect(tab).toBeVisible();
    expect(screen.getByRole("button", { name: "Done Script 2" })).toBeVisible();
    for (const button of screen.getAllByRole("button", {
      name: "Delete Script 1",
    }))
      expect(button).toBeDisabled();

    // The connection breaks. The server knows how it went on.
    scripts[0].lastRun = runOf({ status: "done", done: 3 });
    await one.breaks();
    expect(
      await screen.findByRole("button", { name: "Done Script 1" }),
    ).toBeVisible();
  });

  it("asks before it deletes things, and then runs what was asked about", async () => {
    useScripts.setState({ text: { "script-1": TEXT } });
    const refuses = () =>
      server.request.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ requiresConfirmation: true, lines: [2, 3] }),
          { status: 409 },
        ),
      );
    const answer = async (id: string | null) => {
      const dialog = await waitFor(() => {
        const open = useFileDialog.getState().dialog;
        if (open?.kind !== "ask") throw new Error("not asked yet");
        return open;
      });
      useFileDialog.setState({ dialog: null });
      dialog.answer(id);
      return dialog.question;
    };
    refuses();
    const first = runScript("script-1", "mysql");
    expect((await answer(null)).text[0]).toBe(
      "Lines 2, 3 drop or empty something, or change every row of a table.",
    );
    await first;
    expect(useScripts.getState().scripts[0].lastRun).toBeNull();
    expect(useScripts.getState().showsResults["script-1"]).toBe(false);

    refuses();
    const run = aRun();
    const second = runScript("script-1", "mysql");
    await answer("yes");
    await run.send({ over: runOf({ status: "done", done: 3 }) });
    await second;
    expect(JSON.parse(server.request.mock.lastCall?.[1].body).confirmed).toBe(
      true,
    );
    expect(useScripts.getState().scripts[0].lastRun?.status).toBe("done");
  });

  it("adds, renames and deletes one, and brings it back", async () => {
    const user = userEvent.setup();
    render(<DatabaseView />);
    await user.click(screen.getByTitle("New script for this database"));
    const name = await screen.findByLabelText("Name of the script");
    expect(name).toHaveValue("Script 2");
    await user.clear(name);
    await user.type(name, "Daily{Enter}");
    await waitFor(() => expect(scripts[1].name).toBe("Daily"));

    await user.click(screen.getByRole("button", { name: "Delete Daily" }));
    await waitFor(() => expect(scripts).toHaveLength(1));
    expect(screen.queryByText("Daily")).toBeNull();
    expect(screen.getByRole("region", { name: "Scripts" })).toBeVisible();
    const [said, { action }] = server.toast.mock.lastCall ?? [];
    expect(said).toBe("“Daily” is deleted");
    await act(async () => action.onClick());
    // In its tab and in the list.
    expect(
      await screen.findAllByRole("button", { name: "Delete Daily" }),
    ).toHaveLength(2);
  });

  it("saves what was typed, and keeps it when that fails", async () => {
    useScripts.setState({ text: { "script-1": TEXT } });
    writeScript("script-1", "SELECT 1");
    await waitFor(() => expect(scripts[0].body).toBe("SELECT 1"), {
      timeout: 2_000,
    });
    await waitFor(() => expect(useScripts.getState().unsaved).toEqual({}));
    const works = server.call.getMockImplementation();
    server.call.mockRejectedValue(new Error("offline"));
    writeScript("script-1", "SELECT 2");
    await waitFor(
      () =>
        expect(useScripts.getState().unsaved).toEqual({ "script-1": "failed" }),
      { timeout: 2_000 },
    );
    if (works) server.call.mockImplementation(works);
    stop();
    stop = connectScripts();
    await waitFor(() => expect(scripts[0].body).toBe("SELECT 2"));
  });
});

it("says how long it took and how it ended in words", () => {
  expect([0.4, 999, 51_889, 59_999, 125_000].map(durationOf)).toEqual([
    "0 ms",
    "999 ms",
    "51.9 s",
    "1 min 0 s",
    "2 min 5 s",
  ]);
  expect(aboutRun(runOf({ total: 1, status: "stopped", done: 0 }), 0)).toBe(
    "Stopped · 0 of 1 statement done",
  );
  expect(whatIsLeft(runOf({ status: "failed", undoneFrom: 4 }))).toContain(
    "line 4",
  );
  expect(whatIsLeft(runOf({ status: "done", done: 3 }))).toBeNull();
});
