use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::git_changes_since::FileChange;
use crate::services::hq_workspace::{
    self, find_workspace_root_by_work_dir, HqFileLike, HqPullWorkspaceResult,
    HqWorkspaceSendPayload, PrepareWorkspaceInput, PreparedHqWorkspace, PullLatestWorkspaceInput,
};

fn workspaces_root(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("bolster-hq-data"))
        .join("hq-workspaces")
}

fn cache_root(app: &AppHandle) -> PathBuf {
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("bolster-hq-cache"))
        .join("hq-repo-tarballs")
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn hq_prepare_workspace(
    app: AppHandle,
    change_id: String,
    server_url: String,
    auth_token: String,
    repo: String,
    branch: String,
    base_branch: String,
    is_pushed: bool,
) -> Result<PreparedHqWorkspace, String> {
    let app_for_events = app.clone();
    let id_for_events = change_id.clone();
    let on_progress: hq_workspace::ProgressReporter = std::sync::Arc::new(move |detail: &str| {
        let _ = app_for_events.emit(
            "hq-workspace-progress",
            serde_json::json!({
                "changeId": id_for_events,
                "detail": detail,
            }),
        );
    });
    hq_workspace::prepare_workspace(PrepareWorkspaceInput {
        workspaces_root: workspaces_root(&app),
        cache_root: cache_root(&app),
        change_id,
        server_url,
        auth_token,
        repo,
        branch,
        base_branch,
        is_pushed,
        on_progress: Some(on_progress),
    })
    .await
}

#[tauri::command]
pub fn is_hq_managed_workspace(path: String) -> bool {
    find_workspace_root_by_work_dir(Path::new(&path)).is_some()
}

#[tauri::command]
pub async fn hq_workspace_changes(
    path: String,
    against_sent: Option<bool>,
) -> Result<Vec<FileChange>, String> {
    let against_sent = against_sent.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        hq_workspace::workspace_changes_for_work_dir(Path::new(&path), against_sent)
    })
    .await
    .map_err(|e| format!("Could not inspect workspace changes: {e}"))?
}

#[tauri::command]
pub async fn hq_workspace_changes_like(
    path: String,
    like: String,
) -> Result<Vec<HqFileLike>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        hq_workspace::workspace_changes_like_for_work_dir(Path::new(&path), &like)
    })
    .await
    .map_err(|e| format!("Could not inspect workspace files: {e}"))?
}

#[tauri::command]
pub async fn hq_collect_workspace_send(path: String) -> Result<HqWorkspaceSendPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        hq_workspace::collect_workspace_send(Path::new(&path))
    })
    .await
    .map_err(|e| format!("Could not prepare files to send: {e}"))?
}

#[tauri::command]
pub async fn hq_mark_workspace_sent(
    app: AppHandle,
    path: String,
    branch: String,
    sha: String,
) -> Result<(), String> {
    let path_for_work = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        hq_workspace::mark_workspace_sent(Path::new(&path_for_work), &sha)
    })
    .await
    .map_err(|e| format!("Could not update sent workspace state: {e}"))??;

    let _ = app.emit(
        "berd:git-state-changed",
        serde_json::json!({
            "operation": "send_branch",
            "path": path,
            "affectedPaths": [],
            "branch": branch,
        }),
    );
    Ok(())
}

#[tauri::command]
pub async fn hq_pull_latest_workspace(
    app: AppHandle,
    change_id: String,
    path: String,
    server_url: String,
    auth_token: String,
) -> Result<HqPullWorkspaceResult, String> {
    let app_for_events = app.clone();
    let id_for_events = change_id.clone();
    let on_progress: hq_workspace::ProgressReporter = std::sync::Arc::new(move |detail: &str| {
        let _ = app_for_events.emit(
            "hq-workspace-progress",
            serde_json::json!({
                "changeId": id_for_events,
                "detail": detail,
            }),
        );
    });
    let result = hq_workspace::pull_latest_workspace(PullLatestWorkspaceInput {
        cache_root: cache_root(&app),
        work_dir: PathBuf::from(&path),
        change_id,
        server_url,
        auth_token,
        on_progress: Some(on_progress),
    })
    .await?;

    if result.updated {
        let _ = app.emit(
            "berd:git-state-changed",
            serde_json::json!({
                "operation": "pull_latest",
                "path": path,
                "affectedPaths": [],
                "branch": serde_json::Value::Null,
            }),
        );
    }
    Ok(result)
}

#[tauri::command]
pub async fn hq_remove_workspace(
    app: AppHandle,
    change_id: String,
    folder: Option<String>,
) -> Result<(), String> {
    let root = workspaces_root(&app);
    tauri::async_runtime::spawn_blocking(move || {
        hq_workspace::remove_workspace(&root, &change_id)?;
        if let Some(folder_path) = folder {
            if let Some(ws_root) = find_workspace_root_by_work_dir(Path::new(&folder_path)) {
                if ws_root.exists() {
                    let _ = std::fs::remove_dir_all(ws_root);
                }
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Could not remove workspace: {e}"))?
}
