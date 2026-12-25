//! Which addresses and files a page may show, and what it may hand to other programs. A page
//! is somebody else's, so it never gets an address that leads into this computer or into HQ.

use super::Target;
use std::path::{Path, PathBuf};
use url::Url;

/// As much as the screens can read of a file.
const MAX_HTML: usize = 2 * 1024 * 1024;
/// What WebKit shows by itself. HTML files are not among them: opened as a file, a page could
/// run other files as scripts. The screens send their text instead.
const FILE_ENDINGS: [&str; 5] = ["pdf", "mp4", "m4v", "mov", "webm"];

/// A target that was looked at and may be shown.
#[derive(Debug, PartialEq)]
pub enum Content {
    Address(Url),
    Html(String),
    File(PathBuf),
}

impl Content {
    pub fn of(target: Target) -> Result<Self, String> {
        match target {
            Target::Url(address) => web_address(&address).map(Self::Address),
            Target::Html(text) if text.len() > MAX_HTML => {
                Err("This file is too large to show here.".to_string())
            }
            Target::Html(text) => Ok(Self::Html(text)),
            Target::File(path) => shown_file(Path::new(&path)).map(Self::File),
        }
    }
}

/// What happens when a page wants to go somewhere by itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Way {
    Open,
    /// The person's own program for it, such as Mail.
    Hand,
    Refuse,
}

/// `file:`, `asset:`, `tauri:`, `ipc:`, `berd:`, `javascript:` and every other scheme is
/// refused, also those of other programs on the computer: a page could start them.
pub fn way_of_a_page(address: &str, is_main_frame: bool) -> Way {
    let Ok(url) = Url::parse(address) else {
        return Way::Refuse;
    };
    let is_open = match url.scheme() {
        "http" | "https" => true,
        // A text of HTML is here too, with the places inside it after a "#".
        "about" => url.path() == "blank" || (!is_main_frame && url.path() == "srcdoc"),
        // How a site shows a file that it made, HQ's own stored files among them. It belongs
        // to the page that made it, so nobody else can hand one over. Without an address the
        // maker is "null".
        "blob" => match url.path().split([':', '/']).next() {
            Some("http" | "https") => true,
            Some("null") => !is_main_frame,
            _ => false,
        },
        "data" => !is_main_frame,
        "mailto" | "tel" => return Way::Hand,
        _ => false,
    };
    if is_open {
        Way::Open
    } else {
        Way::Refuse
    }
}

/// From the address field or a link in HQ. The same as a page may go to, but for `blob:`,
/// which only means something inside the page that made it.
fn web_address(address: &str) -> Result<Url, String> {
    Url::parse(address)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") || url.as_str() == "about:blank")
        .ok_or_else(|| "HQ can only show web addresses.".to_string())
}

/// WebKit keeps some ports to itself, such as 6000, because other programs than websites listen
/// there. It tells nobody: an empty page arrives in the place of the address. That was a white
/// page without a word, and somebody whose app runs on such a port could not know why.
/// `None` when what arrived is no such empty page.
pub fn why_never_opened(went_to: &str, arrived_at: &str) -> Option<String> {
    let url = Url::parse(went_to).ok()?;
    if arrived_at != "about:blank" || !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    Some(match url.port() {
        Some(port) => format!("Browsers do not open port {port}. The app needs another one."),
        None => "It was blocked.".to_string(),
    })
}

/// Links are refused, because they can lead to any other file.
fn shown_file(path: &Path) -> Result<PathBuf, String> {
    let is_shown_kind = path
        .extension()
        .and_then(|ending| ending.to_str())
        .is_some_and(|ending| FILE_ENDINGS.contains(&ending.to_ascii_lowercase().as_str()));
    let is_file = path.is_absolute()
        && path
            .symlink_metadata()
            .is_ok_and(|found| found.file_type().is_file());
    if is_shown_kind && is_file {
        Ok(path.to_path_buf())
    } else {
        Err("HQ cannot show this file.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const INTO_THE_COMPUTER_OR_HQ: [&str; 12] = [
        "",
        "example.com",
        "file:///etc/hosts",
        "FILE:///etc/hosts",
        "asset://localhost/etc/hosts",
        "tauri://localhost/",
        "ipc://localhost/open_browser_page",
        "berd://chat",
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        "about:config",
        "blob:file:///1",
    ];

    fn is_opened(address: &str) -> bool {
        Content::of(Target::Url(address.to_string())).is_ok()
    }

    #[test]
    fn opens_web_addresses() {
        for address in [
            "http://localhost:5173/settings?a=1#b",
            "https://example.com",
            "HTTPS://EXAMPLE.COM/",
            "http://name@example.com/",
            "about:blank",
        ] {
            assert!(is_opened(address), "{address}");
            assert_eq!(way_of_a_page(address, true), Way::Open, "{address}");
            assert_eq!(way_of_a_page(address, false), Way::Open, "{address}");
        }
    }

    #[test]
    fn refuses_what_leads_into_the_computer_or_hq() {
        for address in INTO_THE_COMPUTER_OR_HQ {
            assert!(!is_opened(address), "{address}");
            assert_eq!(way_of_a_page(address, true), Way::Refuse, "{address}");
            assert_eq!(way_of_a_page(address, false), Way::Refuse, "{address}");
        }
    }

    #[test]
    fn says_why_an_empty_page_came_instead() {
        let blank = "about:blank";
        let why = why_never_opened("http://localhost:6000/a", blank).unwrap();
        assert!(why.contains("port 6000"), "{why}");
        assert!(why_never_opened("https://example.com/", blank).is_some());
        // It was asked for, or a server led somewhere else.
        assert_eq!(why_never_opened(blank, blank), None);
        assert_eq!(
            why_never_opened("http://localhost:1/", "http://localhost:2/"),
            None
        );
    }

    #[test]
    fn what_a_page_made_is_shown_only_inside_that_page() {
        let made = "blob:https://example.com/1";
        assert!(!is_opened(made));
        assert_eq!(way_of_a_page(made, true), Way::Open);
        assert_eq!(way_of_a_page("BLOB:http://localhost:1/1", true), Way::Open);

        for address in ["data:text/html,a", "about:srcdoc", "blob:null/1"] {
            assert!(!is_opened(address), "{address}");
            assert_eq!(way_of_a_page(address, true), Way::Refuse, "{address}");
            assert_eq!(way_of_a_page(address, false), Way::Open, "{address}");
        }
        assert_eq!(way_of_a_page("about:blank#part", true), Way::Open);
    }

    #[test]
    fn only_mail_and_calls_go_to_other_programs() {
        for address in ["mailto:a@example.com", "MAILTO:a@example.com", "tel:+123"] {
            assert!(!is_opened(address), "{address}");
            assert_eq!(way_of_a_page(address, true), Way::Hand, "{address}");
        }
        for address in ["vscode://file/etc/hosts", "ssh://a", "facetime:a"] {
            assert_eq!(way_of_a_page(address, true), Way::Refuse, "{address}");
        }
    }

    #[test]
    fn shows_ordinary_files_of_the_kinds_it_knows() {
        let folder = tempfile::tempdir().unwrap();
        let shown = |name: &str| {
            let path = folder.path().join(name);
            Content::of(Target::File(path.to_string_lossy().into_owned())).is_ok()
        };
        for name in ["plan.pdf", "FILM.MP4", "page.html", "key"] {
            std::fs::write(folder.path().join(name), "a").unwrap();
        }
        std::fs::create_dir(folder.path().join("folder.pdf")).unwrap();
        assert!(shown("plan.pdf"));
        assert!(shown("FILM.MP4"));
        assert!(!shown("page.html"));
        assert!(!shown("key"));
        assert!(!shown("folder.pdf"));
        assert!(!shown("missing.pdf"));
        assert!(Content::of(Target::File("plan.pdf".to_string())).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_a_link_to_a_file() {
        let folder = tempfile::tempdir().unwrap();
        let link = folder.path().join("link.pdf");
        std::os::unix::fs::symlink("/etc/hosts", &link).unwrap();
        assert!(Content::of(Target::File(link.to_string_lossy().into_owned())).is_err());
    }

    #[test]
    fn has_a_limit_for_html() {
        assert!(Content::of(Target::Html("<p>".to_string())).is_ok());
        assert!(Content::of(Target::Html("a".repeat(MAX_HTML + 1))).is_err());
    }
}
