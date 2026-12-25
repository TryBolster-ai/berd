//! How HQ's screens update themselves, see services/hq_release.rs. They do the downloading,
//! because they know which HQ server this person uses. Everything they hand over is checked
//! there.

use crate::services::hq_release::{HqReleases, Offer};
use std::sync::Arc;
use tauri::ipc::{InvokeBody, Request};
use tauri::State;

type Releases<'a> = State<'a, Arc<HqReleases>>;

/// @param release `release-files.json` of HQ's server, as it is there
#[tauri::command(async)]
pub fn look_at_hq_release(
    releases: Releases<'_>,
    release: String,
    signature: String,
) -> Result<Offer, String> {
    releases.look_at(release, signature)
}

/// The body is the file.
#[tauri::command(async)]
pub fn add_hq_release_file(releases: Releases<'_>, request: Request<'_>) -> Result<(), String> {
    match request.body() {
        InvokeBody::Raw(data) => releases.add(data),
        // Where a window cannot hand over bytes, they come as a list of numbers.
        InvokeBody::Json(list) => {
            let data: Vec<u8> =
                serde_json::from_value(list.clone()).map_err(|error| error.to_string())?;
            releases.add(&data)
        }
    }
}

#[tauri::command(async)]
pub fn install_hq_release(releases: Releases<'_>) -> Result<(), String> {
    releases.install()
}

/// Until the screens say this, the app does not know that the release it runs works.
#[tauri::command(async)]
pub fn hq_release_came_up(releases: Releases<'_>) {
    releases.came_up();
}
