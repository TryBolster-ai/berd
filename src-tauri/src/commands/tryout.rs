//! How HQ's screens try a change out on this computer, see services/tryout.rs. They name a
//! folder and nothing else: what is started is what the project in it says.

use crate::services::path_env::home_env_vars_with_extended_path_and_prepended_dirs;
use crate::services::tryout::{NotStarted, Tryout, Tryouts};
use std::sync::Arc;
use tauri::State;

type AllTryouts<'a> = State<'a, Arc<Tryouts>>;

#[tauri::command(async)]
pub fn has_tryout(path: String) -> bool {
    Tryouts::is_offered(&path)
}

#[tauri::command]
pub async fn start_tryout(tryouts: AllTryouts<'_>, path: String) -> Result<Tryout, NotStarted> {
    tryouts
        .start(&path, || {
            home_env_vars_with_extended_path_and_prepended_dirs(&[])
        })
        .await
}

#[tauri::command(async)]
pub fn get_tryout(tryouts: AllTryouts<'_>, path: String) -> Option<Tryout> {
    tryouts.get(&path)
}

#[tauri::command]
pub async fn stop_tryout(tryouts: AllTryouts<'_>, path: String) -> Result<(), String> {
    tryouts.stop(&path).await
}
