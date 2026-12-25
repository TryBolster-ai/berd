import { invoke } from "@tauri-apps/api/core";

/** A change that is being tried out on this computer. What is started is what the project in
    the folder says in `.bolster/try.json`. It can not be chosen here. */
export interface Tryout {
  url: string;
  /** `running` once the address answers, `stopped` when it ended by itself. */
  state: "starting" | "running" | "stopped";
  /** The end of what it printed, at most 64 KB. */
  log: string;
}

/** Whether the project in this folder says how it is tried. */
export async function hasTryout(path: string): Promise<boolean> {
  return invoke<boolean>("has_tryout", { path });
}

/** Starts it, or gives the one that already runs for this folder. Comes back before the
    address answers: ask `getTryout` until it is `running`. An error is a sentence for the
    person, also when another program or another change has the address. */
export async function startTryout(path: string): Promise<Tryout> {
  return invoke<Tryout>("start_tryout", { path });
}

/** Null when none was started for this folder, or it was stopped with `stopTryout`. */
export async function getTryout(path: string): Promise<Tryout | null> {
  return invoke<Tryout | null>("get_tryout", { path });
}

/** Ends it and everything it started, and comes back when that is done. Do this before the
    folder is removed. Quitting the app does it too. */
export async function stopTryout(path: string): Promise<void> {
  return invoke("stop_tryout", { path });
}
