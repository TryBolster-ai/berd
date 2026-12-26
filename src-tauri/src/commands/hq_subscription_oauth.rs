use serde::Serialize;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

struct PendingLoopback {
    rx: Option<oneshot::Receiver<Result<String, String>>>,
    handle: JoinHandle<()>,
}

static LOOPBACKS: LazyLock<Mutex<HashMap<String, PendingLoopback>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HqOauthLoopback {
    pub listener_id: String,
    pub port: u16,
}

const SUCCESS_HTML: &str = r#"<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Bolster HQ — Subscription Connected</title>
    <style>
      body {
        font-family: system-ui, -apple-system, sans-serif;
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100vh;
        margin: 0;
        background: #141413;
        color: #f4f3ee;
      }
      .card { text-align: center; padding: 2.5rem; max-width: 420px; }
      .badge {
        display: inline-flex;
        width: 44px;
        height: 44px;
        border-radius: 11px;
        background: #E9F518;
        color: #111;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        font-size: 22px;
        margin-bottom: 1rem;
      }
      h1 { font-size: 1.35rem; margin: 0 0 0.5rem; }
      p { color: #a8a69e; font-size: 0.92rem; margin: 0; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="badge">B</div>
      <h1>Subscription connected to Bolster HQ</h1>
      <p>Saving to your company Vault. You can close this browser tab and return to Bolster HQ.</p>
    </div>
    <script>setTimeout(() => window.close(), 1600);</script>
  </body>
</html>"#;

/// Reserves a temporary loopback HTTP listener on `127.0.0.1` (fixed port such as `1455` for
/// OpenAI Codex OAuth, or `0` for an ephemeral port for Google Gemini OAuth) to catch the
/// browser OAuth redirect in 1 click and forward the callback URL to Bolster HQ's central Vault.
#[tauri::command]
pub async fn hq_reserve_oauth_loopback(port: Option<u16>) -> Result<HqOauthLoopback, String> {
    let bind_port = port.unwrap_or(0);
    let addr = SocketAddr::from(([127, 0, 0, 1], bind_port));
    let listener = TcpListener::bind(addr).await.map_err(|e| {
        if bind_port > 0 {
            format!(
                "Could not listen on localhost:{bind_port} ({e}). Close any other sign-in using port {bind_port} or paste the callback URL manually."
            )
        } else {
            format!("Could not start local OAuth callback listener: {e}")
        }
    })?;
    let actual_port = listener
        .local_addr()
        .map_err(|e| format!("Could not read local callback port: {e}"))?
        .port();
    let listener_id = format!("oauth-{}-{}", actual_port, uuid::Uuid::new_v4());
    let (tx, rx) = oneshot::channel::<Result<String, String>>();

    let handle = tokio::spawn(async move {
        let wait = async {
            loop {
                let (mut stream, _) = listener
                    .accept()
                    .await
                    .map_err(|e| format!("OAuth callback connection failed: {e}"))?;
                let mut buf = vec![0u8; 8192];
                let n = stream.read(&mut buf).await.unwrap_or(0);
                if n == 0 {
                    continue;
                }
                let req_text = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_text.lines().next().unwrap_or("");
                let raw_path = first_line.split_whitespace().nth(1).unwrap_or("/");
                if raw_path.starts_with("/favicon") {
                    let _ = stream
                        .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                        .await;
                    continue;
                }
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    SUCCESS_HTML.len(),
                    SUCCESS_HTML
                );
                let _ = stream.write_all(response.as_bytes()).await;
                let _ = stream.shutdown().await;
                let host = if bind_port == 1455 {
                    "localhost"
                } else {
                    "127.0.0.1"
                };
                return Ok(format!("http://{host}:{actual_port}{raw_path}"));
            }
        };

        let outcome = match tokio::time::timeout(Duration::from_secs(300), wait).await {
            Ok(res) => res,
            Err(_) => Err("Sign-in timed out after 5 minutes".to_string()),
        };
        let _ = tx.send(outcome);
    });

    if let Ok(mut guard) = LOOPBACKS.lock() {
        guard.insert(
            listener_id.clone(),
            PendingLoopback {
                rx: Some(rx),
                handle,
            },
        );
    }

    Ok(HqOauthLoopback {
        listener_id,
        port: actual_port,
    })
}

#[tauri::command]
pub async fn hq_wait_oauth_loopback(listener_id: String) -> Result<String, String> {
    let rx = {
        let mut guard = LOOPBACKS
            .lock()
            .map_err(|_| "Loopback state lock poisoned".to_string())?;
        guard
            .get_mut(&listener_id)
            .and_then(|entry| entry.rx.take())
            .ok_or_else(|| "OAuth listener is no longer active".to_string())?
    };
    let result = rx
        .await
        .map_err(|_| "OAuth sign-in was cancelled".to_string())?;
    if let Ok(mut guard) = LOOPBACKS.lock() {
        guard.remove(&listener_id);
    }
    result
}

#[tauri::command]
pub async fn hq_cancel_oauth_loopback(listener_id: String) -> Result<(), String> {
    if let Ok(mut guard) = LOOPBACKS.lock() {
        if let Some(entry) = guard.remove(&listener_id) {
            entry.handle.abort();
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionUsageBucket {
    pub id: String,
    pub label: String,
    pub window: String,
    pub remaining_percent: u8,
    pub resets_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionUsageGroup {
    pub name: String,
    pub model_hint: Option<String>,
    pub buckets: Vec<SubscriptionUsageBucket>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSubscriptionUsage {
    pub provider: String,
    pub plan_label: Option<String>,
    pub groups: Vec<SubscriptionUsageGroup>,
    pub fetched_at_ms: u64,
}

fn now_epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn clamp_pct(value: f64) -> u8 {
    if !value.is_finite() {
        return 0;
    }
    value.round().clamp(0.0, 100.0) as u8
}

fn find_cli_binary(name: &str) -> Option<std::path::PathBuf> {
    let mut candidates = Vec::new();
    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join(".local/bin").join(name));
        candidates.push(home.join("bin").join(name));
    }
    candidates.push(std::path::PathBuf::from("/opt/homebrew/bin").join(name));
    candidates.push(std::path::PathBuf::from("/usr/local/bin").join(name));
    candidates.push(std::path::PathBuf::from("/usr/bin").join(name));
    for path in candidates {
        if path.is_file() {
            return Some(path);
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn normalize_bucket_label(raw_name: &str, window: &str) -> String {
    match window {
        "weekly" => "Weekly limit".to_string(),
        "5h" => "5h limit".to_string(),
        "24h" => "24h limit".to_string(),
        _ => {
            let lower = raw_name.to_ascii_lowercase();
            if lower.contains("weekly") {
                "Weekly limit".to_string()
            } else if lower.contains("five hour")
                || lower.contains("5h")
                || lower.contains("5-hour")
            {
                "5h limit".to_string()
            } else {
                raw_name.trim_end_matches(" Remaining").to_string()
            }
        }
    }
}

async fn fetch_antigravity_usage() -> Result<Option<LocalSubscriptionUsage>, String> {
    let Some(agy_bin) = find_cli_binary("agy") else {
        return Ok(None);
    };
    let output = tokio::time::timeout(
        Duration::from_secs(12),
        tokio::process::Command::new(agy_bin)
            .args(["usage", "--json"])
            .output(),
    )
    .await
    .map_err(|_| "Antigravity usage check timed out".to_string())?
    .map_err(|e| format!("Could not run agy usage: {e}"))?;

    if !output.status.success() {
        return Ok(None);
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let json_line = stdout
        .lines()
        .rev()
        .find(|line| line.trim_start().starts_with('{'))
        .unwrap_or(stdout.trim());
    let parsed: serde_json::Value = serde_json::from_str(json_line)
        .map_err(|e| format!("Could not parse agy usage JSON: {e}"))?;

    let Some(groups_arr) = parsed
        .pointer("/command/data/groups")
        .and_then(|v| v.as_array())
    else {
        return Ok(None);
    };

    let mut groups = Vec::new();
    for g in groups_arr {
        let name = g
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Models")
            .to_string();
        let lower_name = name.to_ascii_lowercase();
        let model_hint = if lower_name.contains("gemini") {
            Some("gemini".to_string())
        } else if lower_name.contains("claude") || lower_name.contains("gpt") {
            Some("third-party".to_string())
        } else {
            None
        };
        let mut buckets = Vec::new();
        if let Some(b_arr) = g.get("buckets").and_then(|v| v.as_array()) {
            for b in b_arr {
                let Some(rem_frac) = b.get("remaining_fraction").and_then(|v| v.as_f64()) else {
                    continue;
                };
                let id = b
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("limit")
                    .to_string();
                let raw_name = b.get("name").and_then(|v| v.as_str()).unwrap_or("Limit");
                let window = b
                    .get("window")
                    .and_then(|v| v.as_str())
                    .unwrap_or("other")
                    .to_string();
                let resets_at = b
                    .get("reset_time")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(str::to_string);
                buckets.push(SubscriptionUsageBucket {
                    id,
                    label: normalize_bucket_label(raw_name, &window),
                    window,
                    remaining_percent: clamp_pct(rem_frac * 100.0),
                    resets_at,
                });
            }
        }
        if !buckets.is_empty() {
            groups.push(SubscriptionUsageGroup {
                name,
                model_hint,
                buckets,
            });
        }
    }

    Ok(Some(LocalSubscriptionUsage {
        provider: "antigravity".to_string(),
        plan_label: Some("Antigravity".to_string()),
        groups,
        fetched_at_ms: now_epoch_ms(),
    }))
}

fn read_local_claude_oauth_token() -> Option<(String, Option<String>)> {
    let mut raw_json = String::new();
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("security")
            .args([
                "find-generic-password",
                "-s",
                "Claude Code-credentials",
                "-w",
            ])
            .output()
        {
            if out.status.success() {
                raw_json = String::from_utf8_lossy(&out.stdout).trim().to_string();
            }
        }
    }
    if raw_json.is_empty() {
        if let Some(home) = dirs::home_dir() {
            let cred_file = home.join(".claude").join(".credentials.json");
            if let Ok(contents) = std::fs::read_to_string(cred_file) {
                raw_json = contents;
            }
        }
    }
    if raw_json.is_empty() {
        return None;
    }
    let parsed: serde_json::Value = serde_json::from_str(&raw_json).ok()?;
    let oauth = parsed.get("claudeAiOauth").unwrap_or(&parsed);
    let token = oauth
        .get("accessToken")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())?
        .to_string();
    let sub_type = oauth
        .get("subscriptionType")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| format!("Claude {}", capitalize_first(s)));
    Some((token, sub_type))
}

fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

async fn fetch_claude_usage() -> Result<Option<LocalSubscriptionUsage>, String> {
    let Some((token, plan_label)) = tokio::task::spawn_blocking(read_local_claude_oauth_token)
        .await
        .map_err(|e| format!("Claude credential read failed: {e}"))?
    else {
        return Ok(None);
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Could not start HTTP client: {e}"))?;
    let res = client
        .get("https://api.anthropic.com/api/oauth/usage")
        .bearer_auth(token)
        .header("anthropic-beta", "oauth-2025-04-20")
        .header("User-Agent", "claude-code/2.0")
        .send()
        .await
        .map_err(|e| format!("Could not query Claude subscription usage: {e}"))?;
    if !res.status().is_success() {
        return Ok(None);
    }
    let data: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Invalid Claude usage response: {e}"))?;

    let mut buckets = Vec::new();
    let push_win = |buckets: &mut Vec<SubscriptionUsageBucket>,
                    id: &str,
                    label: &str,
                    window: &str,
                    node: Option<&serde_json::Value>| {
        let Some(obj) = node.filter(|v| v.is_object()) else {
            return;
        };
        let used = obj
            .get("utilization_precise")
            .and_then(|v| v.as_f64())
            .or_else(|| obj.get("utilization").and_then(|v| v.as_f64()));
        let Some(used_pct) = used else {
            return;
        };
        let resets_at = obj
            .get("resets_at")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string);
        buckets.push(SubscriptionUsageBucket {
            id: id.to_string(),
            label: label.to_string(),
            window: window.to_string(),
            remaining_percent: clamp_pct(100.0 - used_pct),
            resets_at,
        });
    };

    push_win(
        &mut buckets,
        "claude-weekly",
        "Weekly limit",
        "weekly",
        data.get("seven_day"),
    );
    push_win(
        &mut buckets,
        "claude-5h",
        "5h limit",
        "5h",
        data.get("five_hour"),
    );
    push_win(
        &mut buckets,
        "claude-opus",
        "Opus weekly limit",
        "weekly",
        data.get("seven_day_opus"),
    );
    push_win(
        &mut buckets,
        "claude-sonnet",
        "Sonnet weekly limit",
        "weekly",
        data.get("seven_day_sonnet"),
    );

    Ok(Some(LocalSubscriptionUsage {
        provider: "claude-acp".to_string(),
        plan_label: Some(plan_label.unwrap_or_else(|| "Claude Subscription".to_string())),
        groups: if buckets.is_empty() {
            Vec::new()
        } else {
            vec![SubscriptionUsageGroup {
                name: "Claude Models".to_string(),
                model_hint: Some("claude".to_string()),
                buckets,
            }]
        },
        fetched_at_ms: now_epoch_ms(),
    }))
}

async fn fetch_codex_usage() -> Result<Option<LocalSubscriptionUsage>, String> {
    let Some(home) = dirs::home_dir() else {
        return Ok(None);
    };
    let auth_path = home.join(".codex").join("auth.json");
    let Ok(raw) = tokio::fs::read_to_string(auth_path).await else {
        return Ok(None);
    };
    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Ok(None);
    };
    let tokens = parsed.get("tokens").unwrap_or(&parsed);
    let Some(access_token) = tokens
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    else {
        return Ok(None);
    };
    let account_id = tokens
        .get("account_id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty());

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Could not start HTTP client: {e}"))?;
    let mut req = client
        .get("https://chatgpt.com/backend-api/wham/usage")
        .bearer_auth(access_token)
        .header("User-Agent", "codex-cli");
    if let Some(acc) = account_id {
        req = req.header("ChatGPT-Account-Id", acc);
    }
    let res = req
        .send()
        .await
        .map_err(|e| format!("Could not query ChatGPT Codex usage: {e}"))?;
    if !res.status().is_success() {
        return Ok(None);
    }
    let data: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Invalid ChatGPT usage response: {e}"))?;

    let mut buckets = Vec::new();
    let push_codex_win = |buckets: &mut Vec<SubscriptionUsageBucket>,
                          id: &str,
                          fallback_label: &str,
                          node: Option<&serde_json::Value>| {
        let Some(obj) = node.filter(|v| v.is_object()) else {
            return;
        };
        let Some(used_pct) = obj.get("used_percent").and_then(|v| v.as_f64()) else {
            return;
        };
        let secs = obj
            .get("limit_window_seconds")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let (label, window) = if secs > 0 && secs <= 21_600 {
            ("5h limit".to_string(), "5h".to_string())
        } else if secs > 21_600 && secs <= 172_800 {
            ("24h limit".to_string(), "24h".to_string())
        } else if secs >= 500_000 {
            ("Weekly limit".to_string(), "weekly".to_string())
        } else {
            (fallback_label.to_string(), "other".to_string())
        };
        let resets_at = obj
            .get("reset_at")
            .and_then(|v| v.as_i64())
            .filter(|&ts| ts > 0)
            .and_then(|ts| chrono::DateTime::from_timestamp(ts, 0))
            .map(|dt| dt.to_rfc3339());
        buckets.push(SubscriptionUsageBucket {
            id: id.to_string(),
            label,
            window,
            remaining_percent: clamp_pct(100.0 - used_pct),
            resets_at,
        });
    };

    push_codex_win(
        &mut buckets,
        "codex-primary",
        "Primary limit",
        data.pointer("/rate_limit/primary_window"),
    );
    push_codex_win(
        &mut buckets,
        "codex-secondary",
        "Weekly limit",
        data.pointer("/rate_limit/secondary_window"),
    );

    let plan_label = data
        .get("plan_type")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|p| format!("ChatGPT {}", capitalize_first(p)))
        .or_else(|| Some("ChatGPT Subscription".to_string()));

    Ok(Some(LocalSubscriptionUsage {
        provider: "codex-acp".to_string(),
        plan_label,
        groups: if buckets.is_empty() {
            Vec::new()
        } else {
            vec![SubscriptionUsageGroup {
                name: "GPT Models".to_string(),
                model_hint: Some("gpt".to_string()),
                buckets,
            }]
        },
        fetched_at_ms: now_epoch_ms(),
    }))
}

/// Returns live quota remaining (`% left` and reset times) for a local subscription harness
/// (`antigravity`, `claude-acp`, or `codex-acp`).
#[tauri::command]
pub async fn hq_get_local_subscription_usage(
    provider: String,
) -> Result<Option<LocalSubscriptionUsage>, String> {
    match provider.trim() {
        "antigravity" => fetch_antigravity_usage().await,
        "claude" | "claude-acp" | "anthropic" => fetch_claude_usage().await,
        "codex" | "codex-acp" | "openai" => fetch_codex_usage().await,
        _ => Ok(None),
    }
}

/// Reads the active GitHub token from the local `gh` CLI on this Mac so an admin can import
/// full private-organization repository access into Apps → GitHub in one click.
#[tauri::command]
pub async fn hq_read_local_github_token() -> Result<String, String> {
    let gh_bin = find_cli_binary("gh").ok_or_else(|| {
        "GitHub CLI (gh) was not found on this Mac. Paste a GitHub token with private repo access instead.".to_string()
    })?;
    let output = tokio::time::timeout(
        Duration::from_secs(6),
        tokio::process::Command::new(gh_bin)
            .args(["auth", "token"])
            .output(),
    )
    .await
    .map_err(|_| "Reading local GitHub CLI token timed out".to_string())?
    .map_err(|e| format!("Could not run gh auth token: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "GitHub CLI is not signed in on this Mac (run `gh auth login` or paste a token)."
                .to_string()
        } else {
            stderr
        });
    }
    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if token.is_empty() {
        return Err("GitHub CLI returned an empty token.".to_string());
    }
    Ok(token)
}
