//! Persistent local workspace store and isolated Federated Git Brain commands for Bolster HQ.

use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

const BOLSTER_HQ_DIR: &str = "bolster-hq";
const WORKSPACE_FILE: &str = "workspace.json";
const BRAINS_DIR: &str = "brains";
const MAX_WORKSPACE_BYTES: usize = 16 * 1024 * 1024;
const MAX_SEARCH_HITS: usize = 25;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainRememberRequest {
    pub repo_id: String,
    pub rel_path: String,
    pub title: String,
    pub content: String,
    pub author: String,
    pub commit_message: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrainCommitResult {
    pub repo_id: String,
    pub rel_path: String,
    pub commit_hash: String,
    pub committed_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainSearchRequest {
    pub query: String,
    pub allowed_repo_ids: Vec<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrainSearchHit {
    pub repo_id: String,
    pub rel_path: String,
    pub title: String,
    pub snippet: String,
    pub score: usize,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrainCommitEntry {
    pub hash: String,
    pub author: String,
    pub date: String,
    pub message: String,
}

fn validate_repo_id(repo_id: &str) -> Result<String, String> {
    let trimmed = repo_id.trim();
    if trimmed.is_empty() || trimmed.len() > 80 {
        return Err("Invalid brain repository id".to_string());
    }
    if !trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Brain repository id may only contain letters, digits, '-' or '_'".to_string());
    }
    Ok(trimmed.to_string())
}

fn validate_rel_markdown_path(rel_path: &str) -> Result<PathBuf, String> {
    let trimmed = rel_path.trim().trim_start_matches('/');
    if trimmed.is_empty() || trimmed.len() > 240 {
        return Err("Invalid relative markdown path".to_string());
    }
    let path = Path::new(trimmed);
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => normalized.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Path traversal is not allowed in brain paths".to_string());
            }
        }
    }
    if normalized.as_os_str().is_empty() {
        return Err("Relative markdown path cannot be empty".to_string());
    }
    let is_md = normalized
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"));
    if !is_md {
        normalized.set_extension("md");
    }
    Ok(normalized)
}

fn bolster_hq_root(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("Failed to resolve app data dir: {err}"))?;
    Ok(app_data.join(BOLSTER_HQ_DIR))
}

fn load_workspace_from_root(root: &Path) -> Result<Option<String>, String> {
    let path = root.join(WORKSPACE_FILE);
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path)
        .map_err(|err| format!("Failed to read Bolster HQ workspace: {err}"))?;
    Ok(Some(raw))
}

fn save_workspace_to_root(root: &Path, payload: &str) -> Result<(), String> {
    if payload.len() > MAX_WORKSPACE_BYTES {
        return Err("Bolster HQ workspace payload exceeds 16 MB safety limit".to_string());
    }
    fs::create_dir_all(root)
        .map_err(|err| format!("Failed to create Bolster HQ directory: {err}"))?;
    let tmp_path = root.join(format!("{WORKSPACE_FILE}.tmp"));
    let final_path = root.join(WORKSPACE_FILE);
    fs::write(&tmp_path, payload)
        .map_err(|err| format!("Failed to stage Bolster HQ workspace: {err}"))?;
    fs::rename(&tmp_path, &final_path)
        .map_err(|err| format!("Failed to commit Bolster HQ workspace: {err}"))?;
    Ok(())
}

fn run_git_in_repo(repo_dir: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .current_dir(repo_dir)
        .args(args)
        .output()
        .map_err(|err| format!("Failed to invoke git: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("git {} failed: {}", args.join(" "), stderr.trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn ensure_isolated_git_repo(repo_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(repo_dir)
        .map_err(|err| format!("Failed to create brain repository directory: {err}"))?;
    if !repo_dir.join(".git").exists() {
        let _ = run_git_in_repo(repo_dir, &["init", "-b", "main"])
            .or_else(|_| run_git_in_repo(repo_dir, &["init"]));
    }
    Ok(())
}

fn remember_in_root(
    root: &Path,
    request: &BrainRememberRequest,
) -> Result<BrainCommitResult, String> {
    let repo_id = validate_repo_id(&request.repo_id)?;
    let rel_path = validate_rel_markdown_path(&request.rel_path)?;
    let repo_dir = root.join(BRAINS_DIR).join(&repo_id);
    ensure_isolated_git_repo(&repo_dir)?;

    let full_path = repo_dir.join(&rel_path);
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Failed to create brain folder: {err}"))?;
    }

    let committed_at = Utc::now().to_rfc3339();
    let safe_title = request.title.replace('\n', " ").trim().to_string();
    let safe_author = request.author.replace('\n', " ").trim().to_string();
    let document = format!(
        "---\ntitle: \"{}\"\nauthor: \"{}\"\nrepo: \"{}\"\nupdated_at: \"{}\"\n---\n\n# {}\n\n{}\n",
        safe_title.replace('"', "\\\""),
        safe_author.replace('"', "\\\""),
        repo_id,
        committed_at,
        safe_title,
        request.content.trim()
    );
    fs::write(&full_path, document)
        .map_err(|err| format!("Failed to write brain document: {err}"))?;

    let rel_str = rel_path.to_string_lossy().replace('\\', "/");
    let commit_msg = request
        .commit_message
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("brain({repo_id}): update {rel_str}"));

    let commit_hash = match run_git_in_repo(&repo_dir, &["add", "--", &rel_str]) {
        Ok(_) => {
            let _ = run_git_in_repo(
                &repo_dir,
                &[
                    "-c",
                    "user.name=Bolster HQ Brain",
                    "-c",
                    "user.email=brain@bolster.ai",
                    "commit",
                    "--allow-empty",
                    "-m",
                    &commit_msg,
                ],
            );
            run_git_in_repo(&repo_dir, &["rev-parse", "--short", "HEAD"])
                .unwrap_or_else(|_| "local".to_string())
        }
        Err(_) => "local".to_string(),
    };

    Ok(BrainCommitResult {
        repo_id,
        rel_path: rel_str,
        commit_hash,
        committed_at,
    })
}

fn collect_markdown_files(base: &Path, dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n == ".git")
        {
            continue;
        }
        if path.is_dir() {
            collect_markdown_files(base, &path, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("md"))
        {
            if let Ok(rel) = path.strip_prefix(base) {
                out.push(rel.to_path_buf());
            }
        }
    }
}

fn extract_title(raw: &str, fallback: &str) -> String {
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("# ") {
            let candidate = rest.trim();
            if !candidate.is_empty() {
                return candidate.to_string();
            }
        }
    }
    fallback.to_string()
}

fn build_snippet(raw: &str, terms: &[String]) -> String {
    let body = raw
        .lines()
        .filter(|line| {
            let t = line.trim();
            !t.is_empty() && t != "---" && !t.starts_with("title:") && !t.starts_with("updated_at:")
        })
        .collect::<Vec<_>>()
        .join(" ");
    let lower = body.to_lowercase();
    for term in terms {
        if let Some(idx) = lower.find(term) {
            let start = body
                .char_indices()
                .map(|(i, _)| i)
                .take_while(|&i| i <= idx.saturating_sub(40))
                .last()
                .unwrap_or(0);
            let slice: String = body[start..].chars().take(180).collect();
            return slice.trim().to_string();
        }
    }
    body.chars()
        .take(180)
        .collect::<String>()
        .trim()
        .to_string()
}

fn search_in_root(
    root: &Path,
    request: &BrainSearchRequest,
) -> Result<Vec<BrainSearchHit>, String> {
    let terms: Vec<String> = request
        .query
        .split_whitespace()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    let limit = request
        .limit
        .unwrap_or(MAX_SEARCH_HITS)
        .min(MAX_SEARCH_HITS);
    let mut hits = Vec::new();

    for raw_repo_id in &request.allowed_repo_ids {
        let Ok(repo_id) = validate_repo_id(raw_repo_id) else {
            continue;
        };
        let repo_dir = root.join(BRAINS_DIR).join(&repo_id);
        if !repo_dir.exists() {
            continue;
        }
        let mut files = Vec::new();
        collect_markdown_files(&repo_dir, &repo_dir, &mut files);
        for rel in files {
            let full = repo_dir.join(&rel);
            let Ok(raw) = fs::read_to_string(&full) else {
                continue;
            };
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            let lower = raw.to_lowercase();
            let path_lower = rel_str.to_lowercase();
            let mut score = 0usize;
            for term in &terms {
                if path_lower.contains(term) {
                    score += 4;
                }
                score += lower.matches(term.as_str()).count();
            }
            if score > 0 {
                let title = extract_title(&raw, &rel_str);
                let snippet = build_snippet(&raw, &terms);
                hits.push(BrainSearchHit {
                    repo_id: repo_id.clone(),
                    rel_path: rel_str,
                    title,
                    snippet,
                    score,
                });
            }
        }
    }

    hits.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.rel_path.cmp(&b.rel_path))
    });
    hits.truncate(limit);
    Ok(hits)
}

fn list_commits_in_root(
    root: &Path,
    repo_id: &str,
    limit: usize,
) -> Result<Vec<BrainCommitEntry>, String> {
    let repo_id = validate_repo_id(repo_id)?;
    let repo_dir = root.join(BRAINS_DIR).join(&repo_id);
    if !repo_dir.join(".git").exists() {
        return Ok(Vec::new());
    }
    let limit_arg = limit.clamp(1, 50).to_string();
    let raw = match run_git_in_repo(
        &repo_dir,
        &["log", "-n", &limit_arg, "--pretty=format:%h\t%an\t%cs\t%s"],
    ) {
        Ok(out) => out,
        Err(_) => return Ok(Vec::new()),
    };
    let mut entries = Vec::new();
    for line in raw.lines() {
        let mut parts = line.splitn(4, '\t');
        if let (Some(hash), Some(author), Some(date), Some(message)) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        {
            entries.push(BrainCommitEntry {
                hash: hash.to_string(),
                author: author.to_string(),
                date: date.to_string(),
                message: message.to_string(),
            });
        }
    }
    Ok(entries)
}

#[tauri::command]
pub fn bolster_hq_load_workspace(app: AppHandle) -> Result<Option<String>, String> {
    let root = bolster_hq_root(&app)?;
    load_workspace_from_root(&root)
}

#[tauri::command]
pub fn bolster_hq_save_workspace(app: AppHandle, payload: String) -> Result<(), String> {
    let root = bolster_hq_root(&app)?;
    save_workspace_to_root(&root, &payload)
}

#[tauri::command]
pub fn bolster_hq_brain_remember(
    app: AppHandle,
    request: BrainRememberRequest,
) -> Result<BrainCommitResult, String> {
    let root = bolster_hq_root(&app)?;
    remember_in_root(&root, &request)
}

#[tauri::command]
pub fn bolster_hq_brain_search(
    app: AppHandle,
    request: BrainSearchRequest,
) -> Result<Vec<BrainSearchHit>, String> {
    let root = bolster_hq_root(&app)?;
    search_in_root(&root, &request)
}

#[tauri::command]
pub fn bolster_hq_brain_list_commits(
    app: AppHandle,
    repo_id: String,
    limit: Option<usize>,
) -> Result<Vec<BrainCommitEntry>, String> {
    let root = bolster_hq_root(&app)?;
    list_commits_in_root(&root, &repo_id, limit.unwrap_or(15))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn workspace_round_trips_atomically() {
        let dir = tempdir().expect("tempdir");
        assert_eq!(load_workspace_from_root(dir.path()).unwrap(), None);
        save_workspace_to_root(dir.path(), r#"{"version":1,"theme":"dark"}"#).unwrap();
        let loaded = load_workspace_from_root(dir.path()).unwrap();
        assert_eq!(loaded.as_deref(), Some(r#"{"version":1,"theme":"dark"}"#));
    }

    #[test]
    fn rejects_path_traversal_and_invalid_repo_ids() {
        assert!(validate_repo_id("../escape").is_err());
        assert!(validate_repo_id("brain public").is_err());
        assert!(validate_repo_id("brain-finance").is_ok());

        assert!(validate_rel_markdown_path("../secret.md").is_err());
        assert!(validate_rel_markdown_path("a/../../b.md").is_err());
        assert_eq!(
            validate_rel_markdown_path("decisions/q1-pricing").unwrap(),
            PathBuf::from("decisions/q1-pricing.md")
        );
    }

    #[test]
    fn federated_brain_enforces_repo_isolation_on_search_and_commits() {
        let dir = tempdir().expect("tempdir");

        let pub_commit = remember_in_root(
            dir.path(),
            &BrainRememberRequest {
                repo_id: "brain-public".to_string(),
                rel_path: "decisions/checkout-v3.md".to_string(),
                title: "Checkout v3 Annual Billing".to_string(),
                content: "Default billing toggle to annual with 20 percent savings.".to_string(),
                author: "Sarah Chen".to_string(),
                commit_message: Some("Record checkout v3 decision".to_string()),
            },
        )
        .expect("public remember");
        assert!(!pub_commit.commit_hash.is_empty());

        remember_in_root(
            dir.path(),
            &BrainRememberRequest {
                repo_id: "brain-finance".to_string(),
                rel_path: "payroll/executive-comp.md".to_string(),
                title: "Executive Compensation Confidential".to_string(),
                content: "Annual bonus targets and confidential runway projection.".to_string(),
                author: "Priya Patel".to_string(),
                commit_message: Some("Update executive compensation".to_string()),
            },
        )
        .expect("finance remember");

        // Regular employee searching only brain-public MUST NOT see brain-finance hits.
        let public_hits = search_in_root(
            dir.path(),
            &BrainSearchRequest {
                query: "annual confidential".to_string(),
                allowed_repo_ids: vec!["brain-public".to_string()],
                limit: Some(10),
            },
        )
        .expect("public search");
        assert_eq!(public_hits.len(), 1);
        assert_eq!(public_hits[0].repo_id, "brain-public");

        // Exec authorized for both repos sees both hits.
        let exec_hits = search_in_root(
            dir.path(),
            &BrainSearchRequest {
                query: "annual".to_string(),
                allowed_repo_ids: vec!["brain-public".to_string(), "brain-finance".to_string()],
                limit: Some(10),
            },
        )
        .expect("exec search");
        assert_eq!(exec_hits.len(), 2);

        let commits = list_commits_in_root(dir.path(), "brain-public", 10).expect("commits");
        assert!(!commits.is_empty());
        assert_eq!(commits[0].message, "Record checkout v3 decision");
    }
}
