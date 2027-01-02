import { runStatements } from "./run.mjs";

/** How often a run says that it still goes on, and writes down how far it is for a page that
    was opened later. Proxies close what is quiet for a minute. */
const BEAT_MS = 3_000;
/** Of a statement that finds more rows, only the first ones are sent. Someone may want to
    copy them all, so it is far more than a screen shows. */
const SENT_ROWS = 10_000;

/**
 * Runs scripts, and tells how each statement goes while it does.
 *
 * A run goes on when the page that began it is closed: a change to a database that stops
 * halfway is worse than one that nobody watches. How it went is written down, so the page
 * can say it later.
 */
export function createScriptRuns({ scripts, secrets }) {
  let closing = false;
  const going = new Set();

  async function follow({ db, statements, run, tell }) {
    const all = statements.map(({ from, to, line }) => ({
      from,
      to,
      line,
      status: "waiting",
    }));
    let done = 0;
    tell({ run, statements: all });
    const beat = setInterval(() => {
      tell({ waiting: true });
      void scripts.keep(run, done, all).catch(() => {});
    }, BEAT_MS);

    let end;
    try {
      const { status, at, undoneFrom } = await runStatements(
        db,
        await secrets.read(db),
        statements,
        {
          mayGoOn: () => !closing,
          onBegin: (i) => {
            all[i].status = "running";
            tell({ begins: i });
          },
          onEnd: (i, { rows, columns, error, ...how }) => {
            const table = columns?.length > 0;
            Object.assign(all[i], {
              status: error ? "failed" : "done",
              ...how,
              ...(error ? { error } : {}),
              ...(table ? { rowCount: rows.length } : {}),
            });
            if (!error) done++;
            tell({
              ends: i,
              ...all[i],
              ...(table ? { columns, rows: rows.slice(0, SENT_ROWS) } : {}),
            });
          },
        },
      );
      end = {
        status,
        undoneFrom,
        error:
          status === "failed"
            ? all[at].error
            : status === "stopped"
              ? `HQ was updated during this run, so it stopped before line ${all[at].line}.`
              : null,
      };
    } catch (err) {
      // It did not get to the first statement.
      const why = err?.message || err?.code || "no answer";
      end = {
        status: "failed",
        error: `HQ could not connect to this database: ${why}`,
      };
    } finally {
      clearInterval(beat);
    }
    tell({ over: await scripts.finish(run, { ...end, done, all }) });
  }

  return {
    /** Begins a run, or gives null when the script already runs. Gives what follows it,
        for `write` to send on. */
    async begin({ db, script, personId, statements }) {
      const run = await scripts.begin({ script, personId, statements });
      if (!run) return null;
      return (write) => {
        const tell = (line) => {
          try {
            write(line);
          } catch {
            // Nobody listens any more.
          }
        };
        const it = follow({ db, statements, run, tell }).finally(() =>
          going.delete(it),
        );
        going.add(it);
        return it;
      };
    },

    /** Before the server ends: lets each run finish the statement it is at, and no more.
        What is left then is written down, and not guessed at later. */
    async stop() {
      closing = true;
      await Promise.allSettled(going);
    },
  };
}
