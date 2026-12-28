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
use std::io::{self, BufWriter, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::commands::git_changes_since::FileChange;
use crate::services::atomic_file::write_sibling_then_replace;

const MAX_PATCH_BYTES: usize = 200 * 1024;
const MAX_TOTAL_PATCH_BYTES: usize = 20 * 1024 * 1024;
const MAX_TEXT_DIFF_BYTES: u64 = 4 * 1024 * 1024;
const MAX_SEND_FILE_BYTES: u64 = 25 * 1024 * 1024;
const BINARY_SNIFF_BYTES: usize = 8192;
const MAX_CACHED_TARBALLS: usize = 6;
const MAX_CACHED_TREES_PER_REPO: usize = 4;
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HqPullWorkspaceResult {
    pub updated: bool,
    pub previous_base_sha: String,
    pub base_sha: String,
    pub updated_files: usize,
    pub merged_files: usize,
    pub conflicts: Vec<String>,
}

pub type ProgressReporter = Arc<dyn Fn(&str) + Send + Sync>;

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
    pub on_progress: Option<ProgressReporter>,
}

pub struct PullLatestWorkspaceInput {
    pub cache_root: PathBuf,
    pub work_dir: PathBuf,
    pub change_id: String,
    pub server_url: String,
    pub auth_token: String,
    pub on_progress: Option<ProgressReporter>,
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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeltaFile {
    path: String,
    action: String,
    #[serde(default)]
    encoding: String,
    #[serde(default)]
    content: String,
    #[serde(default)]
    executable: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveSourceReply {
    mode: String,
    sha: String,
    #[serde(default)]
    branch_sha: String,
    #[serde(default)]
    download_url: String,
    #[serde(default)]
    files: Vec<DeltaFile>,
}

struct ResolvedTree {
    sha: String,
    branch_sha: String,
    tree_dir: PathBuf,
}

fn report_progress(cb: &Option<ProgressReporter>, detail: &str) {
    if let Some(f) = cb {
        f(detail);
    }
}

fn format_mb(bytes: u64) -> String {
    format!("{:.1} MB", (bytes as f64) / (1024.0 * 1024.0))
}

fn repo_slug(repo: &str) -> String {
    let slug: String = repo
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if slug.is_empty() {
        "repo".to_string()
    } else {
        slug
    }
}

fn repo_trees_root(cache_root: &Path, repo: &str) -> PathBuf {
    cache_root.join("trees").join(repo_slug(repo))
}

fn tree_complete_marker(trees_dir: &Path, sha: &str) -> PathBuf {
    trees_dir.join(format!("{sha}.complete"))
}

fn cached_tree_if_ready(cache_root: &Path, repo: &str, sha: &str) -> Option<PathBuf> {
    if sha.is_empty() || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let trees_dir = repo_trees_root(cache_root, repo);
    let dir = trees_dir.join(sha);
    if dir.is_dir() && tree_complete_marker(&trees_dir, sha).is_file() {
        Some(dir)
    } else {
        None
    }
}

fn latest_cached_tree(cache_root: &Path, repo: &str) -> Option<(String, PathBuf)> {
    let trees_dir = repo_trees_root(cache_root, repo);
    let entries = fs::read_dir(&trees_dir).ok()?;
    let mut best: Option<(std::time::SystemTime, String, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.len() < 6 || !name.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let marker = tree_complete_marker(&trees_dir, name);
        let Ok(meta) = fs::metadata(&marker) else {
            continue;
        };
        let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
        if best.as_ref().is_none_or(|(t, _, _)| modified > *t) {
            best = Some((modified, name.to_string(), path));
        }
    }
    best.map(|(_, sha, path)| (sha, path))
}

fn prune_tree_cache(cache_root: &Path, repo: &str) {
    let trees_dir = repo_trees_root(cache_root, repo);
    let Ok(entries) = fs::read_dir(&trees_dir) else {
        return;
    };
    let mut markers: Vec<(std::time::SystemTime, String)> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let sha = name.strip_suffix(".complete")?.to_string();
            let modified = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::UNIX_EPOCH);
            Some((modified, sha))
        })
        .collect();
    if markers.len() <= MAX_CACHED_TREES_PER_REPO {
        return;
    }
    markers.sort_by_key(|(modified, _)| *modified);
    for (_, old_sha) in markers
        .iter()
        .take(markers.len() - MAX_CACHED_TREES_PER_REPO)
    {
        let _ = fs::remove_file(tree_complete_marker(&trees_dir, old_sha));
        let _ = fs::remove_dir_all(trees_dir.join(old_sha));
    }
}

fn sanitize_relative_path(raw: &str) -> Result<PathBuf, String> {
    let mut rel = PathBuf::new();
    for component in Path::new(raw).components() {
        match component {
            Component::Normal(part) => rel.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Unsafe relative path in workspace update: {raw}"));
            }
        }
    }
    if rel.as_os_str().is_empty() {
        return Err("Empty path in workspace update".to_string());
    }
    if rel.components().next() == Some(Component::Normal(std::ffi::OsStr::new(".git"))) {
        return Err("Refusing to write inside .git".to_string());
    }
    Ok(rel)
}

fn apply_delta_to_cached_tree(
    from_tree: &Path,
    cache_root: &Path,
    repo: &str,
    target_sha: &str,
    files: &[DeltaFile],
) -> Result<PathBuf, String> {
    if let Some(ready) = cached_tree_if_ready(cache_root, repo, target_sha) {
        return Ok(ready);
    }
    let trees_dir = repo_trees_root(cache_root, repo);
    fs::create_dir_all(&trees_dir)
        .map_err(|e| format!("Could not create cached tree folder: {e}"))?;
    let staging = trees_dir.join(format!("{target_sha}.staging.{}", std::process::id()));
    let _ = fs::remove_dir_all(&staging);
    clone_or_copy_tree(from_tree, &staging)?;

    for item in files {
        let rel = sanitize_relative_path(&item.path)?;
        let target = staging.join(&rel);
        if item.action == "delete" {
            if target.is_file() || target.is_symlink() {
                let _ = fs::remove_file(&target);
            } else if target.is_dir() {
                let _ = fs::remove_dir_all(&target);
            }
            let mut cur = target.parent();
            while let Some(dir) = cur {
                if dir == staging {
                    break;
                }
                if fs::remove_dir(dir).is_err() {
                    break;
                }
                cur = dir.parent();
            }
        } else {
            let bytes = if item.encoding == "base64" {
                base64::engine::general_purpose::STANDARD
                    .decode(item.content.trim())
                    .map_err(|e| format!("Could not decode {}: {e}", item.path))?
            } else {
                item.content.as_bytes().to_vec()
            };
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Could not create folder for {}: {e}", item.path))?;
            }
            fs::write(&target, &bytes)
                .map_err(|e| format!("Could not write {}: {e}", item.path))?;
            set_executable_bit(&target, item.executable);
        }
    }

    let final_dir = trees_dir.join(target_sha);
    if final_dir.exists() {
        let _ = fs::remove_dir_all(&final_dir);
    }
    fs::rename(&staging, &final_dir)
        .map_err(|e| format!("Could not finalize updated repository cache: {e}"))?;
    fs::write(tree_complete_marker(&trees_dir, target_sha), b"ok")
        .map_err(|e| format!("Could not mark repository cache ready: {e}"))?;
    prune_tree_cache(cache_root, repo);
    Ok(final_dir)
}

fn extract_tarball_into_tree_cache(
    tarball_path: &Path,
    cache_root: &Path,
    repo: &str,
    sha: &str,
) -> Result<PathBuf, String> {
    if let Some(ready) = cached_tree_if_ready(cache_root, repo, sha) {
        return Ok(ready);
    }
    let trees_dir = repo_trees_root(cache_root, repo);
    fs::create_dir_all(&trees_dir)
        .map_err(|e| format!("Could not create cached tree folder: {e}"))?;
    let staging = trees_dir.join(format!("{sha}.extract.{}", std::process::id()));
    let _ = fs::remove_dir_all(&staging);
    extract_github_tarball(tarball_path, &staging)?;
    let final_dir = trees_dir.join(sha);
    if final_dir.exists() {
        let _ = fs::remove_dir_all(&final_dir);
    }
    fs::rename(&staging, &final_dir)
        .map_err(|e| format!("Could not finalize unpacked repository cache: {e}"))?;
    fs::write(tree_complete_marker(&trees_dir, sha), b"ok")
        .map_err(|e| format!("Could not mark unpacked cache ready: {e}"))?;
    prune_tree_cache(cache_root, repo);
    Ok(final_dir)
}

async fn stream_response_to_tarball(
    mut res: reqwest::Response,
    cache_root: &Path,
    sha: &str,
    on_progress: &Option<ProgressReporter>,
) -> Result<PathBuf, String> {
    fs::create_dir_all(cache_root)
        .map_err(|e| format!("Could not create archive cache folder: {e}"))?;
    let cached_tarball = cache_root.join(format!("{sha}.tar.gz"));
    if cached_tarball.is_file() {
        return Ok(cached_tarball);
    }

    let total_bytes = res.content_length();
    let part_path = cache_root.join(format!("{sha}.tar.gz.part.{}", std::process::id()));
    let file =
        File::create(&part_path).map_err(|e| format!("Could not create archive file: {e}"))?;
    let mut writer = BufWriter::with_capacity(256 * 1024, file);
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();

    report_progress(on_progress, "Downloading code from GitHub…");

    while let Some(chunk) = res.chunk().await.map_err(|e| {
        let _ = fs::remove_file(&part_path);
        format!("Archive download was interrupted: {e}")
    })? {
        writer.write_all(&chunk).map_err(|e| {
            let _ = fs::remove_file(&part_path);
            format!("Could not write downloaded archive: {e}")
        })?;
        downloaded += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(180) {
            let label = match total_bytes {
                Some(total) if total > 0 => {
                    format!(
                        "Downloading {} / {}…",
                        format_mb(downloaded),
                        format_mb(total)
                    )
                }
                _ => format!("Downloading {}…", format_mb(downloaded)),
            };
            report_progress(on_progress, &label);
            last_emit = Instant::now();
        }
    }

    writer.flush().map_err(|e| {
        let _ = fs::remove_file(&part_path);
        format!("Could not flush downloaded archive: {e}")
    })?;
    drop(writer);

    fs::rename(&part_path, &cached_tarball).map_err(|e| {
        let _ = fs::remove_file(&part_path);
        format!("Could not save downloaded archive: {e}")
    })?;
    let cache_for_prune = cache_root.to_path_buf();
    let _ = tokio::task::spawn_blocking(move || prune_tarball_cache(&cache_for_prune)).await;
    Ok(cached_tarball)
}

fn streaming_http_client() -> Result<reqwest::Client, String> {
    // Use per-chunk `read_timeout` rather than a total `.timeout(...)` so large repositories
    // (60+ MB) keep streaming cleanly as long as bytes continue arriving.
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(120))
        .user_agent("bolster-hq")
        .build()
        .map_err(|e| format!("Could not start HTTP client: {e}"))
}

fn encoded_ref_segments(branch_or_ref: &str) -> String {
    branch_or_ref
        .split('/')
        .map(urlencoding_segment)
        .collect::<Vec<_>>()
        .join("/")
}

fn urlencoding_segment(raw: &str) -> String {
    percent_encoding::utf8_percent_encode(raw, percent_encoding::NON_ALPHANUMERIC).to_string()
}

/// Fast direct GitHub resolution for public repositories when HQ's server does not yet expose
/// `/code/archive-source` (e.g. during a rolling server deploy). Never blocks private repos,
/// which seamlessly fall back to HQ's authenticated archive stream.
#[allow(clippy::too_many_arguments)]
async fn try_public_github_tree(
    client: &reqwest::Client,
    cache_root: &Path,
    repo: &str,
    branch: &str,
    base_branch: &str,
    is_pushed: bool,
    which_ref: &str,
    have: &Option<(String, PathBuf)>,
    on_progress: &Option<ProgressReporter>,
) -> Result<Option<ResolvedTree>, String> {
    let target_branch = if which_ref == "branch" {
        branch
    } else {
        base_branch
    };
    let commit_url = format!(
        "https://api.github.com/repos/{repo}/commits/{}",
        encoded_ref_segments(target_branch)
    );
    let Ok(res) = client
        .get(&commit_url)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(12))
        .send()
        .await
    else {
        return Ok(None);
    };
    if !res.status().is_success() {
        return Ok(None);
    }
    let Ok(json) = res.json::<serde_json::Value>().await else {
        return Ok(None);
    };
    let sha = json
        .get("sha")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if sha.is_empty() || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return Ok(None);
    }

    let branch_sha = if which_ref == "branch" {
        sha.clone()
    } else if is_pushed && !branch.is_empty() {
        let br_url = format!(
            "https://api.github.com/repos/{repo}/commits/{}",
            encoded_ref_segments(branch)
        );
        if let Ok(br_res) = client
            .get(&br_url)
            .header("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(10))
            .send()
            .await
        {
            if br_res.status().is_success() {
                br_res
                    .json::<serde_json::Value>()
                    .await
                    .ok()
                    .and_then(|v| v.get("sha")?.as_str().map(str::to_string))
                    .unwrap_or_default()
            } else {
                String::new()
            }
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    if let Some(ready) = cached_tree_if_ready(cache_root, repo, &sha) {
        return Ok(Some(ResolvedTree {
            sha,
            branch_sha,
            tree_dir: ready,
        }));
    }

    // Try fast incremental public compare if we already have a cached commit tree on disk.
    if let Some((from_sha, from_dir)) = have {
        let cmp_url = format!("https://api.github.com/repos/{repo}/compare/{from_sha}...{sha}");
        if let Ok(cmp_res) = client
            .get(&cmp_url)
            .header("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(15))
            .send()
            .await
        {
            if cmp_res.status().is_success() {
                if let Ok(cmp_json) = cmp_res.json::<serde_json::Value>().await {
                    if let Some(files_arr) = cmp_json.get("files").and_then(|f| f.as_array()) {
                        if files_arr.len() <= 80 {
                            let mut delta_files: Vec<DeltaFile> = Vec::new();
                            let mut all_ok = true;
                            report_progress(
                                on_progress,
                                &format!("Updating {} changed files…", files_arr.len()),
                            );
                            for f_val in files_arr {
                                let status =
                                    f_val.get("status").and_then(|v| v.as_str()).unwrap_or("");
                                let filename =
                                    f_val.get("filename").and_then(|v| v.as_str()).unwrap_or("");
                                if filename.is_empty() {
                                    all_ok = false;
                                    break;
                                }
                                if status == "renamed" {
                                    if let Some(prev) =
                                        f_val.get("previous_filename").and_then(|v| v.as_str())
                                    {
                                        if !prev.is_empty() && prev != filename {
                                            delta_files.push(DeltaFile {
                                                path: prev.to_string(),
                                                action: "delete".to_string(),
                                                encoding: String::new(),
                                                content: String::new(),
                                                executable: false,
                                            });
                                        }
                                    }
                                }
                                if status == "removed" {
                                    delta_files.push(DeltaFile {
                                        path: filename.to_string(),
                                        action: "delete".to_string(),
                                        encoding: String::new(),
                                        content: String::new(),
                                        executable: false,
                                    });
                                    continue;
                                }
                                let raw_url = format!(
                                    "https://raw.githubusercontent.com/{repo}/{sha}/{}",
                                    encoded_ref_segments(filename)
                                );
                                let Ok(raw_res) = client
                                    .get(&raw_url)
                                    .timeout(Duration::from_secs(20))
                                    .send()
                                    .await
                                else {
                                    all_ok = false;
                                    break;
                                };
                                if !raw_res.status().is_success() {
                                    all_ok = false;
                                    break;
                                }
                                let Ok(raw_bytes) = raw_res.bytes().await else {
                                    all_ok = false;
                                    break;
                                };
                                let existing_exec = is_executable(&from_dir.join(filename));
                                delta_files.push(DeltaFile {
                                    path: filename.to_string(),
                                    action: "put".to_string(),
                                    encoding: "base64".to_string(),
                                    content: base64::engine::general_purpose::STANDARD
                                        .encode(&raw_bytes),
                                    executable: existing_exec,
                                });
                            }
                            if all_ok {
                                let from_clone = from_dir.clone();
                                let cache_clone = cache_root.to_path_buf();
                                let repo_clone = repo.to_string();
                                let sha_clone = sha.clone();
                                if let Ok(Ok(tree_dir)) = tokio::task::spawn_blocking(move || {
                                    apply_delta_to_cached_tree(
                                        &from_clone,
                                        &cache_clone,
                                        &repo_clone,
                                        &sha_clone,
                                        &delta_files,
                                    )
                                })
                                .await
                                {
                                    return Ok(Some(ResolvedTree {
                                        sha,
                                        branch_sha,
                                        tree_dir,
                                    }));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let cdn_url = format!("https://codeload.github.com/{repo}/legacy.tar.gz/{sha}");
    let Ok(dl_res) = client.get(&cdn_url).send().await else {
        return Ok(None);
    };
    if !dl_res.status().is_success() {
        return Ok(None);
    }
    let tarball_path = stream_response_to_tarball(dl_res, cache_root, &sha, on_progress).await?;
    report_progress(on_progress, "Unpacking code…");
    let cache_clone = cache_root.to_path_buf();
    let repo_clone = repo.to_string();
    let sha_clone = sha.clone();
    let tree_dir = tokio::task::spawn_blocking(move || {
        extract_tarball_into_tree_cache(&tarball_path, &cache_clone, &repo_clone, &sha_clone)
    })
    .await
    .map_err(|e| format!("Archive unpack task failed: {e}"))??;

    Ok(Some(ResolvedTree {
        sha,
        branch_sha,
        tree_dir,
    }))
}

#[allow(clippy::too_many_arguments)]
async fn resolve_and_ensure_tree(
    cache_root: &Path,
    server_url: &str,
    auth_token: &str,
    change_id: &str,
    repo: &str,
    branch: &str,
    base_branch: &str,
    is_pushed: bool,
    which_ref: &str,
    on_progress: &Option<ProgressReporter>,
) -> Result<ResolvedTree, String> {
    let client = streaming_http_client()?;
    let have = latest_cached_tree(cache_root, repo);
    let have_param = have
        .as_ref()
        .map(|(sha, _)| format!("&have={sha}"))
        .unwrap_or_default();

    let source_url = format!(
        "{}/api/v1/products/changes/{}/code/archive-source?ref={}{}",
        server_url.trim_end_matches('/'),
        change_id,
        which_ref,
        have_param
    );
    let mut source_req = client.get(&source_url).timeout(Duration::from_secs(25));
    if !auth_token.trim().is_empty() {
        source_req = source_req.bearer_auth(auth_token.trim());
    }

    if let Ok(res) = source_req.send().await {
        if res.status().is_success() {
            let reply: ArchiveSourceReply = res
                .json()
                .await
                .map_err(|e| format!("Invalid archive metadata from Bolster HQ: {e}"))?;
            if reply.sha.is_empty() || !reply.sha.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err("Bolster HQ returned an invalid commit hash".to_string());
            }

            if let Some(ready) = cached_tree_if_ready(cache_root, repo, &reply.sha) {
                return Ok(ResolvedTree {
                    sha: reply.sha,
                    branch_sha: reply.branch_sha,
                    tree_dir: ready,
                });
            }

            if reply.mode == "delta" {
                if let Some((_, from_dir)) = &have {
                    report_progress(
                        on_progress,
                        &format!("Updating {} changed files…", reply.files.len()),
                    );
                    let from_clone = from_dir.clone();
                    let cache_clone = cache_root.to_path_buf();
                    let repo_clone = repo.to_string();
                    let sha_clone = reply.sha.clone();
                    let files = reply.files;
                    let tree_dir = tokio::task::spawn_blocking(move || {
                        apply_delta_to_cached_tree(
                            &from_clone,
                            &cache_clone,
                            &repo_clone,
                            &sha_clone,
                            &files,
                        )
                    })
                    .await
                    .map_err(|e| format!("Delta apply task failed: {e}"))??;
                    return Ok(ResolvedTree {
                        sha: reply.sha,
                        branch_sha: reply.branch_sha,
                        tree_dir,
                    });
                }
            }

            if !reply.download_url.is_empty() {
                let dl_res = client
                    .get(&reply.download_url)
                    .send()
                    .await
                    .map_err(|e| format!("Could not download code archive from GitHub: {e}"))?;
                if !dl_res.status().is_success() {
                    return Err(format!("GitHub archive CDN answered {}", dl_res.status()));
                }
                let tarball_path =
                    stream_response_to_tarball(dl_res, cache_root, &reply.sha, on_progress).await?;
                report_progress(on_progress, "Unpacking code…");
                let cache_clone = cache_root.to_path_buf();
                let repo_clone = repo.to_string();
                let sha_clone = reply.sha.clone();
                let tree_dir = tokio::task::spawn_blocking(move || {
                    extract_tarball_into_tree_cache(
                        &tarball_path,
                        &cache_clone,
                        &repo_clone,
                        &sha_clone,
                    )
                })
                .await
                .map_err(|e| format!("Archive unpack task failed: {e}"))??;
                return Ok(ResolvedTree {
                    sha: reply.sha,
                    branch_sha: reply.branch_sha,
                    tree_dir,
                });
            }
        } else if res.status().as_u16() != 404 && res.status().as_u16() != 405 {
            let status = res.status();
            let detail = res.text().await.unwrap_or_default();
            let msg = serde_json::from_str::<serde_json::Value>(&detail)
                .ok()
                .and_then(|v| v.get("error")?.as_str().map(str::to_string))
                .unwrap_or_else(|| format!("Bolster HQ answered {status}"));
            return Err(msg);
        }
    }

    // Fallback when talking to an older HQ server container before `/code/archive-source` deploys:
    // 1. Try direct GitHub CDN + delta for public repos so large repos download straight from GitHub.
    if let Some(public_tree) = try_public_github_tree(
        &client,
        cache_root,
        repo,
        branch,
        base_branch,
        is_pushed,
        which_ref,
        &have,
        on_progress,
    )
    .await?
    {
        return Ok(public_tree);
    }

    // 2. Fallback to HQ's legacy `/code/archive` stream, streaming chunk-by-chunk to disk.
    let legacy_url = format!(
        "{}/api/v1/products/changes/{}/code/archive?ref={}",
        server_url.trim_end_matches('/'),
        change_id,
        which_ref
    );
    let mut req = client.get(&legacy_url);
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

    if let Some(ready) = cached_tree_if_ready(cache_root, repo, &sha) {
        return Ok(ResolvedTree {
            sha,
            branch_sha,
            tree_dir: ready,
        });
    }

    let tarball_path = stream_response_to_tarball(res, cache_root, &sha, on_progress).await?;
    report_progress(on_progress, "Unpacking code…");
    let cache_clone = cache_root.to_path_buf();
    let repo_clone = repo.to_string();
    let sha_clone = sha.clone();
    let tree_dir = tokio::task::spawn_blocking(move || {
        extract_tarball_into_tree_cache(&tarball_path, &cache_clone, &repo_clone, &sha_clone)
    })
    .await
    .map_err(|e| format!("Archive unpack task failed: {e}"))??;

    Ok(ResolvedTree {
        sha,
        branch_sha,
        tree_dir,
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

#[cfg(target_os = "macos")]
fn try_apfs_clone(src: &Path, dst: &Path) -> bool {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    extern "C" {
        fn clonefile(src: *const libc::c_char, dst: *const libc::c_char, flags: u32)
            -> libc::c_int;
    }
    let (Ok(c_src), Ok(c_dst)) = (
        CString::new(src.as_os_str().as_bytes()),
        CString::new(dst.as_os_str().as_bytes()),
    ) else {
        return false;
    };
    // SAFETY: `c_src` and `c_dst` are valid NUL-terminated paths and `dst` was just removed.
    unsafe { clonefile(c_src.as_ptr(), c_dst.as_ptr(), 0) == 0 }
}

#[cfg(not(target_os = "macos"))]
fn try_apfs_clone(_src: &Path, _dst: &Path) -> bool {
    false
}

/// Instant Copy-on-Write directory clone on macOS APFS (~2ms, 0 extra disk blocks),
/// falling back to a recursive copy on non-APFS or cross-volume paths.
pub fn clone_or_copy_tree(src: &Path, dst: &Path) -> Result<(), String> {
    if dst.exists() {
        fs::remove_dir_all(dst).map_err(|e| format!("Could not clear target tree: {e}"))?;
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create parent folder: {e}"))?;
    }
    if try_apfs_clone(src, dst) {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| format!("Could not create target tree: {e}"))?;
    copy_dir_recursive(src, dst)
}

fn parent_dir_of(root: &Path) -> PathBuf {
    let parent = root.join("parent");
    if parent.is_dir() {
        parent
    } else {
        root.join("base")
    }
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

    let base_tree = resolve_and_ensure_tree(
        &input.cache_root,
        &input.server_url,
        &input.auth_token,
        &input.change_id,
        &input.repo,
        &input.branch,
        &input.base_branch,
        input.is_pushed,
        "base",
        &input.on_progress,
    )
    .await?;

    let branch_tree = if input.is_pushed
        && !base_tree.branch_sha.is_empty()
        && base_tree.branch_sha != base_tree.sha
    {
        Some(
            resolve_and_ensure_tree(
                &input.cache_root,
                &input.server_url,
                &input.auth_token,
                &input.change_id,
                &input.repo,
                &input.branch,
                &input.base_branch,
                input.is_pushed,
                "branch",
                &input.on_progress,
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
    let on_progress = input.on_progress;

    tokio::task::spawn_blocking(move || -> Result<PreparedHqWorkspace, String> {
        report_progress(&on_progress, "Creating isolated workspace…");
        fs::create_dir_all(&root).map_err(|e| format!("Could not create workspace root: {e}"))?;
        let base_dir = root.join("base");
        let parent_dir = root.join("parent");
        let work_dir = root.join("work");

        clone_or_copy_tree(&base_tree.tree_dir, &base_dir)?;
        let (parent_sha, sent_sha) = if let Some(branch_resolved) = branch_tree {
            clone_or_copy_tree(&branch_resolved.tree_dir, &parent_dir)?;
            clone_or_copy_tree(&branch_resolved.tree_dir, &work_dir)?;
            (branch_resolved.sha.clone(), Some(branch_resolved.sha))
        } else {
            if parent_dir.exists() {
                let _ = fs::remove_dir_all(&parent_dir);
            }
            clone_or_copy_tree(&base_dir, &work_dir)?;
            let sent = if is_pushed && !base_tree.branch_sha.is_empty() {
                Some(base_tree.branch_sha)
            } else {
                None
            };
            (base_tree.sha.clone(), sent)
        };

        let meta = HqWorkspaceMeta {
            repo,
            branch,
            base_branch,
            base_sha: base_tree.sha.clone(),
            parent_sha: parent_sha.clone(),
            sent_sha: sent_sha.clone(),
        };
        write_meta(&root, &meta)?;

        Ok(PreparedHqWorkspace {
            folder: work_dir.to_string_lossy().into_owned(),
            base_sha: base_tree.sha,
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
        parent_dir_of(&root)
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
    let parent_dir = parent_dir_of(&root);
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

#[derive(Debug, PartialEq, Eq)]
enum Merge3WayResult {
    Clean(String),
    Conflict(String),
}

struct EditRegion<'a> {
    start: usize,
    end: usize,
    lines: Vec<&'a str>,
}

fn diff_regions<'a>(a: &[&'a str], b: &[&'a str]) -> Vec<EditRegion<'a>> {
    let mut prefix = 0;
    while prefix < a.len() && prefix < b.len() && a[prefix] == b[prefix] {
        prefix += 1;
    }
    let mut a_end = a.len();
    let mut b_end = b.len();
    while a_end > prefix && b_end > prefix && a[a_end - 1] == b[b_end - 1] {
        a_end -= 1;
        b_end -= 1;
    }
    let mid_a = &a[prefix..a_end];
    let mid_b = &b[prefix..b_end];
    if mid_a.is_empty() && mid_b.is_empty() {
        return Vec::new();
    }
    if mid_a.is_empty() || mid_b.is_empty() || mid_a.len().saturating_mul(mid_b.len()) > 2_000_000 {
        return vec![EditRegion {
            start: prefix,
            end: a_end,
            lines: mid_b.to_vec(),
        }];
    }

    let m = mid_a.len();
    let n = mid_b.len();
    let stride = n + 1;
    let mut dp = vec![0u32; (m + 1) * stride];
    for i in (0..m).rev() {
        for j in (0..n).rev() {
            dp[i * stride + j] = if mid_a[i] == mid_b[j] {
                dp[(i + 1) * stride + (j + 1)] + 1
            } else {
                dp[(i + 1) * stride + j].max(dp[i * stride + (j + 1)])
            };
        }
    }

    let mut regions = Vec::new();
    let mut i = 0;
    let mut j = 0;
    let mut hunk_start: Option<usize> = None;
    let mut hunk_lines: Vec<&'a str> = Vec::new();

    let flush = |regions: &mut Vec<EditRegion<'a>>,
                 hunk_start: &mut Option<usize>,
                 hunk_lines: &mut Vec<&'a str>,
                 end_idx: usize| {
        if let Some(start) = hunk_start.take() {
            regions.push(EditRegion {
                start: prefix + start,
                end: prefix + end_idx,
                lines: std::mem::take(hunk_lines),
            });
        }
    };

    while i < m && j < n {
        if mid_a[i] == mid_b[j] {
            flush(&mut regions, &mut hunk_start, &mut hunk_lines, i);
            i += 1;
            j += 1;
        } else if dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)] {
            if hunk_start.is_none() {
                hunk_start = Some(i);
            }
            i += 1;
        } else {
            if hunk_start.is_none() {
                hunk_start = Some(i);
            }
            hunk_lines.push(mid_b[j]);
            j += 1;
        }
    }
    if i < m || j < n {
        if hunk_start.is_none() {
            hunk_start = Some(i);
        }
        while j < n {
            hunk_lines.push(mid_b[j]);
            j += 1;
        }
        flush(&mut regions, &mut hunk_start, &mut hunk_lines, m);
    }

    regions
}

fn push_conflict_markers(out: &mut String, ours: &str, theirs: &str, theirs_label: &str) {
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str("<<<<<<< local\n");
    out.push_str(ours);
    if !ours.is_empty() && !ours.ends_with('\n') {
        out.push('\n');
    }
    out.push_str("=======\n");
    out.push_str(theirs);
    if !theirs.is_empty() && !theirs.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(">>>>>>> ");
    out.push_str(theirs_label);
    out.push('\n');
}

fn apply_edits_in_span(
    base: &[&str],
    edits: &[EditRegion<'_>],
    span_start: usize,
    span_end: usize,
) -> String {
    let mut out = String::new();
    let mut cursor = span_start;
    for edit in edits {
        if edit.start > cursor {
            for line in &base[cursor..edit.start] {
                out.push_str(line);
            }
        }
        for line in &edit.lines {
            out.push_str(line);
        }
        cursor = edit.end;
    }
    if cursor < span_end {
        for line in &base[cursor..span_end] {
            out.push_str(line);
        }
    }
    out
}

fn merge_3_way(
    base_text: &str,
    ours_text: &str,
    theirs_text: &str,
    theirs_label: &str,
) -> Merge3WayResult {
    if ours_text == theirs_text {
        return Merge3WayResult::Clean(ours_text.to_string());
    }
    if ours_text == base_text {
        return Merge3WayResult::Clean(theirs_text.to_string());
    }
    if theirs_text == base_text {
        return Merge3WayResult::Clean(ours_text.to_string());
    }

    let base: Vec<&str> = base_text.split_inclusive('\n').collect();
    let ours: Vec<&str> = ours_text.split_inclusive('\n').collect();
    let theirs: Vec<&str> = theirs_text.split_inclusive('\n').collect();

    if base.len() > 4_000 || ours.len() > 4_000 || theirs.len() > 4_000 {
        let mut marked = String::new();
        push_conflict_markers(&mut marked, ours_text, theirs_text, theirs_label);
        return Merge3WayResult::Conflict(marked);
    }

    let our_edits = diff_regions(&base, &ours);
    let their_edits = diff_regions(&base, &theirs);

    let mut out = String::new();
    let mut cursor = 0usize;
    let mut oi = 0usize;
    let mut ti = 0usize;
    let mut has_conflict = false;

    while oi < our_edits.len() || ti < their_edits.len() {
        let o = our_edits.get(oi);
        let t = their_edits.get(ti);

        match (o, t) {
            (Some(o), None) => {
                for line in &base[cursor..o.start] {
                    out.push_str(line);
                }
                for line in &o.lines {
                    out.push_str(line);
                }
                cursor = o.end;
                oi += 1;
            }
            (None, Some(t)) => {
                for line in &base[cursor..t.start] {
                    out.push_str(line);
                }
                for line in &t.lines {
                    out.push_str(line);
                }
                cursor = t.end;
                ti += 1;
            }
            (Some(o), Some(t)) if o.end <= t.start && !(o.start == o.end && o.start == t.start) => {
                for line in &base[cursor..o.start] {
                    out.push_str(line);
                }
                for line in &o.lines {
                    out.push_str(line);
                }
                cursor = o.end;
                oi += 1;
            }
            (Some(o), Some(t)) if t.end <= o.start && !(t.start == t.end && t.start == o.start) => {
                for line in &base[cursor..t.start] {
                    out.push_str(line);
                }
                for line in &t.lines {
                    out.push_str(line);
                }
                cursor = t.end;
                ti += 1;
            }
            (Some(o), Some(t)) if o.start == t.start && o.end == t.end && o.lines == t.lines => {
                for line in &base[cursor..o.start] {
                    out.push_str(line);
                }
                for line in &o.lines {
                    out.push_str(line);
                }
                cursor = o.end;
                oi += 1;
                ti += 1;
            }
            (Some(o), Some(t)) => {
                let span_start = o.start.min(t.start);
                let mut span_end = o.end.max(t.end);
                let o_begin = oi;
                let t_begin = ti;
                oi += 1;
                ti += 1;
                loop {
                    let mut grew = false;
                    while let Some(next_o) = our_edits.get(oi) {
                        if next_o.start <= span_end {
                            span_end = span_end.max(next_o.end);
                            oi += 1;
                            grew = true;
                        } else {
                            break;
                        }
                    }
                    while let Some(next_t) = their_edits.get(ti) {
                        if next_t.start <= span_end {
                            span_end = span_end.max(next_t.end);
                            ti += 1;
                            grew = true;
                        } else {
                            break;
                        }
                    }
                    if !grew {
                        break;
                    }
                }
                for line in &base[cursor..span_start] {
                    out.push_str(line);
                }
                let ours_chunk =
                    apply_edits_in_span(&base, &our_edits[o_begin..oi], span_start, span_end);
                let theirs_chunk =
                    apply_edits_in_span(&base, &their_edits[t_begin..ti], span_start, span_end);
                if ours_chunk == theirs_chunk {
                    out.push_str(&ours_chunk);
                } else {
                    has_conflict = true;
                    push_conflict_markers(&mut out, &ours_chunk, &theirs_chunk, theirs_label);
                }
                cursor = span_end;
            }
            (None, None) => break,
        }
    }

    if cursor < base.len() {
        for line in &base[cursor..] {
            out.push_str(line);
        }
    }

    if has_conflict {
        Merge3WayResult::Conflict(out)
    } else {
        Merge3WayResult::Clean(out)
    }
}

fn read_file_state(path: &Path) -> Result<Option<(Vec<u8>, bool)>, String> {
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    Ok(Some((bytes, is_executable(path))))
}

fn prune_empty_parents(stop_at: &Path, start: Option<&Path>) {
    let mut current = start;
    while let Some(dir) = current {
        if dir == stop_at || !dir.starts_with(stop_at) {
            break;
        }
        let is_empty = fs::read_dir(dir)
            .ok()
            .and_then(|mut it| it.next())
            .is_none();
        if !is_empty {
            break;
        }
        if fs::remove_dir(dir).is_err() {
            break;
        }
        current = dir.parent();
    }
}

pub fn apply_pull_latest_tree(
    root: &Path,
    new_base_dir: &Path,
    new_base_sha: &str,
) -> Result<HqPullWorkspaceResult, String> {
    let mut meta = read_meta(root)?;
    let previous_base_sha = meta.base_sha.clone();
    if previous_base_sha == new_base_sha {
        return Ok(HqPullWorkspaceResult {
            updated: false,
            previous_base_sha,
            base_sha: new_base_sha.to_string(),
            updated_files: 0,
            merged_files: 0,
            conflicts: Vec::new(),
        });
    }

    let old_base_dir = root.join("base");
    let work_dir = root.join("work");
    let old_base_files = collect_tracked_files(&old_base_dir, true)?;
    let new_base_files = collect_tracked_files(new_base_dir, true)?;
    let all_paths: BTreeSet<&String> = old_base_files.keys().chain(new_base_files.keys()).collect();

    let mut updated_files = 0usize;
    let mut merged_files = 0usize;
    let mut conflicts = Vec::new();

    for rel in all_paths {
        let old_state = match old_base_files.get(rel) {
            Some(p) => read_file_state(p)?,
            None => None,
        };
        let new_state = match new_base_files.get(rel) {
            Some(p) => read_file_state(p)?,
            None => None,
        };
        if old_state == new_state {
            continue;
        }

        let work_path = work_dir.join(rel);
        let work_state = read_file_state(&work_path)?;

        if work_state == new_state {
            continue;
        }

        if work_state == old_state {
            match new_state {
                Some((bytes, exec)) => {
                    if let Some(parent) = work_path.parent() {
                        fs::create_dir_all(parent)
                            .map_err(|e| format!("Could not create folder for {rel}: {e}"))?;
                    }
                    fs::write(&work_path, &bytes)
                        .map_err(|e| format!("Could not update {rel}: {e}"))?;
                    set_executable_bit(&work_path, exec);
                    updated_files += 1;
                }
                None => {
                    if work_path.exists() {
                        fs::remove_file(&work_path)
                            .map_err(|e| format!("Could not remove {rel}: {e}"))?;
                        prune_empty_parents(&work_dir, work_path.parent());
                    }
                    updated_files += 1;
                }
            }
            continue;
        }

        // Both local work and upstream changed this path differently.
        match (&old_state, &work_state, &new_state) {
            (old_opt, Some((work_bytes, work_exec)), Some((new_bytes, new_exec)))
                if !is_binary_bytes(work_bytes)
                    && !is_binary_bytes(new_bytes)
                    && old_opt.as_ref().is_none_or(|(b, _)| !is_binary_bytes(b)) =>
            {
                let old_utf8 = match old_opt {
                    Some((b, _)) => std::str::from_utf8(b).ok(),
                    None => Some(""),
                };
                if let (Some(old_str), Ok(work_str), Ok(new_str)) = (
                    old_utf8,
                    std::str::from_utf8(work_bytes),
                    std::str::from_utf8(new_bytes),
                ) {
                    match merge_3_way(old_str, work_str, new_str, &meta.base_branch) {
                        Merge3WayResult::Clean(merged) => {
                            fs::write(&work_path, merged.as_bytes())
                                .map_err(|e| format!("Could not write merged {rel}: {e}"))?;
                            set_executable_bit(&work_path, *work_exec || *new_exec);
                            merged_files += 1;
                        }
                        Merge3WayResult::Conflict(marked) => {
                            fs::write(&work_path, marked.as_bytes()).map_err(|e| {
                                format!("Could not write conflict markers in {rel}: {e}")
                            })?;
                            set_executable_bit(&work_path, *work_exec || *new_exec);
                            conflicts.push(rel.clone());
                        }
                    }
                } else {
                    conflicts.push(rel.clone());
                }
            }
            _ => {
                // Binary or delete/modify conflict: keep local workspace untouched and report it.
                conflicts.push(rel.clone());
            }
        }
    }

    // Atomically swap `base/` to the new upstream snapshot.
    let base_staging = root.join("base.next");
    let base_old = root.join("base.old");
    if base_staging.exists() {
        let _ = fs::remove_dir_all(&base_staging);
    }
    if base_old.exists() {
        let _ = fs::remove_dir_all(&base_old);
    }
    clone_or_copy_tree(new_base_dir, &base_staging)?;
    if old_base_dir.exists() {
        fs::rename(&old_base_dir, &base_old)
            .map_err(|e| format!("Could not swap previous base snapshot: {e}"))?;
    }
    if let Err(err) = fs::rename(&base_staging, &old_base_dir) {
        if base_old.exists() && !old_base_dir.exists() {
            let _ = fs::rename(&base_old, &old_base_dir);
        }
        return Err(format!("Could not finalize updated base snapshot: {err}"));
    }
    if base_old.exists() {
        let _ = fs::remove_dir_all(&base_old);
    }

    // Rebase `parent/` onto the updated base snapshot so `collect_workspace_send` sends a clean
    // diff relative to the new base commit.
    let parent_dir = root.join("parent");
    if parent_dir.exists() {
        let _ = fs::remove_dir_all(&parent_dir);
    }

    meta.base_sha = new_base_sha.to_string();
    meta.parent_sha = new_base_sha.to_string();
    write_meta(root, &meta)?;

    Ok(HqPullWorkspaceResult {
        updated: true,
        previous_base_sha,
        base_sha: new_base_sha.to_string(),
        updated_files,
        merged_files,
        conflicts,
    })
}

pub async fn pull_latest_workspace(
    input: PullLatestWorkspaceInput,
) -> Result<HqPullWorkspaceResult, String> {
    let root = find_workspace_root_by_work_dir(&input.work_dir)
        .ok_or_else(|| "Folder is not a Bolster HQ managed workspace".to_string())?;
    let meta = read_meta(&root)?;

    report_progress(
        &input.on_progress,
        &format!("Checking latest {}…", meta.base_branch),
    );
    let latest_base = resolve_and_ensure_tree(
        &input.cache_root,
        &input.server_url,
        &input.auth_token,
        &input.change_id,
        &meta.repo,
        &meta.branch,
        &meta.base_branch,
        meta.sent_sha.is_some(),
        "base",
        &input.on_progress,
    )
    .await?;

    if latest_base.sha == meta.base_sha {
        return Ok(HqPullWorkspaceResult {
            updated: false,
            previous_base_sha: meta.base_sha,
            base_sha: latest_base.sha,
            updated_files: 0,
            merged_files: 0,
            conflicts: Vec::new(),
        });
    }

    let on_progress = input.on_progress;
    let base_branch = meta.base_branch;
    tokio::task::spawn_blocking(move || {
        report_progress(&on_progress, &format!("Merging latest {base_branch}…"));
        apply_pull_latest_tree(&root, &latest_base.tree_dir, &latest_base.sha)
    })
    .await
    .map_err(|e| format!("Could not update workspace from latest base branch: {e}"))?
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
        let work_dir = root.join("work");
        extract_github_tarball(&tarball, &base_dir).unwrap();
        clone_or_copy_tree(&base_dir, &work_dir).unwrap();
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

    #[test]
    fn caches_extracted_tree_and_applies_incremental_delta() {
        let tmp = tempfile::tempdir().unwrap();
        let cache = tmp.path().join("cache");
        let tarball = make_test_tarball(
            tmp.path(),
            &[
                ("src/a.ts", b"export const a = 1;\n", 0o644),
                ("src/remove.ts", b"gone\n", 0o644),
            ],
        );

        let sha1 = "1111111111111111111111111111111111111111";
        let sha2 = "2222222222222222222222222222222222222222";
        let tree1 =
            extract_tarball_into_tree_cache(&tarball, &cache, "TryBolster-ai/berd", sha1).unwrap();
        assert_eq!(
            latest_cached_tree(&cache, "TryBolster-ai/berd").unwrap().0,
            sha1
        );

        let deltas = vec![
            DeltaFile {
                path: "src/remove.ts".into(),
                action: "delete".into(),
                encoding: String::new(),
                content: String::new(),
                executable: false,
            },
            DeltaFile {
                path: "src/a.ts".into(),
                action: "put".into(),
                encoding: "base64".into(),
                content: base64::engine::general_purpose::STANDARD.encode("export const a = 2;\n"),
                executable: false,
            },
            DeltaFile {
                path: "bin/run.sh".into(),
                action: "put".into(),
                encoding: "base64".into(),
                content: base64::engine::general_purpose::STANDARD.encode("#!/bin/sh\n"),
                executable: true,
            },
        ];

        let tree2 = apply_delta_to_cached_tree(&tree1, &cache, "TryBolster-ai/berd", sha2, &deltas)
            .unwrap();

        assert!(!tree2.join("src/remove.ts").exists());
        assert_eq!(
            fs::read_to_string(tree2.join("src/a.ts")).unwrap(),
            "export const a = 2;\n"
        );
        assert!(is_executable(&tree2.join("bin/run.sh")));
        assert!(cached_tree_if_ready(&cache, "TryBolster-ai/berd", sha2).is_some());
    }

    #[test]
    fn pull_latest_merges_clean_updates_and_marks_conflicts() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ws");
        let base_dir = root.join("base");
        let parent_dir = root.join("parent");
        let work_dir = root.join("work");
        let new_base_dir = tmp.path().join("new-base");

        fs::create_dir_all(base_dir.join("src")).unwrap();
        fs::write(base_dir.join(".gitignore"), "node_modules/\n").unwrap();
        fs::write(base_dir.join("src/unchanged.ts"), "export const a = 1;\n").unwrap();
        fs::write(base_dir.join("src/deleted.ts"), "old\n").unwrap();
        fs::write(
            base_dir.join("src/merge.ts"),
            "line1\nline2\nline3\nline4\nline5\n",
        )
        .unwrap();
        fs::write(base_dir.join("src/conflict.ts"), "title = old\n").unwrap();
        fs::write(base_dir.join("src/bin.dat"), b"\x00\x01\x02").unwrap();

        clone_or_copy_tree(&base_dir, &work_dir).unwrap();
        clone_or_copy_tree(&base_dir, &parent_dir).unwrap();
        write_meta(
            &root,
            &HqWorkspaceMeta {
                repo: "TryBolster-ai/berd".into(),
                branch: "hq/berd/test".into(),
                base_branch: "main".into(),
                base_sha: "aaa111".into(),
                parent_sha: "sent999".into(),
                sent_sha: Some("sent999".into()),
            },
        )
        .unwrap();

        // Local edits in work_dir + untracked ignored node_modules.
        fs::write(
            work_dir.join("src/merge.ts"),
            "line1-local\nline2\nline3\nline4\nline5\n",
        )
        .unwrap();
        fs::write(work_dir.join("src/conflict.ts"), "title = local\n").unwrap();
        fs::write(work_dir.join("src/bin.dat"), b"\x00local").unwrap();
        fs::write(work_dir.join("src/mine.ts"), "export const mine = true;\n").unwrap();
        fs::create_dir_all(work_dir.join("node_modules/pkg")).unwrap();
        fs::write(work_dir.join("node_modules/pkg/index.js"), "keep").unwrap();

        // Up-to-date fast path.
        let noop = apply_pull_latest_tree(&root, &base_dir, "aaa111").unwrap();
        assert!(!noop.updated);
        assert_eq!(noop.updated_files, 0);
        assert!(noop.conflicts.is_empty());

        // New upstream main snapshot.
        fs::create_dir_all(new_base_dir.join("src")).unwrap();
        fs::write(new_base_dir.join(".gitignore"), "node_modules/\n").unwrap();
        fs::write(
            new_base_dir.join("src/unchanged.ts"),
            "export const a = 2;\n",
        )
        .unwrap();
        fs::write(
            new_base_dir.join("src/added.ts"),
            "export const fresh = 1;\n",
        )
        .unwrap();
        fs::write(
            new_base_dir.join("src/merge.ts"),
            "line1\nline2\nline3\nline4\nline5-upstream\n",
        )
        .unwrap();
        fs::write(new_base_dir.join("src/conflict.ts"), "title = upstream\n").unwrap();
        fs::write(new_base_dir.join("src/bin.dat"), b"\x00upstream").unwrap();

        let pulled = apply_pull_latest_tree(&root, &new_base_dir, "bbb222").unwrap();
        assert!(pulled.updated);
        assert_eq!(pulled.previous_base_sha, "aaa111");
        assert_eq!(pulled.base_sha, "bbb222");
        assert_eq!(pulled.updated_files, 3); // added.ts, deleted.ts, unchanged.ts
        assert_eq!(pulled.merged_files, 1); // merge.ts
        assert_eq!(pulled.conflicts, vec!["src/bin.dat", "src/conflict.ts"]);

        // Clean upstream updates applied; ignored and local-only files preserved.
        assert_eq!(
            fs::read_to_string(work_dir.join("src/unchanged.ts")).unwrap(),
            "export const a = 2;\n"
        );
        assert_eq!(
            fs::read_to_string(work_dir.join("src/added.ts")).unwrap(),
            "export const fresh = 1;\n"
        );
        assert!(!work_dir.join("src/deleted.ts").exists());
        assert_eq!(
            fs::read_to_string(work_dir.join("src/mine.ts")).unwrap(),
            "export const mine = true;\n"
        );
        assert_eq!(
            fs::read_to_string(work_dir.join("node_modules/pkg/index.js")).unwrap(),
            "keep"
        );

        // Non-overlapping 3-way text merge succeeded cleanly.
        assert_eq!(
            fs::read_to_string(work_dir.join("src/merge.ts")).unwrap(),
            "line1-local\nline2\nline3\nline4\nline5-upstream\n"
        );

        // Overlapping text conflict wrote standard conflict markers; binary conflict kept local.
        let marked = fs::read_to_string(work_dir.join("src/conflict.ts")).unwrap();
        assert!(marked
            .contains("<<<<<<< local\ntitle = local\n=======\ntitle = upstream\n>>>>>>> main\n"));
        assert_eq!(
            fs::read(work_dir.join("src/bin.dat")).unwrap(),
            b"\x00local"
        );

        // Metadata and parent snapshot rebased cleanly; sent_sha preserved.
        let meta = read_meta(&root).unwrap();
        assert_eq!(meta.base_sha, "bbb222");
        assert_eq!(meta.parent_sha, "bbb222");
        assert_eq!(meta.sent_sha.as_deref(), Some("sent999"));
        assert!(!root.join("parent").exists());

        // Workspace diff against new base excludes upstream-only files (unchanged.ts, added.ts, deleted.ts).
        let diff_paths: Vec<String> = workspace_changes_for_work_dir(&work_dir, false)
            .unwrap()
            .into_iter()
            .map(|c| c.path)
            .collect();
        assert_eq!(
            diff_paths,
            vec![
                "src/bin.dat",
                "src/conflict.ts",
                "src/merge.ts",
                "src/mine.ts"
            ]
        );
    }
}
