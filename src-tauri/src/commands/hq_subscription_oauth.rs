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
