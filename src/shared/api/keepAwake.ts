import { invoke } from "@tauri-apps/api/core";

/** Tells the desktop shell whether an agent is working right now, so the computer does not
    fall asleep mid-turn. Older installed shells without this command ignore it quietly. */
export async function setKeepAwake(awake: boolean): Promise<void> {
  try {
    await invoke("set_keep_awake", { awake });
  } catch {
    // An older installed app or a browser test environment has no keep-awake command.
  }
}
