//! How a project is tried out, as it says itself in `.bolster/try.json`:
//!
//! ```json
//! { "run": ["bash", "scripts/try-in-hq.sh"], "url": "http://127.0.0.1:1540" }
//! ```
//!
//! `run` is a program and what it is given, without a shell, started in the top folder of
//! the project. It has to stay while the project is tried and to end what it started when it
//! is ended. `url` is where the project shows itself then, on this computer only.

use serde::Deserialize;
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;
use url::Url;

const FILE: &str = ".bolster/try.json";
const MAX_BYTES: u64 = 64 * 1024;
/// On this computer a port answers or refuses at once.
const ANSWER_LIMIT: Duration = Duration::from_millis(300);

#[derive(Deserialize)]
struct Written {
    run: Vec<String>,
    url: String,
}

#[derive(Debug)]
pub(super) struct Plan {
    pub run: Vec<String>,
    pub url: String,
    addresses: Vec<SocketAddr>,
}

impl Plan {
    pub fn is_there(folder: &Path) -> bool {
        file(folder).is_file()
    }

    pub fn of(folder: &Path) -> Result<Self, String> {
        let mut text = String::new();
        std::fs::File::open(file(folder))
            .and_then(|file| file.take(MAX_BYTES).read_to_string(&mut text))
            .map_err(|_| format!("This project does not say how to try it: {FILE} is missing"))?;
        Self::from_text(&text).map_err(|why| format!("{FILE} cannot be used: {why}"))
    }

    fn from_text(text: &str) -> Result<Self, String> {
        let Written { run, url } = serde_json::from_str(text).map_err(|error| error.to_string())?;
        if run.first().is_none_or(|program| program.trim().is_empty()) {
            return Err("“run” names no program".to_string());
        }
        let url = Url::parse(&url).map_err(|error| format!("“url”: {error}"))?;
        // It is shown as the change, beside the conversation or in the person's browser, so it
        // cannot be anywhere else.
        let hosts: &[IpAddr] = match url.host_str() {
            _ if url.scheme() != "http" || !url.username().is_empty() => &[],
            Some("127.0.0.1") => &[IpAddr::V4(Ipv4Addr::LOCALHOST)],
            Some("localhost") => &[
                IpAddr::V4(Ipv4Addr::LOCALHOST),
                IpAddr::V6(Ipv6Addr::LOCALHOST),
            ],
            _ => &[],
        };
        let port = url.port_or_known_default().unwrap_or_default();
        if hosts.is_empty() || port == 0 {
            return Err("“url” has to start with http://127.0.0.1 or http://localhost".to_string());
        }
        Ok(Self {
            run,
            addresses: hosts.iter().map(|ip| SocketAddr::new(*ip, port)).collect(),
            // As it was understood here, so that a browser does not read it another way.
            url: url.to_string(),
        })
    }

    pub fn port(&self) -> u16 {
        self.addresses[0].port()
    }

    /// Whether a program answers at the address.
    pub fn answers(&self) -> bool {
        self.addresses.iter().any(|address| {
            TcpStream::connect_timeout(address, ANSWER_LIMIT)
                // The system can give our side the same port, and then we answer ourselves.
                .is_ok_and(|stream| stream.local_addr().ok() != stream.peer_addr().ok())
        })
    }
}

fn file(folder: &Path) -> PathBuf {
    folder.join(FILE)
}

#[cfg(test)]
mod tests {
    use super::Plan;

    fn plan(run: &str, url: &str) -> Result<Plan, String> {
        Plan::from_text(&format!(r#"{{ "run": {run}, "url": "{url}" }}"#))
    }

    #[test]
    fn says_what_runs_and_where_it_shows() {
        let found = plan(
            r#"["bash", "scripts/try in hq.sh"]"#,
            "http://127.0.0.1:1540/start",
        )
        .unwrap();
        assert_eq!(found.run, ["bash", "scripts/try in hq.sh"]);
        assert_eq!(found.url, "http://127.0.0.1:1540/start");
        assert_eq!(found.port(), 1540);
        assert_eq!(plan(r#"["x"]"#, "http://localhost").unwrap().port(), 80);
    }

    #[test]
    fn shows_only_what_is_on_this_computer() {
        for url in [
            "https://127.0.0.1:1540",
            "http://0.0.0.0:1540",
            "http://192.168.0.4:1540",
            "http://example.com",
            "http://localhost.example.com:1540",
            "http://127.0.0.1@example.com",
            "http://someone@127.0.0.1:1540",
            "file:///etc/hosts",
            "javascript:alert(1)",
            "127.0.0.1:1540",
            "http://127.0.0.1:0",
        ] {
            assert!(plan(r#"["x"]"#, url).is_err(), "{url}");
        }
    }

    #[test]
    fn says_what_is_wrong() {
        assert!(plan("[]", "http://127.0.0.1:1540").is_err());
        assert!(plan(r#"[" "]"#, "http://127.0.0.1:1540").is_err());
        assert!(plan(r#""rm -rf /""#, "http://127.0.0.1:1540").is_err());
        assert!(Plan::from_text("{").is_err());
        let folder = tempfile::tempdir().unwrap();
        assert!(!Plan::is_there(folder.path()));
        assert!(Plan::of(folder.path()).unwrap_err().contains("is missing"));
    }

    #[test]
    fn this_project_can_be_tried() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let plan = Plan::of(&root).unwrap();
        assert!(root.join(&plan.run[1]).is_file());
    }
}
