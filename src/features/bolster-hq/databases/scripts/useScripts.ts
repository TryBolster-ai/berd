import { splitStatements } from "@hq-shared/databases/statements.mjs";
import { create } from "zustand";
import { ask } from "../../files/drive/dialogs";
import { tell, tellProblem } from "../../files/drive/tell";
import { requestHqServer } from "../../platform/bridge";
import { linesOf } from "../../platform/lines";
import { onRealtime } from "../../platform/realtime";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { errorMessage } from "../../workflows/fields";
import type { DbEngine, DbRun, DbScript, DbStatement } from "../types";
import { callDatabases, openDatabase, useDatabases } from "../useDatabases";

/* Someone's scripts on all databases, and what each run of them does.

   It is all kept here and not on the page. A script goes on while people look at another
   one, and several can run at once. There used to be one script for each database, and it
   was gone with its result as soon as they opened anything else. */

/** How the last run of a script went, statement by statement. */
export interface RunDetail {
  /** Another one for each time it was run here. */
  key: string;
  /** What the server calls the run, once it began. */
  runId: string;
  /** What ran. The places of the statements are in this, and not in what was typed since. */
  text: string;
  statements: readonly DbStatement[];
  /** This HQ runs it and hears about each statement. Otherwise it asks now and then. */
  live: boolean;
}

interface ScriptsState {
  scripts: readonly DbScript[];
  /** The text of each that was open here. */
  text: Record<string, string>;
  /** Whose text the server does not have yet: it waits a moment, or saving failed. */
  unsaved: Record<string, "waiting" | "failed">;
  details: Record<string, RunDetail>;
  /** The results stay away until someone runs the script, and after they closed them. */
  showsResults: Record<string, boolean>;
  /** In pixels, for all scripts. */
  resultsHeight: number;
}

const RESULTS_HEIGHT = 300;
/** Only the row with the tabs. */
const LEAST_RESULTS_HEIGHT = 40;

export const useScripts = create<ScriptsState>(() => ({
  scripts: [],
  text: {},
  unsaved: {},
  details: {},
  showsResults: {},
  resultsHeight: RESULTS_HEIGHT,
}));

const { getState: now, setState: set } = useScripts;

/** Before the id of a script, for its line under its database in the sidebar. */
export const SCRIPT = "dbscript:";

export const scriptOf = (id: string) => now().scripts.find((s) => s.id === id);

export const isRunning = (script: DbScript | undefined) =>
  script?.lastRun?.status === "running";

const pathOf = ({ id, databaseId }: DbScript) =>
  `/${encodeURIComponent(databaseId)}/scripts/${encodeURIComponent(id)}`;

const change = (id: string, patch: Partial<DbScript>) =>
  set((s) => ({
    scripts: s.scripts.map((it) => (it.id === id ? { ...it, ...patch } : it)),
  }));

const without = <T>(all: Record<string, T>, id: string) => {
  const { [id]: _gone, ...rest } = all;
  return rest;
};

export const setResultsHeight = (height = RESULTS_HEIGHT) =>
  set({ resultsHeight: Math.max(LEAST_RESULTS_HEIGHT, Math.round(height)) });

export const closeResults = (id: string) =>
  set((s) => ({ showsResults: without(s.showsResults, id) }));

/* ---- Reading ---- */

/** How often HQ asks about a run that it does not hear from. */
const ASK_AGAIN_MS = 2_000;
let asking: ReturnType<typeof setTimeout> | undefined;

/** Reads what scripts there are. While one runs that this HQ did not begin, or lost sight
    of, it does that again until the run is over. */
async function refresh() {
  const { scripts } = await callDatabases<{ scripts: DbScript[] }>(
    "GET",
    "/scripts",
  );
  const { details, scripts: before } = now();
  const ran = new Map(before.map((s) => [s.id, s.lastRun]));
  set({
    scripts: scripts.map((s) =>
      // What it hears about that one itself is newer.
      details[s.id]?.live ? { ...s, lastRun: ran.get(s.id) ?? s.lastRun } : s,
    ),
  });
  const far = now().scripts.filter((s) => isRunning(s) && !details[s.id]?.live);
  for (const s of now().scripts) {
    const ended = ran.get(s.id)?.status === "running" && !isRunning(s);
    if (s.id in now().text && (ended || far.includes(s))) void loadScript(s.id);
  }
  clearTimeout(asking);
  if (far.length > 0)
    asking = setTimeout(() => void refresh().catch(() => {}), ASK_AGAIN_MS);
}

/** Reads the text of a script, and how each statement of its last run went. What someone
    typed here and is not saved yet stays. */
export async function loadScript(id: string) {
  const known = scriptOf(id);
  if (!known) return;
  const { script } = await callDatabases<{
    script: DbScript & { body: string; statements: DbStatement[] };
  }>("GET", pathOf(known));
  const { body, statements, ...rest } = script;
  set((s) => {
    const detail = s.details[id];
    if (detail?.live) return {};
    const { lastRun } = rest;
    // The rows are only here. Nothing else keeps them.
    const same = detail && detail.runId === lastRun?.id ? detail : undefined;
    return {
      scripts: s.scripts.map((it) => (it.id === id ? rest : it)),
      text: id in s.unsaved ? s.text : { ...s.text, [id]: body },
      details:
        lastRun && statements.length > 0
          ? {
              ...s.details,
              [id]: {
                key: same?.key ?? lastRun.id,
                runId: lastRun.id,
                text: body,
                live: false,
                statements: statements.map((st, i) => ({
                  ...st,
                  columns: same?.statements[i]?.columns,
                  rows: same?.statements[i]?.rows,
                })),
              },
            }
          : same
            ? s.details
            : without(s.details, id),
    };
  });
}

/* ---- Writing ---- */

const SAVE_AFTER_MS = 600;
const saving = new Map<string, ReturnType<typeof setTimeout>>();

/** Takes what someone typed, and saves it once they pause. */
export function writeScript(id: string, text: string) {
  set((s) => ({
    text: { ...s.text, [id]: text },
    unsaved: { ...s.unsaved, [id]: "waiting" },
  }));
  clearTimeout(saving.get(id));
  saving.set(
    id,
    setTimeout(() => void saveScript(id), SAVE_AFTER_MS),
  );
}

export async function saveScript(id: string) {
  clearTimeout(saving.get(id));
  const script = scriptOf(id);
  const { text, unsaved } = now();
  if (!script || !(id in unsaved)) return;
  const body = text[id];
  try {
    await callDatabases("PATCH", pathOf(script), { body });
    // They may have typed on meanwhile, and then it is saved again.
    if (now().text[id] === body)
      set((s) => ({ unsaved: without(s.unsaved, id) }));
  } catch {
    // The page says so. It is tried again with the next letter, or the next connection.
    set((s) => ({ unsaved: { ...s.unsaved, [id]: "failed" } }));
  }
}

/** Makes an empty script for a database, and opens it. */
export async function addScript(databaseId: string) {
  try {
    const { script } = await callDatabases<{ script: DbScript }>(
      "POST",
      `/${encodeURIComponent(databaseId)}/scripts`,
      {},
    );
    set((s) => ({
      scripts: [...s.scripts, script],
      text: { ...s.text, [script.id]: "" },
    }));
    openDatabase(databaseId, { scriptId: script.id });
  } catch (err) {
    tellProblem(err);
  }
}

export async function renameScript(id: string, name: string) {
  const before = scriptOf(id);
  if (!before || !name || name === before.name) return;
  change(id, { name });
  try {
    await callDatabases("PATCH", pathOf(before), { name });
  } catch (err) {
    change(id, { name: before.name });
    tellProblem(err);
  }
}

/** Deletes a script at once, and offers to bring it back with its runs. Not while it runs:
    what it does to the database would go on with nobody to see it. */
export async function deleteScript(id: string) {
  const script = scriptOf(id);
  if (!script) return;
  if (isRunning(script)) {
    tell(`“${script.name}” is running. Delete it when it is done.`);
    return;
  }
  const { scripts, text, unsaved } = now();
  const typed = id in unsaved ? text[id] : undefined;
  clearTimeout(saving.get(id));
  set({ scripts: scripts.filter((s) => s.id !== id) });
  if (useDatabases.getState().activeScriptId === id)
    useDatabases.setState({ activeScriptId: null, activeTab: "overview" });
  try {
    const { script: gone } = await callDatabases<{
      script: DbScript & { body: string };
    }>("DELETE", pathOf(script));
    const { createdAt, name, body } = gone;
    set((s) => ({
      text: without(s.text, id),
      unsaved: without(s.unsaved, id),
    }));
    tell(`“${name}” is deleted`, {
      duration: 8_000,
      action: {
        label: "Undo",
        onClick: () =>
          void callDatabases(
            "POST",
            `/${encodeURIComponent(script.databaseId)}/scripts`,
            { id, createdAt, name, body: typed ?? body },
          )
            .then(refresh)
            .catch(tellProblem),
      },
    });
  } catch (err) {
    set({ scripts });
    tellProblem(err);
  }
}

/* ---- Running ---- */

type Line =
  | { waiting: true }
  | { run: DbRun; statements: DbStatement[] }
  | { begins: number }
  | ({ ends: number } & DbStatement)
  | { over: DbRun };

const MAKES_TABLES = /\b(create|drop|alter|rename)\b/i;
const CANNOT = "The HQ server could not run this script";

/** How often the page shows what came in. A script can have thousands of short ones. */
const SHOW_MS = 50;

/**
 * Runs a script as it is on the screen, and shows how far it is. Nothing happens when it
 * already runs: twice at once, each run waits for what the other one locked.
 *
 * What deletes things is asked about first, by the server, which knows what that is.
 */
export async function runScript(id: string, engine: DbEngine): Promise<void> {
  const script = scriptOf(id);
  const text = now().text[id];
  if (!script || text === undefined || isRunning(script)) return;
  const before = { lastRun: script.lastRun, detail: now().details[id] };

  /* From the click on, and not from when the server answers. Without that people clicked
     again, as nothing seemed to happen. */
  let statements: DbStatement[] = splitStatements(engine, text).map(
    ({ from, to, line }) => ({ from, to, line, status: "waiting" }),
  );
  const key = `${id}:${Date.now()}`;
  let runId = "";
  const show = (live = true) =>
    set((s) => ({
      details: {
        ...s.details,
        [id]: { key, runId, text, live, statements: [...statements] },
      },
    }));
  const starts: DbRun = {
    id: "",
    scriptId: id,
    scriptName: script.name,
    status: "running",
    total: statements.length,
    done: 0,
    error: null,
    undoneFrom: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  const fail = (error: string) => {
    show(false);
    change(id, {
      lastRun: {
        ...starts,
        status: "failed",
        error,
        finishedAt: new Date().toISOString(),
      },
    });
  };

  const send = (confirmed: boolean) => {
    show();
    change(id, { lastRun: starts });
    set((s) => ({ showsResults: { ...s.showsResults, [id]: true } }));
    return requestHqServer(
      `/api/v1/databases${pathOf(script)}/run`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text, confirmed }),
      },
      useBolsterHqStore.getState().controlPlaneUrl,
    );
  };

  try {
    let res = await send(false);
    if (!res.ok) {
      const no = await res.json().catch(() => ({}));
      if (!no.requiresConfirmation) {
        fail(no.error || CANNOT);
        // Another computer of theirs may run it, and then that shows.
        return void (await refresh());
      }
      // While it asks, the page is as it was.
      change(id, { lastRun: before.lastRun });
      set((s) => ({
        details: before.detail
          ? { ...s.details, [id]: before.detail }
          : without(s.details, id),
        showsResults: {
          ...s.showsResults,
          [id]: Boolean(before.detail?.statements.some((st) => st.rows)),
        },
      }));
      if (!(await ask(aboutDeleting(script, no.lines ?? [])))) return;
      res = await send(true);
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: null }));
        return fail(error || CANNOT);
      }
    }
    // The server saved it with the run.
    if (now().text[id] === text)
      set((s) => ({ unsaved: without(s.unsaved, id) }));
    if (!res.body) throw new Error("The HQ server sent no answer");

    let waits: ReturnType<typeof setTimeout> | undefined;
    for await (const line of linesOf<Line>(res.body)) {
      if ("over" in line) {
        clearTimeout(waits);
        show(false);
        change(id, { lastRun: line.over });
        /* It may have made or dropped tables. And when HQ could not connect before, this
           says whether it can now. */
        const { tablesErrorById, loadTables } = useDatabases.getState();
        if (MAKES_TABLES.test(text) || tablesErrorById[script.databaseId])
          void loadTables(script.databaseId, true);
        return;
      }
      if ("run" in line) {
        statements = line.statements;
        runId = line.run.id;
        change(id, { lastRun: line.run });
      } else if ("begins" in line)
        statements[line.begins] = {
          ...statements[line.begins],
          status: "running",
        };
      else if ("ends" in line) {
        const { ends, ...statement } = line;
        statements[ends] = statement;
      } else continue;
      waits ??= setTimeout(() => {
        waits = undefined;
        show();
      }, SHOW_MS);
    }
    clearTimeout(waits);
    // The connection broke, and the run goes on without it.
    show(false);
    await refresh();
  } catch (err) {
    // It may have begun all the same, and then the server knows how it goes.
    const why = errorMessage(err);
    fail(why);
    await refresh().catch(() => {});
    if (scriptOf(id)?.lastRun?.id === before.lastRun?.id) fail(why);
  }
}

const aboutDeleting = ({ name }: DbScript, lines: number[]) => {
  const some = lines.slice(0, 12).join(", ");
  const where =
    lines.length === 1
      ? `Line ${some}`
      : `Lines ${some}${lines.length > 12 ? " and more" : ""}`;
  return {
    title: `Run “${name}”?`,
    text: [
      `${where} ${lines.length === 1 ? "drops or empties" : "drop or empty"} something, or ${lines.length === 1 ? "changes" : "change"} every row of a table.`,
      "HQ cannot bring that back.",
    ],
    confirm: "Run it",
    danger: true,
  };
};

/** Reads the scripts now and with every new connection, and saves what could not be. */
export function connectScripts() {
  const load = () => {
    void refresh().catch(() => {});
    for (const id of Object.keys(now().unsaved)) void saveScript(id);
  };
  load();
  const stop = onRealtime("connected", load);
  return () => {
    clearTimeout(asking);
    stop();
  };
}
