const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CADENCE_MS = { "15m": 15 * MINUTE, hourly: HOUR, "6h": 6 * HOUR };

/**
 * Reads the ad accounts of every hub once an hour, and runs the rules as often as its owner
 * chose. It looks every minute what is due. Two servers run side by side while a release
 * goes out, and `takeTurn` lets only one of them do each thing.
 *
 * A paused hub is left alone. One that fails is logged and does not stop the others.
 */
export function createScheduler({ store, accounts, approvals }) {
  let isRunning = false;
  let timer = null;

  const lookAfter = async (hub) => {
    if (hub.accounts.length && (await store.takeTurn(hub.id, "sync", HOUR)))
      await accounts.sync(hub, "system");
    const every = CADENCE_MS[hub.commissionConfig.optimizerCadence];
    if (every && (await store.takeTurn(hub.id, "rules", every)))
      await approvals.runRules(hub.id);
  };

  const tick = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      for (const hub of await store.all())
        if (hub.status === "active" && !hub.sample)
          await lookAfter(hub).catch((err) =>
            console.error("[marketing]", err.message),
          );
    } catch (err) {
      console.error("[marketing]", err.message);
    } finally {
      isRunning = false;
    }
  };

  return {
    tick,
    start() {
      timer = setInterval(() => void tick(), MINUTE);
      timer.unref();
    },
    stop: () => clearInterval(timer),
  };
}
