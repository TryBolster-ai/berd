/**
 * Work nobody waits for: schedules, and what other tools send.
 *
 * One at a time for each mod and in order, because two at once would each read
 * what the mod stored and then overwrite the other's change. What comes meanwhile
 * waits here. `add` says no when too much is waiting, so that whoever sent it can
 * be told before it is accepted. A burst used to be accepted and then thrown away,
 * and it counted as the mod failing.
 *
 * The line is in memory: what still waits when the server stops is lost.
 */
export function createJobs({ mayWait = 200 } = {}) {
  const lines = new Map();

  const work = async (modId, line) => {
    while (line.length > 0) {
      await line[0]().catch((err) => console.error("[mods]", err.message));
      line.shift();
    }
    lines.delete(modId);
  };

  return {
    /** Whether it was taken. `job` runs after everything added before it. */
    add(modId, job) {
      const line = lines.get(modId);
      if (!line) {
        const fresh = [job];
        lines.set(modId, fresh);
        void work(modId, fresh);
        return true;
      }
      if (line.length > mayWait) return false;
      line.push(job);
      return true;
    },
    async idle() {
      while (lines.size > 0) await new Promise((r) => setTimeout(r, 5));
    },
  };
}
