/**
 * Work nobody waits for: schedules, and what other tools send.
 *
 * One at a time for each mod, or product manager, and in order, because two at once would each read
 * what the mod stored and then overwrite the other's change. What comes meanwhile
 * waits here. `add` says no when too much is waiting, so that whoever sent it can
 * be told before it is accepted. A burst used to be accepted and then thrown away,
 * and it counted as the mod failing.
 *
 * The line is in memory, so it has a limit on what it holds as well. What still waits
 * when the server stops is lost.
 */
export function createJobs({
  mayWait = 200,
  maySize = 10_000_000,
  name = "mods",
} = {}) {
  const lines = new Map();

  const work = async (modId, line) => {
    while (line.length > 0) {
      await line[0]
        .job()
        .catch((err) => console.error(`[${name}]`, err.message));
      line.shift();
    }
    lines.delete(modId);
  };

  return {
    /** Whether it was taken. `job` runs after everything added before it. `size` is
        how many characters it holds on to. */
    add(modId, job, size = 0) {
      const line = lines.get(modId);
      if (!line) {
        const fresh = [{ job, size }];
        lines.set(modId, fresh);
        void work(modId, fresh);
        return true;
      }
      const held = line.reduce((sum, waiting) => sum + waiting.size, 0);
      if (line.length > mayWait || held + size > maySize) return false;
      line.push({ job, size });
      return true;
    },
    async idle() {
      while (lines.size > 0) await new Promise((r) => setTimeout(r, 5));
    },
  };
}
