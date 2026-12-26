//! Built-in zero-Git workspace manager for coding inside Bolster HQ.
//!
//! Lets any teammate — including non-coders on a Mac without `git`, SSH keys, or a local
//! repository clone — start coding, previewing, diffing, and sending pull requests directly
//! through Bolster HQ's company-wide GitHub connection.

use base64::Engine;
use flate2::read::GzDecoder;
use ignore::WalkBuilder;
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use crate::commands::git_changes_since::FileChange;
use crate::services::atomic_file::write_sibling_then_replace;

const MAX_PATCH_BYTES: usize = 200 * 1024;
const MAX_TOTAL_PATCH_BYTES: usize = 20 * 1024 * 1024;
const MAX_TEXT_DIFF_BYTES: u64 = 4 * 1024 * 1024;
const MAX_SEND_FILE_BYTES: u64 = 25 * 1024 * 1024;
const BINARY_SNIFF_BYTES: usize = 8192;
const MAX_CACHED_TARBALLS: usize = 6;
/// LCS matrix cell cap (`old_lines * new_lines`) before falling back to a compact replacement
/// hunk so very large generated text files diff in milliseconds.
const MAX_LCS_CELLS: usize = 4_000_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HqWorkspaceMeta {
    pub repo: String,
    pub branch: String,
    pub base_branch: String,
    pub base_sha: String,
    pub parent_sha: String,
    pub sent_sha: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedHqWorkspace {
    pub folder: String,
    pub base_sha: String,
    pub parent_sha: String,
    pub sent_sha: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HqFileLike {
    pub path: String,
    pub added: u32,
    pub removed: u32,
    pub is_deleted: bool,
    pub patch: String,
    pub id: String,
    pub is_untracked: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HqSendFile {
    pub path: String,
    pub action: &'static str,
    pub encoding: &'static str,
    pub content: String,
    pub executable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HqWorkspaceSendPayload {
    pub base_sha: String,
    pub parent_sha: String,
    pub files: Vec<HqSendFile>,
}

pub struct PrepareWorkspaceInput {
    pub workspaces_root: PathBuf,
    pub cache_root: PathBuf,
    pub change_id: String,
    pub server_url: String,
    pub auth_token: String,
    pub repo: String,
    pub branch: String,
    pub base_branch: String,
    pub is_pushed: bool,
}

fn safe_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 120 {
        return Err("Invalid change identifier".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!("Invalid change identifier: {trimmed}"));
    }
    Ok(trimmed.to_string())
}

pub fn workspace_root_for(workspaces_root: &Path, change_id: &str) -> Result<PathBuf, String> {
    Ok(workspaces_root.join(safe_id(change_id)?))
}

pub fn find_workspace_root_by_work_dir(work_dir: &Path) -> Option<PathBuf> {
    if work_dir.file_name().and_then(|n| n.to_str()) != Some("work") {
        return None;
    }
    let root = work_dir.parent()?;
    if root.join("meta.json").is_file() && root.join("base").is_dir() {
        Some(root.to_path_buf())
    } else {
        None
    }
}

fn read_meta(root: &Path) -> Result<HqWorkspaceMeta, String> {
    let bytes = fs::read(root.join("meta.json"))
        .map_err(|e| format!("Could not read workspace metadata: {e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Invalid workspace metadata: {e}"))
}

fn write_meta(root: &Path, meta: &HqWorkspaceMeta) -> Result<(), String> {
    let encoded = serde_json::to_vec_pretty(meta)
        .map_err(|e| format!("Could not encode workspace metadata: {e}"))?;
    write_sibling_then_replace(&root.join("meta.json"), |file| file.write_all(&encoded))
        .map_err(|e| format!("Could not save workspace metadata: {e}"))
}

struct ArchiveHeaders {
    sha: String,
    branch_sha: String,
    tarball_path: PathBuf,
}

async fn download_archive_to_cache(
    cache_root: &Path,
    server_url: &str,
    auth_token: &str,
    change_id: &str,
    which_ref: &str,
) -> Result<ArchiveHeaders, String> {
    fs::create_dir_all(cache_root)
        .map_err(|e| format!("Could not create archive cache folder: {e}"))?;

    let url = format!(
        "{}/api/v1/products/changes/{}/code/archive?ref={}",
        server_url.trim_end_matches('/'),
        change_id,
        which_ref
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("Could not start HTTP client: {e}"))?;

    let mut req = client.get(&url);
    if !auth_token.trim().is_empty() {
        req = req.bearer_auth(auth_token.trim());
    }
    let res = req
        .send()
        .await
        .map_err(|e| format!("Could not download repository code from Bolster HQ: {e}"))?;

    if !res.status().is_success() {
        let status = res.status();
        let detail = res.text().await.unwrap_or_default();
        let msg = serde_json::from_str::<serde_json::Value>(&detail)
            .ok()
            .and_then(|v| v.get("error")?.as_str().map(str::to_string))
            .unwrap_or_else(|| format!("Bolster HQ answered {status}"));
        return Err(msg);
    }

    let header_str = |name: &str| {
        res.headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .trim()
            .to_string()
    };
    let sha = header_str("x-hq-sha");
    let branch_sha = header_str("x-hq-branch-sha");
    if sha.is_empty() || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Bolster HQ returned an archive without a valid commit hash".to_string());
    }

    let cached_tarball = cache_root.join(format!("{sha}.tar.gz"));
    if cached_tarball.is_file() {
        return Ok(ArchiveHeaders {
            sha,
            branch_sha,
            tarball_path: cached_tarball,
        });
    }

    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("Archive download was interrupted: {e}"))?;
    let cached_clone = cached_tarball.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        write_sibling_then_replace(&cached_clone, |file| file.write_all(&bytes))
            .map_err(|e| format!("Could not cache repository archive: {e}"))
    })
    .await
    .map_err(|e| format!("Archive write task failed: {e}"))??;

    let cache_for_prune = cache_root.to_path_buf();
    let _ = tokio::task::spawn_blocking(move || prune_tarball_cache(&cache_for_prune)).await;

    Ok(ArchiveHeaders {
        sha,
        branch_sha,
        tarball_path: cached_tarball,
    })
}

fn prune_tarball_cache(cache_root: &Path) {
    let Ok(entries) = fs::read_dir(cache_root) else {
        return;
    };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|entry| {
            let path = entry.path();
            if !path.to_string_lossy().ends_with(".tar.gz") {
                return None;
            }
            let modified = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::UNIX_EPOCH);
            Some((modified, path))
        })
        .collect();
    if files.len() <= MAX_CACHED_TARBALLS {
        return;
    }
    files.sort_by_key(|(modified, _)| *modified);
    for (_, old_path) in files.iter().take(files.len() - MAX_CACHED_TARBALLS) {
        let _ = fs::remove_file(old_path);
    }
}

pub fn extract_github_tarball(tarball_path: &Path, destination: &Path) -> Result<(), String> {
    if destination.exists() {
        fs::remove_dir_all(destination)
            .map_err(|e| format!("Could not reset workspace folder: {e}"))?;
    }
    fs::create_dir_all(destination)
        .map_err(|e| format!("Could not create workspace folder: {e}"))?;

    let file =
        File::open(tarball_path).map_err(|e| format!("Could not open downloaded archive: {e}"))?;
    let decoder = GzDecoder::new(file);
    let mut archive = tar::Archive::new(decoder);

    for entry_result in archive
        .entries()
        .map_err(|e| format!("Could not read archive entries: {e}"))?
    {
        let mut entry =
            entry_result.map_err(|e| format!("Corrupt entry in repository archive: {e}"))?;
        let entry_type = entry.header().entry_type();
        if entry_type.is_pax_global_extensions() || entry_type.is_pax_local_extensions() {
            continue;
        }
        let raw_path = entry
            .path()
            .map_err(|e| format!("Invalid path in archive: {e}"))?
            .into_owned();

        // Strip GitHub's top-level `<owner>-<repo>-<sha>/` folder and reject traversal.
        let mut rel = PathBuf::new();
        for component in raw_path.components().skip(1) {
            match component {
                Component::Normal(part) => rel.push(part),
                Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err("Archive contained an unsafe relative path".to_string());
                }
            }
        }
        if rel.as_os_str().is_empty() {
            continue;
        }
        if rel.components().next() == Some(Component::Normal(std::ffi::OsStr::new(".git"))) {
            continue;
        }

        let target = destination.join(&rel);
        if entry_type.is_dir() {
            fs::create_dir_all(&target)
                .map_err(|e| format!("Could not create folder {}: {e}", rel.display()))?;
            continue;
        }
        if !entry_type.is_file() {
            // Skip symlinks and special device entries so no path can escape the workspace.
            continue;
        }

        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create parent folder: {e}"))?;
        }
        let mode = entry.header().mode().unwrap_or(0o644);
        let mut out =
            File::create(&target).map_err(|e| format!("Could not write {}: {e}", rel.display()))?;
        io::copy(&mut entry, &mut out)
            .map_err(|e| format!("Could not unpack {}: {e}", rel.display()))?;
        set_executable_bit(&target, mode & 0o111 != 0);
    }
    Ok(())
}

fn copy_tree(src: &Path, dst: &Path) -> Result<(), String> {
    if dst.exists() {
        fs::remove_dir_all(dst).map_err(|e| format!("Could not clear target tree: {e}"))?;
    }
    fs::create_dir_all(dst).map_err(|e| format!("Could not create target tree: {e}"))?;
    copy_dir_recursive(src, dst)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    for entry_res in fs::read_dir(src).map_err(|e| format!("Could not read folder: {e}"))? {
        let entry = entry_res.map_err(|e| format!("Could not read directory entry: {e}"))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Could not inspect file type: {e}"))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if file_type.is_dir() {
            fs::create_dir_all(&to).map_err(|e| format!("Could not create folder: {e}"))?;
            copy_dir_recursive(&from, &to)?;
        } else if file_type.is_file() {
            fs::copy(&from, &to).map_err(|e| format!("Could not copy file: {e}"))?;
            set_executable_bit(&to, is_executable(&from));
        }
    }
    Ok(())
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path)
        .map(|m| m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(_path: &Path) -> bool {
    false
}

#[cfg(unix)]
fn set_executable_bit(path: &Path, executable: bool) {
    use std::os::unix::fs::PermissionsExt;
    let mode = if executable { 0o755 } else { 0o644 };
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode));
}

#[cfg(not(unix))]
fn set_executable_bit(_path: &Path, _executable: bool) {}

pub async fn prepare_workspace(
    input: PrepareWorkspaceInput,
) -> Result<PreparedHqWorkspace, String> {
    let root = workspace_root_for(&input.workspaces_root, &input.change_id)?;
    let work_dir = root.join("work");
    if work_dir.is_dir() && root.join("meta.json").is_file() && root.join("base").is_dir() {
        let meta = read_meta(&root)?;
        return Ok(PreparedHqWorkspace {
            folder: work_dir.to_string_lossy().into_owned(),
            base_sha: meta.base_sha,
            parent_sha: meta.parent_sha,
            sent_sha: meta.sent_sha,
        });
    }

    let base_archive = download_archive_to_cache(
        &input.cache_root,
        &input.server_url,
        &input.auth_token,
        &input.change_id,
        "base",
    )
    .await?;

    let branch_archive = if input.is_pushed
        && !base_archive.branch_sha.is_empty()
        && base_archive.branch_sha != base_archive.sha
    {
        Some(
            download_archive_to_cache(
                &input.cache_root,
                &input.server_url,
                &input.auth_token,
                &input.change_id,
                "branch",
            )
            .await?,
        )
    } else {
        None
    };

    let repo = input.repo;
    let branch = input.branch;
    let base_branch = input.base_branch;
    let is_pushed = input.is_pushed;

    tokio::task::spawn_blocking(move || -> Result<PreparedHqWorkspace, String> {
        fs::create_dir_all(&root).map_err(|e| format!("Could not create workspace root: {e}"))?;
        let base_dir = root.join("base");
        let parent_dir = root.join("parent");
        let work_dir = root.join("work");

        extract_github_tarball(&base_archive.tarball_path, &base_dir)?;
        let (parent_sha, sent_sha) = if let Some(branch_arc) = branch_archive {
            extract_github_tarball(&branch_arc.tarball_path, &parent_dir)?;
            copy_tree(&parent_dir, &work_dir)?;
            (branch_arc.sha.clone(), Some(branch_arc.sha))
        } else {
            copy_tree(&base_dir, &parent_dir)?;
            copy_tree(&base_dir, &work_dir)?;
            let sent = if is_pushed && !base_archive.branch_sha.is_empty() {
                Some(base_archive.branch_sha)
            } else {
                None
            };
            (base_archive.sha.clone(), sent)
        };

        let meta = HqWorkspaceMeta {
            repo,
            branch,
            base_branch,
            base_sha: base_archive.sha.clone(),
            parent_sha: parent_sha.clone(),
            sent_sha: sent_sha.clone(),
        };
        write_meta(&root, &meta)?;

        Ok(PreparedHqWorkspace {
            folder: work_dir.to_string_lossy().into_owned(),
            base_sha: base_archive.sha,
            parent_sha,
            sent_sha,
        })
    })
    .await
    .map_err(|e| format!("Workspace extraction failed: {e}"))?
}

fn collect_tracked_files(
    dir: &Path,
    honor_gitignore: bool,
) -> Result<BTreeMap<String, PathBuf>, String> {
    let mut map = BTreeMap::new();
    if !dir.is_dir() {
        return Ok(map);
    }
    let mut builder = WalkBuilder::new(dir);
    builder
        .hidden(false)
        .git_ignore(honor_gitignore)
        .git_global(false)
        .git_exclude(false)
        .require_git(false)
        .follow_links(false)
        .filter_entry(move |entry| {
            let name = entry.file_name().to_str().unwrap_or("");
            if name == ".git" {
                return false;
            }
            if !honor_gitignore
                && entry.file_type().is_some_and(|ft| ft.is_dir())
                && matches!(name, "node_modules" | "target")
            {
                return false;
            }
            true
        });

    for result in builder.build() {
        let Ok(entry) = result else { continue };
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        let Ok(rel) = entry.path().strip_prefix(dir) else {
            continue;
        };
        let normalized = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");
        if !normalized.is_empty() {
            map.insert(normalized, entry.into_path());
        }
    }
    Ok(map)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

fn is_binary_bytes(bytes: &[u8]) -> bool {
    let end = bytes.len().min(BINARY_SNIFF_BYTES);
    bytes[..end].contains(&0)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum DiffOp {
    Equal,
    Delete,
    Insert,
}

fn split_lines(text: &str) -> Vec<&str> {
    if text.is_empty() {
        return Vec::new();
    }
    let mut lines: Vec<&str> = text.split('\n').collect();
    if text.ends_with('\n') {
        lines.pop();
    }
    lines
}

/// Pure-Rust unified diff (`@@ -a,b +c,d @@` with up to 3 lines of context) matching
/// GitHub's `patch` field format.
pub fn unified_diff_patch(before: &str, after: &str) -> (u32, u32, String) {
    let old = split_lines(before);
    let new = split_lines(after);
    if old == new {
        return (0, 0, String::new());
    }

    // Trim shared prefix & suffix first so typical edits in large files have tiny LCS tables.
    let mut prefix = 0;
    while prefix < old.len() && prefix < new.len() && old[prefix] == new[prefix] {
        prefix += 1;
    }
    let mut suffix = 0;
    while suffix < (old.len() - prefix)
        && suffix < (new.len() - prefix)
        && old[old.len() - 1 - suffix] == new[new.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let old_mid = &old[prefix..old.len() - suffix];
    let new_mid = &new[prefix..new.len() - suffix];

    let mut ops: Vec<(DiffOp, usize, usize)> = Vec::with_capacity(old.len() + new.len());
    for i in 0..prefix {
        ops.push((DiffOp::Equal, i, i));
    }

    if old_mid.len().saturating_mul(new_mid.len()) <= MAX_LCS_CELLS {
        let m = old_mid.len();
        let n = new_mid.len();
        let width = n + 1;
        let mut dp = vec![0u32; (m + 1) * width];
        for i in (0..m).rev() {
            for j in (0..n).rev() {
                dp[i * width + j] = if old_mid[i] == new_mid[j] {
                    dp[(i + 1) * width + j + 1] + 1
                } else {
                    dp[(i + 1) * width + j].max(dp[i * width + j + 1])
                };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < m && j < n {
            if old_mid[i] == new_mid[j] {
                ops.push((DiffOp::Equal, prefix + i, prefix + j));
                i += 1;
                j += 1;
            } else if dp[(i + 1) * width + j] >= dp[i * width + j + 1] {
                ops.push((DiffOp::Delete, prefix + i, prefix + j));
                i += 1;
            } else {
                ops.push((DiffOp::Insert, prefix + i, prefix + j));
                j += 1;
            }
        }
        while i < m {
            ops.push((DiffOp::Delete, prefix + i, prefix + n));
            i += 1;
        }
        while j < n {
            ops.push((DiffOp::Insert, prefix + m, prefix + j));
            j += 1;
        }
    } else {
        for (idx, _) in old_mid.iter().enumerate() {
            ops.push((DiffOp::Delete, prefix + idx, prefix));
        }
        for (idx, _) in new_mid.iter().enumerate() {
            ops.push((DiffOp::Insert, prefix + old_mid.len(), prefix + idx));
        }
    }

    let old_tail_start = old.len() - suffix;
    let new_tail_start = new.len() - suffix;
    for k in 0..suffix {
        ops.push((DiffOp::Equal, old_tail_start + k, new_tail_start + k));
    }

    let added = ops
        .iter()
        .filter(|(op, _, _)| *op == DiffOp::Insert)
        .count() as u32;
    let removed = ops
        .iter()
        .filter(|(op, _, _)| *op == DiffOp::Delete)
        .count() as u32;

    // Group non-Equal runs into unified hunks with 3 lines of surrounding context.
    const CTX: usize = 3;
    let change_indices: Vec<usize> = ops
        .iter()
        .enumerate()
        .filter_map(|(idx, (op, _, _))| (*op != DiffOp::Equal).then_some(idx))
        .collect();
    if change_indices.is_empty() {
        return (0, 0, String::new());
    }

    let mut hunks: Vec<(usize, usize)> = Vec::new();
    let mut start = change_indices[0].saturating_sub(CTX);
    let mut end = (change_indices[0] + CTX + 1).min(ops.len());
    for &idx in &change_indices[1..] {
        let next_start = idx.saturating_sub(CTX);
        let next_end = (idx + CTX + 1).min(ops.len());
        if next_start <= end {
            end = next_end;
        } else {
            hunks.push((start, end));
            start = next_start;
            end = next_end;
        }
    }
    hunks.push((start, end));

    let mut patch = String::new();
    for (h_idx, (h_start, h_end)) in hunks.into_iter().enumerate() {
        if h_idx > 0 {
            patch.push('\n');
        }
        let slice = &ops[h_start..h_end];
        let mut old_count = 0usize;
        let mut new_count = 0usize;
        let mut first_old: Option<usize> = None;
        let mut first_new: Option<usize> = None;
        for &(op, oi, ni) in slice {
            match op {
                DiffOp::Equal => {
                    first_old.get_or_insert(oi + 1);
                    first_new.get_or_insert(ni + 1);
                    old_count += 1;
                    new_count += 1;
                }
                DiffOp::Delete => {
                    first_old.get_or_insert(oi + 1);
                    first_new.get_or_insert(ni + 1);
                    old_count += 1;
                }
                DiffOp::Insert => {
                    first_old.get_or_insert(oi + 1);
                    first_new.get_or_insert(ni + 1);
                    new_count += 1;
                }
            }
        }
        let old_start = if old_count == 0 {
            0
        } else {
            first_old.unwrap_or(1)
        };
        let new_start = if new_count == 0 {
            0
        } else {
            first_new.unwrap_or(1)
        };
        patch.push_str(&format!(
            "@@ -{old_start},{old_count} +{new_start},{new_count} @@"
        ));
        for &(op, oi, ni) in slice {
            patch.push('\n');
            match op {
                DiffOp::Equal => {
                    patch.push(' ');
                    patch.push_str(old[oi]);
                }
                DiffOp::Delete => {
                    patch.push('-');
                    patch.push_str(old[oi]);
                }
                DiffOp::Insert => {
                    patch.push('+');
                    patch.push_str(new[ni]);
                }
            }
        }
        if patch.len() > MAX_PATCH_BYTES {
            return (added, removed, String::new());
        }
    }

    (added, removed, patch)
}

fn diff_two_trees(
    against_dir: &Path,
    work_dir: &Path,
    honor_gitignore: bool,
    filter: Option<&Regex>,
) -> Result<Vec<(FileChange, bool)>, String> {
    let before_files = collect_tracked_files(against_dir, true)?;
    let after_files = collect_tracked_files(work_dir, honor_gitignore)?;
    let tracked_after = if honor_gitignore {
        None
    } else {
        Some(collect_tracked_files(work_dir, true)?)
    };

    let all_paths: BTreeSet<&String> = before_files.keys().chain(after_files.keys()).collect();
    let mut results = Vec::new();
    let mut total_patch_bytes = 0usize;

    for rel in all_paths {
        if let Some(re) = filter {
            if !re.is_match(rel) {
                continue;
            }
        }
        let before_path = before_files.get(rel);
        let after_path = after_files.get(rel);
        let is_untracked = tracked_after
            .as_ref()
            .is_some_and(|tracked| !tracked.contains_key(rel) && !before_files.contains_key(rel));

        match (before_path, after_path) {
            (Some(bp), None) => {
                let before_len = fs::metadata(bp).map(|m| m.len()).unwrap_or(0);
                let (removed, patch) = if before_len <= MAX_TEXT_DIFF_BYTES {
                    let bytes = fs::read(bp).unwrap_or_default();
                    if !is_binary_bytes(&bytes) {
                        if let Ok(text) = std::str::from_utf8(&bytes) {
                            let (_, rem, p) = unified_diff_patch(text, "");
                            (rem, p)
                        } else {
                            (0, String::new())
                        }
                    } else {
                        (0, String::new())
                    }
                } else {
                    (0, String::new())
                };
                let kept_patch = if total_patch_bytes + patch.len() <= MAX_TOTAL_PATCH_BYTES {
                    total_patch_bytes += patch.len();
                    patch
                } else {
                    String::new()
                };
                results.push((
                    FileChange {
                        path: rel.clone(),
                        added: 0,
                        removed,
                        is_deleted: true,
                        patch: kept_patch,
                        id: String::new(),
                    },
                    is_untracked,
                ));
            }
            (None, Some(ap)) => {
                let after_len = fs::metadata(ap).map(|m| m.len()).unwrap_or(0);
                let (added, patch, id) = if after_len <= MAX_TEXT_DIFF_BYTES {
                    let bytes = fs::read(ap).unwrap_or_default();
                    let hash = sha256_hex(&bytes);
                    if !is_binary_bytes(&bytes) {
                        if let Ok(text) = std::str::from_utf8(&bytes) {
                            let (add, _, p) = unified_diff_patch("", text);
                            (add, p, hash)
                        } else {
                            (0, String::new(), hash)
                        }
                    } else {
                        (0, String::new(), hash)
                    }
                } else {
                    (0, String::new(), format!("size:{after_len}"))
                };
                let kept_patch = if total_patch_bytes + patch.len() <= MAX_TOTAL_PATCH_BYTES {
                    total_patch_bytes += patch.len();
                    patch
                } else {
                    String::new()
                };
                results.push((
                    FileChange {
                        path: rel.clone(),
                        added,
                        removed: 0,
                        is_deleted: false,
                        patch: kept_patch,
                        id,
                    },
                    is_untracked,
                ));
            }
            (Some(bp), Some(ap)) => {
                let b_meta = fs::metadata(bp).ok();
                let a_meta = fs::metadata(ap).ok();
                let b_exec = is_executable(bp);
                let a_exec = is_executable(ap);
                let b_len = b_meta.map(|m| m.len()).unwrap_or(0);
                let a_len = a_meta.map(|m| m.len()).unwrap_or(0);

                if b_len > MAX_TEXT_DIFF_BYTES || a_len > MAX_TEXT_DIFF_BYTES {
                    if b_len != a_len || b_exec != a_exec {
                        results.push((
                            FileChange {
                                path: rel.clone(),
                                added: 0,
                                removed: 0,
                                is_deleted: false,
                                patch: String::new(),
                                id: format!("size:{a_len}"),
                            },
                            is_untracked,
                        ));
                    }
                    continue;
                }

                let b_bytes = fs::read(bp).unwrap_or_default();
                let a_bytes = fs::read(ap).unwrap_or_default();
                if b_bytes == a_bytes && b_exec == a_exec {
                    continue;
                }
                let id = if b_bytes == a_bytes {
                    String::new()
                } else {
                    sha256_hex(&a_bytes)
                };
                let (added, removed, patch) =
                    if !is_binary_bytes(&b_bytes) && !is_binary_bytes(&a_bytes) {
                        match (std::str::from_utf8(&b_bytes), std::str::from_utf8(&a_bytes)) {
                            (Ok(bt), Ok(at)) => unified_diff_patch(bt, at),
                            _ => (0, 0, String::new()),
                        }
                    } else {
                        (0, 0, String::new())
                    };
                let kept_patch = if total_patch_bytes + patch.len() <= MAX_TOTAL_PATCH_BYTES {
                    total_patch_bytes += patch.len();
                    patch
                } else {
                    String::new()
                };
                results.push((
                    FileChange {
                        path: rel.clone(),
                        added,
                        removed,
                        is_deleted: false,
                        patch: kept_patch,
                        id,
                    },
                    is_untracked,
                ));
            }
            (None, None) => {}
        }
    }

    Ok(results)
}

pub fn workspace_changes_for_work_dir(
    work_dir: &Path,
    against_sent: bool,
) -> Result<Vec<FileChange>, String> {
    let root = find_workspace_root_by_work_dir(work_dir)
        .ok_or_else(|| "Folder is not a Bolster HQ managed workspace".to_string())?;
    let against = if against_sent {
        root.join("parent")
    } else {
        root.join("base")
    };
    Ok(diff_two_trees(&against, work_dir, true, None)?
        .into_iter()
        .map(|(fc, _)| fc)
        .collect())
}

pub fn workspace_changes_like_for_work_dir(
    work_dir: &Path,
    pattern: &str,
) -> Result<Vec<HqFileLike>, String> {
    let root = find_workspace_root_by_work_dir(work_dir)
        .ok_or_else(|| "Folder is not a Bolster HQ managed workspace".to_string())?;
    let regex = Regex::new(pattern).map_err(|e| format!("Invalid file pattern: {e}"))?;
    let pairs = diff_two_trees(&root.join("base"), work_dir, false, Some(&regex))?;
    Ok(pairs
        .into_iter()
        .map(|(fc, is_untracked)| HqFileLike {
            path: fc.path,
            added: fc.added,
            removed: fc.removed,
            is_deleted: fc.is_deleted,
            patch: fc.patch,
            id: fc.id,
            is_untracked,
        })
        .collect())
}

pub fn collect_workspace_send(work_dir: &Path) -> Result<HqWorkspaceSendPayload, String> {
    let root = find_workspace_root_by_work_dir(work_dir)
        .ok_or_else(|| "Folder is not a Bolster HQ managed workspace".to_string())?;
    let meta = read_meta(&root)?;
    let parent_dir = root.join("parent");
    let before_files = collect_tracked_files(&parent_dir, true)?;
    let after_files = collect_tracked_files(work_dir, true)?;

    let all_paths: BTreeSet<&String> = before_files.keys().chain(after_files.keys()).collect();
    let mut files = Vec::new();

    for rel in all_paths {
        match (before_files.get(rel), after_files.get(rel)) {
            (Some(_), None) => {
                files.push(HqSendFile {
                    path: rel.clone(),
                    action: "delete",
                    encoding: "utf8",
                    content: String::new(),
                    executable: false,
                });
            }
            (before_opt, Some(ap)) => {
                let len = fs::metadata(ap)
                    .map_err(|e| format!("Could not inspect {rel}: {e}"))?
                    .len();
                if len > MAX_SEND_FILE_BYTES {
                    return Err(format!(
                        "{rel} is larger than 25 MB. Add it to .gitignore or remove it before sending"
                    ));
                }
                let a_bytes = fs::read(ap).map_err(|e| format!("Could not read {rel}: {e}"))?;
                let a_exec = is_executable(ap);
                if let Some(bp) = before_opt {
                    let b_bytes = fs::read(bp).unwrap_or_default();
                    if b_bytes == a_bytes && is_executable(bp) == a_exec {
                        continue;
                    }
                }
                if !is_binary_bytes(&a_bytes) {
                    if let Ok(text) = String::from_utf8(a_bytes.clone()) {
                        files.push(HqSendFile {
                            path: rel.clone(),
                            action: "put",
                            encoding: "utf8",
                            content: text,
                            executable: a_exec,
                        });
                        continue;
                    }
                }
                files.push(HqSendFile {
                    path: rel.clone(),
                    action: "put",
                    encoding: "base64",
                    content: base64::engine::general_purpose::STANDARD.encode(&a_bytes),
                    executable: a_exec,
                });
            }
            (None, None) => {}
        }
    }

    Ok(HqWorkspaceSendPayload {
        base_sha: meta.base_sha,
        parent_sha: meta.parent_sha,
        files,
    })
}

pub fn mark_workspace_sent(work_dir: &Path, sha: &str) -> Result<(), String> {
    let root = find_workspace_root_by_work_dir(work_dir)
        .ok_or_else(|| "Folder is not a Bolster HQ managed workspace".to_string())?;
    let mut meta = read_meta(&root)?;
    let parent_dir = root.join("parent");
    let staging = root.join("parent.next");
    if staging.exists() {
        let _ = fs::remove_dir_all(&staging);
    }
    fs::create_dir_all(&staging).map_err(|e| format!("Could not update sent snapshot: {e}"))?;

    let tracked = collect_tracked_files(work_dir, true)?;
    for (rel, src) in tracked {
        let dst = staging.join(&rel);
        if let Some(p) = dst.parent() {
            fs::create_dir_all(p).map_err(|e| format!("Could not create snapshot folder: {e}"))?;
        }
        fs::copy(&src, &dst).map_err(|e| format!("Could not snapshot {rel}: {e}"))?;
        set_executable_bit(&dst, is_executable(&src));
    }

    if parent_dir.exists() {
        fs::remove_dir_all(&parent_dir)
            .map_err(|e| format!("Could not replace sent snapshot: {e}"))?;
    }
    fs::rename(&staging, &parent_dir)
        .map_err(|e| format!("Could not finalize sent snapshot: {e}"))?;

    meta.parent_sha = sha.to_string();
    meta.sent_sha = Some(sha.to_string());
    write_meta(&root, &meta)
}

pub fn remove_workspace(workspaces_root: &Path, change_id: &str) -> Result<(), String> {
    let root = workspace_root_for(workspaces_root, change_id)?;
    if root.exists() {
        fs::remove_dir_all(&root).map_err(|e| format!("Could not remove workspace folder: {e}"))?;
    }
    if let Some(work_dir) = find_workspace_root_by_work_dir(Path::new(change_id)) {
        if work_dir.exists() {
            let _ = fs::remove_dir_all(work_dir);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;

    fn make_test_tarball(dir: &Path, files: &[(&str, &[u8], u32)]) -> PathBuf {
        let tar_path = dir.join("repo.tar.gz");
        let file = File::create(&tar_path).unwrap();
        let enc = GzEncoder::new(file, Compression::default());
        let mut builder = tar::Builder::new(enc);
        for &(rel, bytes, mode) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_mode(mode);
            header.set_cksum();
            builder
                .append_data(&mut header, format!("owner-repo-abc123/{rel}"), bytes)
                .unwrap();
        }
        builder.into_inner().unwrap().finish().unwrap();
        tar_path
    }

    #[test]
    fn extracts_tarball_diffs_respecting_gitignore_and_marks_sent() {
        let tmp = tempfile::tempdir().unwrap();
        let tarball = make_test_tarball(
            tmp.path(),
            &[
                (".gitignore", b"node_modules/\n*.log\n", 0o644),
                ("src/app.ts", b"export const x = 1;\n", 0o644),
                ("src/old.ts", b"export const old = true;\n", 0o644),
                ("scripts/run.sh", b"#!/bin/sh\necho hi\n", 0o755),
            ],
        );

        let root = tmp.path().join("ws");
        let base_dir = root.join("base");
        let parent_dir = root.join("parent");
        let work_dir = root.join("work");
        extract_github_tarball(&tarball, &base_dir).unwrap();
        copy_tree(&base_dir, &parent_dir).unwrap();
        copy_tree(&base_dir, &work_dir).unwrap();
        write_meta(
            &root,
            &HqWorkspaceMeta {
                repo: "owner/repo".into(),
                branch: "hq/test".into(),
                base_branch: "main".into(),
                base_sha: "abc123".into(),
                parent_sha: "abc123".into(),
                sent_sha: None,
            },
        )
        .unwrap();

        assert!(workspace_changes_for_work_dir(&work_dir, false)
            .unwrap()
            .is_empty());

        // Modify src/app.ts, delete src/old.ts, add ignored noise + .bolster/try.sh.
        fs::write(
            work_dir.join("src/app.ts"),
            "export const x = 2;\nexport const y = 3;\n",
        )
        .unwrap();
        fs::remove_file(work_dir.join("src/old.ts")).unwrap();
        fs::create_dir_all(work_dir.join("node_modules/pkg")).unwrap();
        fs::write(work_dir.join("node_modules/pkg/index.js"), "ignored").unwrap();
        fs::write(work_dir.join("debug.log"), "ignored log").unwrap();
        fs::create_dir_all(work_dir.join(".bolster")).unwrap();
        fs::write(work_dir.join(".bolster/try.sh"), "echo run\n").unwrap();

        let changes = workspace_changes_for_work_dir(&work_dir, false).unwrap();
        let paths: Vec<&str> = changes.iter().map(|c| c.path.as_str()).collect();
        assert_eq!(paths, vec![".bolster/try.sh", "src/app.ts", "src/old.ts"]);

        let app_change = changes.iter().find(|c| c.path == "src/app.ts").unwrap();
        assert_eq!(app_change.added, 2);
        assert_eq!(app_change.removed, 1);
        assert!(app_change.patch.contains("@@ -1,1 +1,2 @@"));

        let deleted = changes.iter().find(|c| c.path == "src/old.ts").unwrap();
        assert!(deleted.is_deleted);

        // `workspace_changes_like` finds `.bolster/try.sh` and even gitignored scripts.
        let runs_like = workspace_changes_like_for_work_dir(&work_dir, r"^\.bolster/").unwrap();
        assert_eq!(runs_like.len(), 1);
        assert_eq!(runs_like[0].path, ".bolster/try.sh");

        let payload = collect_workspace_send(&work_dir).unwrap();
        assert_eq!(payload.files.len(), 3);
        mark_workspace_sent(&work_dir, "def456").unwrap();

        // After marking sent, unsent changes against `parent/` are empty while full diff vs `base/` remains!
        assert!(workspace_changes_for_work_dir(&work_dir, true)
            .unwrap()
            .is_empty());
        assert_eq!(
            workspace_changes_for_work_dir(&work_dir, false)
                .unwrap()
                .len(),
            3
        );
    }
}
