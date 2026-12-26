use tauri::State;

use crate::services::keep_awake::KeepAwake;

/// Holds the computer awake while an agent is working on it, and lets it sleep again when
/// every agent here is idle or waiting for the person.
#[tauri::command]
pub fn set_keep_awake(state: State<'_, KeepAwake>, awake: bool) -> Result<(), String> {
    state.set(awake)
}
