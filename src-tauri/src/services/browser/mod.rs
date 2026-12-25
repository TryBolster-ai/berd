//! Web pages that lie over HQ's window, at the place the screens name.
//!
//! What a page shows and runs was written by strangers. So each one has a web view of its own
//! with no way into the app: no script, no message handler and no address scheme of HQ's, and
//! storage of its own. Two ways that look simpler do not give that. A second web view of
//! Tauri's comes with the app's message handler, changes which one is found as "main", and
//! brings HQ to the front each time. A frame in HQ's own page can reach files of the person.
//!
//! This file is what crosses between the screens and here. `pages.rs` holds the open pages and
//! decides what may be done with them, without knowing WebKit. The rest is one page on a Mac:
//!
//! - `view.rs` what it shows and where, `keys.rs` the keyboard, `picture.rs` pictures of it
//! - `follow.rs` where it may go, `ask.rs` what it may ask the person, `watch.rs` what changes
//! - `settings.rs` what its web view is made with, `words.rs` text that it wrote
//!
//! Rules that need no WebKit stand apart, so that tests can hold them: `address.rs`,
//! `news.rs`, `press.rs` and `text.rs`.

mod address;
#[cfg(target_os = "macos")]
mod ask;
#[cfg(any(test, not(target_os = "macos")))]
mod elsewhere;
#[cfg(target_os = "macos")]
mod follow;
#[cfg(target_os = "macos")]
mod keys;
mod news;
#[cfg(target_os = "macos")]
mod nobody;
mod pages;
#[cfg(target_os = "macos")]
mod picture;
mod press;
#[cfg(target_os = "macos")]
mod settings;
#[cfg(test)]
mod tests;
mod text;
#[cfg(target_os = "macos")]
mod view;
#[cfg(target_os = "macos")]
mod watch;
#[cfg(target_os = "macos")]
mod words;

pub use address::Content;
#[cfg(not(target_os = "macos"))]
pub use elsewhere::PageView;
pub use pages::{Pages, Tell, View};
use serde::{Deserialize, Serialize};
#[cfg(target_os = "macos")]
pub use view::PageView;

/// The browser of this computer.
pub type Browser = Pages<PageView>;

/// What the screens ask for. It becomes a `Content` only when it may be shown.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Target {
    Url(String),
    /// A text without an address, so it can reach nothing on this computer.
    Html(String),
    /// The path of a PDF or a video.
    File(String),
}

/// What the person does with a page that is open.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Move {
    Back,
    Forward,
    Reload,
    Stop,
    To(Target),
}

/// CSS pixels of HQ's own page, from its top left. `zoom` 1 is real size.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub zoom: f64,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Spot {
    At(Place),
    /// Something of HQ lies over it for a moment. It is out of sight and goes on in every way.
    Covered,
    /// Another tab is in front, or the panel is shut. Out of sight, silent, and it may ask the
    /// person nothing.
    Away,
}

/// What a picture is taken of: a page, or a part of HQ's own page, such as a file or a list of
/// changes.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Shown {
    Page(String),
    Part(Part),
}

/// CSS pixels of HQ's own page, from its top left.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Part {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// HQ's own keys, pressed while a page had the keyboard. The page has let go of it by then.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum HqKey {
    /// Into the address field.
    Address,
    Close,
    Panel,
    Browser,
    /// HQ's search. Only when the page did not take the key itself.
    Search,
    /// Into the message box.
    Message,
}

/// What the screens are told. They hear of a page only through this.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BrowserEvent {
    Changed {
        page: String,
        /// Where the page is. Never where it is only going: while the next one loads, the old
        /// one is still on the screen, and it could pass itself off as the next one.
        address: String,
        title: String,
        loading: bool,
        on_its_way: bool,
        can_go_back: bool,
        can_go_forward: bool,
    },
    /// `address` is the one that did not open.
    Failed {
        page: String,
        address: String,
        words: String,
    },
    /// A page opened another one. It is there already, `Away`, under `page`.
    Opened {
        page: String,
        by: String,
    },
    /// It closed itself, the person closed it in one of its questions, or it crashed twice in
    /// a row.
    Closed {
        page: String,
    },
    /// A download, or something that WebKit cannot show.
    CannotShow {
        page: String,
        address: String,
    },
    /// The keyboard is in this page now, so HQ can let go of its own cursor.
    HasKeyboard {
        page: String,
    },
    Key {
        page: String,
        key: HqKey,
    },
}
