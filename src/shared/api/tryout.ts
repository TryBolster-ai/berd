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

/** Why it was not started. The message is a sentence for the person. The other two say which
    case it is, so that there is more to offer than to try again. */
export class NotStarted extends Error {
  /** Another change is being tried at this address, in this folder. */
  readonly otherFolder?: string;
  /** A program that HQ did not start answers at this address. */
  readonly takenUrl?: string;

  constructor(why: {
    message: string;
    otherFolder?: string | null;
    takenUrl?: string | null;
  }) {
    super(why.message);
    this.otherFolder = why.otherFolder ?? undefined;
    this.takenUrl = why.takenUrl ?? undefined;
  }
}

/** Starts it, or gives the one that already runs for this folder. Comes back before the
    address answers: ask `getTryout` until it is `running`. Fails with `NotStarted`. */
export async function startTryout(path: string): Promise<Tryout> {
  try {
    return await invoke<Tryout>("start_tryout", { path });
  } catch (error) {
    throw notStarted(error);
  }
}

/** An installed app from before it said which case it is gives a plain sentence. */
function notStarted(error: unknown): unknown {
  if (typeof error === "string") return new NotStarted({ message: error });
  return isWhy(error) ? new NotStarted(error) : error;
}

const isWhy = (
  error: unknown,
): error is ConstructorParameters<typeof NotStarted>[0] =>
  typeof error === "object" &&
  error !== null &&
  !(error instanceof Error) &&
  "message" in error &&
  typeof error.message === "string";

/** Null when none was started for this folder, or it was stopped with `stopTryout`. */
export async function getTryout(path: string): Promise<Tryout | null> {
  return invoke<Tryout | null>("get_tryout", { path });
}

/** Ends it and everything it started, and comes back when that is done. Do this before the
    folder is removed. Quitting the app does it too. */
export async function stopTryout(path: string): Promise<void> {
  return invoke("stop_tryout", { path });
}
