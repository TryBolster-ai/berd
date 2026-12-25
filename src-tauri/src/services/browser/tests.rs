//! What `Pages` decides, with pages that need no window. That real ones follow it was seen
//! in the app.

use super::pages::Owner;
use super::*;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::webview::PlatformWebview;

const PLACE: Place = Place {
    x: 1.0,
    y: 2.0,
    width: 300.0,
    height: 400.0,
    zoom: 1.0,
};

/// Who has the keyboard, as AppKit has it.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Keyboard {
    Nobody,
    Hq,
    Page(u32),
}

/// Stands for HQ's window.
struct Window {
    keyboard: Mutex<Keyboard>,
    opened: AtomicU32,
    closed: AtomicU32,
    /// What was done with its pages: the number of the page, and what.
    done: Mutex<Vec<(u32, &'static str)>>,
}

impl Window {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            keyboard: Mutex::new(Keyboard::Hq),
            opened: AtomicU32::new(0),
            closed: AtomicU32::new(0),
            done: Mutex::default(),
        })
    }

    fn done(&self) -> Vec<(u32, &'static str)> {
        std::mem::take(&mut *self.done.lock().unwrap())
    }

    fn keyboard(&self) -> Keyboard {
        *self.keyboard.lock().unwrap()
    }

    fn give_keyboard(&self, to: Keyboard) {
        *self.keyboard.lock().unwrap() = to;
    }

    fn closed(&self) -> u32 {
        self.closed.load(Ordering::Relaxed)
    }
}

/// Stands for a web view.
struct Stand {
    window: Arc<Window>,
    id: u32,
    is_shown: AtomicBool,
    owner: Owner<Self>,
}

impl Stand {
    fn does(&self, what: &'static str) {
        self.window.done.lock().unwrap().push((self.id, what));
    }

    fn opens_another(&self) -> Option<Arc<Self>> {
        self.owner.open_another(Self::new)
    }
}

impl View for Stand {
    type Hq = Arc<Window>;

    fn hq(_: &PlatformWebview) -> Option<Arc<Window>> {
        Some(Window::new())
    }

    fn new(window: &Arc<Window>, owner: Owner<Self>) -> Self {
        Self {
            window: window.clone(),
            id: window.opened.fetch_add(1, Ordering::Relaxed),
            is_shown: AtomicBool::new(false),
            owner,
        }
    }

    fn load(&self, content: Content) -> Result<(), String> {
        match content {
            Content::Address(url) if url.path() == "/wrong" => Err("wrong".to_string()),
            _ => Ok(()),
        }
    }

    fn back(&self) {
        self.does("back");
    }

    fn forward(&self) {
        self.does("forward");
    }

    fn reload(&self) {
        self.does("reload");
    }

    fn stop(&self) {
        self.does("stop");
    }

    fn show(&self, _: &Arc<Window>, _: Place) {
        self.is_shown.store(true, Ordering::Relaxed);
    }

    fn cover(&self) {
        assert!(!self.has_keyboard(), "covered with the keyboard");
        self.is_shown.store(false, Ordering::Relaxed);
        self.does("cover");
    }

    fn put_away(&self) {
        assert!(!self.has_keyboard(), "put away with the keyboard");
        self.is_shown.store(false, Ordering::Relaxed);
        self.does("put away");
    }

    fn is_shown(&self) -> bool {
        self.is_shown.load(Ordering::Relaxed)
    }

    fn has_keyboard(&self) -> bool {
        self.window.keyboard() == Keyboard::Page(self.id)
    }

    fn is_keyboard_free(&self) -> bool {
        self.window.keyboard() == Keyboard::Nobody
    }

    fn take_keyboard(&self) {
        self.window.give_keyboard(Keyboard::Page(self.id));
    }

    fn let_go_of_keyboard(&self) {
        self.window.give_keyboard(Keyboard::Nobody);
    }

    fn picture(&self, tell: Tell<Vec<u8>>) {
        tell.send(Ok(b"page".to_vec())).unwrap();
    }

    fn picture_of_hq(_: &Arc<Window>, _: Part, tell: Tell<Vec<u8>>) {
        tell.send(Ok(b"part".to_vec())).unwrap();
    }

    fn forget_everything(tell: Tell<()>) {
        tell.send(Ok(())).unwrap();
    }

    fn close(&self) {
        self.window.closed.fetch_add(1, Ordering::Relaxed);
    }
}

type Kept = Arc<Mutex<Vec<String>>>;

/// What the screens are told, as they get it.
fn kept() -> (Kept, Channel<BrowserEvent>) {
    let told = Kept::default();
    let keep = told.clone();
    let channel = Channel::new(move |body| {
        if let InvokeResponseBody::Json(json) = body {
            keep.lock().unwrap().push(json);
        }
        Ok(())
    });
    (told, channel)
}

fn nowhere() -> Channel<BrowserEvent> {
    Channel::new(|_| Ok(()))
}

fn connected() -> (Arc<Pages<Stand>>, Arc<Window>) {
    let (browser, window) = (Arc::new(Pages::default()), Window::new());
    assert!(browser.connect(Some(window.clone()), nowhere()));
    (browser, window)
}

fn open(browser: &Arc<Pages<Stand>>, page: &str) -> Arc<Stand> {
    browser
        .open(page, url("https://a.test"), Spot::Away)
        .unwrap();
    browser.page(page).unwrap()
}

fn url(address: &str) -> Target {
    Target::Url(address.to_string())
}

fn is_open(browser: &Pages<Stand>, page: &str) -> bool {
    browser.page(page).is_some()
}

#[test]
fn opens_nothing_without_a_connection() {
    let browser = Arc::new(Pages::<Stand>::default());
    assert!(browser
        .open("a", url("https://a.test"), Spot::At(PLACE))
        .is_err());
    assert!(!is_open(&browser, "a"));
}

#[test]
fn a_call_from_before_hq_loaded_again_leaves_no_page() {
    let (browser, window) = connected();
    let before = browser.connection();
    assert!(browser.under(before).is_ok());

    browser.disconnect();
    assert!(browser.under(before).is_err());
    assert!(browser.under(browser.connection()).is_err());

    browser.connect(Some(window), nowhere());
    assert!(browser.under(before).is_err());
    assert!(browser.under(browser.connection()).is_ok());
}

#[test]
fn a_new_connection_closes_every_page() {
    let (browser, window) = connected();
    for page in ["a", "b"] {
        browser
            .open(page, url("https://a.test"), Spot::Away)
            .unwrap();
    }
    browser.connect(Some(window.clone()), nowhere());
    assert_eq!(window.closed(), 2);
    assert!(!is_open(&browser, "a"));
}

#[test]
fn has_no_pages_on_other_computers() {
    let browser = Arc::new(Pages::<elsewhere::PageView>::default());
    assert!(!browser.connect(None, nowhere()));
    assert!(browser
        .open("a", url("https://a.test"), Spot::Away)
        .is_err());
}

#[test]
fn an_open_page_gets_the_new_target_and_stays_when_that_is_wrong() {
    let (browser, _) = connected();
    browser
        .open("a", url("https://a.test"), Spot::Away)
        .unwrap();
    let view = browser.page("a").unwrap();
    assert!(browser
        .open("a", url("file:///etc/hosts"), Spot::Away)
        .is_err());
    assert!(browser
        .open("a", url("https://a.test/wrong"), Spot::Away)
        .is_err());
    browser
        .open("a", url("https://b.test"), Spot::Away)
        .unwrap();
    assert!(Arc::ptr_eq(&view, &browser.page("a").unwrap()));

    assert!(browser
        .open("b", url("https://a.test/wrong"), Spot::Away)
        .is_err());
    assert!(!is_open(&browser, "b"));
}

#[test]
fn a_hidden_page_lets_go_and_gets_the_keyboard_back_when_nobody_took_it() {
    let (browser, window) = connected();
    browser
        .open("a", url("https://a.test"), Spot::At(PLACE))
        .unwrap();
    let id = browser.page("a").unwrap().id;
    assert_eq!(window.keyboard(), Keyboard::Hq, "opening one takes nothing");

    browser.focus("a");
    assert_eq!(window.keyboard(), Keyboard::Page(id));
    browser.place("a", Spot::Covered).unwrap();
    assert_eq!(window.keyboard(), Keyboard::Nobody);
    browser.place("a", Spot::At(PLACE)).unwrap();
    assert_eq!(window.keyboard(), Keyboard::Page(id));

    browser.place("a", Spot::Covered).unwrap();
    window.give_keyboard(Keyboard::Hq);
    browser.place("a", Spot::At(PLACE)).unwrap();
    assert_eq!(window.keyboard(), Keyboard::Hq, "HQ took it meanwhile");

    window.give_keyboard(Keyboard::Nobody);
    browser.place("a", Spot::At(PLACE)).unwrap();
    assert_eq!(
        window.keyboard(),
        Keyboard::Nobody,
        "and it is not asked twice"
    );
}

#[test]
fn a_page_that_nobody_sees_does_not_get_the_keyboard() {
    let (browser, window) = connected();
    browser
        .open("a", url("https://a.test"), Spot::Away)
        .unwrap();
    browser.focus("a");
    browser.focus("missing");
    assert_eq!(window.keyboard(), Keyboard::Hq);
}

#[test]
fn a_page_that_is_gone_can_be_placed_and_closed() {
    let (browser, window) = connected();
    assert!(browser.place("a", Spot::Away).is_ok());
    browser.close("a");
    assert_eq!(window.closed(), 0);
}

#[test]
fn does_what_the_person_wants_of_a_page() {
    let (browser, window) = connected();
    let id = open(&browser, "a").id;
    window.done();
    for (to, does) in [
        (Move::Back, "back"),
        (Move::Forward, "forward"),
        (Move::Reload, "reload"),
        (Move::Stop, "stop"),
    ] {
        browser.go("a", to).unwrap();
        assert_eq!(window.done(), [(id, does)]);
    }
    assert!(browser.go("a", Move::To(url("https://b.test"))).is_ok());
    assert!(browser.go("a", Move::To(url("file:///etc/hosts"))).is_err());
    assert!(browser.go("missing", Move::Reload).is_ok());

    browser.place("a", Spot::Covered).unwrap();
    browser.place("a", Spot::Away).unwrap();
    assert_eq!(window.done(), [(id, "cover"), (id, "put away")]);
}

#[test]
fn a_person_can_open_only_so_many_pages() {
    let (browser, _) = connected();
    for page in 0..20 {
        open(&browser, &page.to_string());
    }
    let one_more = browser.open("more", url("https://a.test"), Spot::Away);
    assert_eq!(one_more, Err("Close a tab first.".to_string()));
    assert!(browser.open("1", url("https://b.test"), Spot::Away).is_ok());
    browser.close("1");
    open(&browser, "more");
}

#[test]
fn a_page_can_open_five_others_and_the_screens_hear_of_each() {
    let (browser, window) = (Arc::new(Pages::default()), Window::new());
    let (told, events) = kept();
    browser.connect(Some(window), events);
    let (first, second) = (open(&browser, "first"), open(&browser, "second"));
    let opened: Vec<_> = (0..5).map(|_| first.opens_another().unwrap()).collect();
    assert!(first.opens_another().is_none(), "a sixth");
    assert!(second.opens_another().is_some());
    assert!(!opened[0].is_shown());
    let told = std::mem::take(&mut *told.lock().unwrap());
    assert_eq!(
        told[0],
        r#"{"type":"opened","page":"opened:3","by":"first"}"#
    );
    assert_eq!(told.len(), 6);

    opened[0].owner.close();
    assert!(first.opens_another().is_some(), "one is gone");
    browser.close("first");
    assert!(first.opens_another().is_none(), "it is closed itself");
}

#[test]
fn pages_cannot_open_more_than_there_may_be() {
    let (browser, _) = connected();
    for page in 0..19 {
        open(&browser, &page.to_string());
    }
    let page = browser.page("0").unwrap();
    assert!(page.opens_another().is_some());
    assert!(page.opens_another().is_none());
}

#[test]
fn a_page_that_ends_by_itself_is_told_once() {
    let (browser, window) = (Arc::new(Pages::default()), Window::new());
    let (told, events) = kept();
    browser.connect(Some(window.clone()), events);
    let page = open(&browser, "a");
    page.owner.close();
    page.owner.close();
    assert_eq!(window.closed(), 1);
    assert_eq!(*told.lock().unwrap(), [r#"{"type":"closed","page":"a"}"#]);
}

#[test]
fn an_old_page_does_not_speak_for_a_new_one_with_its_id() {
    let (browser, window) = (Arc::new(Pages::default()), Window::new());
    let (told, events) = kept();
    browser.connect(Some(window), events);
    let old = open(&browser, "a");
    browser.close("a");
    open(&browser, "a");
    old.owner.close();
    old.owner.tell(|page| BrowserEvent::HasKeyboard { page });
    assert!(is_open(&browser, "a"));
    assert_eq!(told.lock().unwrap().len(), 0);
}

#[test]
fn gives_a_picture_of_a_page_or_of_hq() {
    let (browser, _) = connected();
    open(&browser, "a");
    let picture = |of| {
        let (tell, mut told) = tokio::sync::oneshot::channel();
        browser.take_picture(of, tell)?;
        told.try_recv().unwrap()
    };
    let part = Part {
        x: 0.0,
        y: 0.0,
        width: 1.0,
        height: 1.0,
    };
    assert_eq!(picture(Shown::Page("a".into())), Ok(b"page".to_vec()));
    assert_eq!(picture(Shown::Part(part)), Ok(b"part".to_vec()));
    assert!(picture(Shown::Page("missing".into())).is_err());
}

#[test]
fn loads_every_page_again_after_everything_was_forgotten() {
    let (browser, window) = connected();
    let ids = [open(&browser, "a").id, open(&browser, "b").id];
    window.done();
    browser.load_all_again();
    let mut done = window.done();
    done.sort_unstable();
    assert_eq!(done, ids.map(|id| (id, "reload")));
}

#[test]
fn reads_what_the_screens_send() {
    let spot = |json: &str| serde_json::from_str::<Spot>(json).unwrap();
    assert_eq!(spot(r#""covered""#), Spot::Covered);
    assert_eq!(spot(r#""away""#), Spot::Away);
    assert_eq!(
        spot(r#"{"at":{"x":1,"y":2,"width":300,"height":400,"zoom":1}}"#),
        Spot::At(PLACE)
    );
    for json in [r#"{"url":"a"}"#, r#"{"html":"a"}"#, r#"{"file":"a"}"#] {
        assert!(serde_json::from_str::<Target>(json).is_ok(), "{json}");
        let to = format!(r#"{{"to":{json}}}"#);
        assert!(serde_json::from_str::<Move>(&to).is_ok(), "{to}");
    }
    for json in [r#""back""#, r#""forward""#, r#""reload""#, r#""stop""#] {
        assert!(serde_json::from_str::<Move>(json).is_ok(), "{json}");
    }
    let shown = |json: &str| serde_json::from_str::<Shown>(json).unwrap();
    assert_eq!(shown(r#"{"page":"a"}"#), Shown::Page("a".to_string()));
    let part = Part {
        x: 1.0,
        y: 2.0,
        width: 3.0,
        height: 4.0,
    };
    assert_eq!(
        shown(r#"{"part":{"x":1,"y":2,"width":3,"height":4}}"#),
        Shown::Part(part)
    );
}

/// A wrong name would only fail while the app runs.
#[test]
fn tells_the_screens_in_their_own_words() {
    let said = |event: BrowserEvent| serde_json::to_string(&event).unwrap();
    let page = || "a".to_string();
    let changed = BrowserEvent::Changed {
        page: page(),
        address: "b".to_string(),
        title: "c".to_string(),
        loading: true,
        on_its_way: true,
        can_go_back: true,
        can_go_forward: false,
    };
    let failed = BrowserEvent::Failed {
        page: page(),
        address: "b".to_string(),
        words: "c".to_string(),
    };
    let opened = BrowserEvent::Opened {
        page: page(),
        by: "b".to_string(),
    };
    let cannot_show = BrowserEvent::CannotShow {
        page: page(),
        address: "b".to_string(),
    };
    for (event, json) in [
        (
            changed,
            r#"{"type":"changed","page":"a","address":"b","title":"c","loading":true,"onItsWay":true,"canGoBack":true,"canGoForward":false}"#,
        ),
        (
            failed,
            r#"{"type":"failed","page":"a","address":"b","words":"c"}"#,
        ),
        (opened, r#"{"type":"opened","page":"a","by":"b"}"#),
        (
            BrowserEvent::Closed { page: page() },
            r#"{"type":"closed","page":"a"}"#,
        ),
        (
            cannot_show,
            r#"{"type":"cannotShow","page":"a","address":"b"}"#,
        ),
        (
            BrowserEvent::HasKeyboard { page: page() },
            r#"{"type":"hasKeyboard","page":"a"}"#,
        ),
    ] {
        assert_eq!(said(event), json);
    }
    for (key, name) in [
        (HqKey::Address, "address"),
        (HqKey::Close, "close"),
        (HqKey::Panel, "panel"),
        (HqKey::Browser, "browser"),
        (HqKey::Search, "search"),
        (HqKey::Message, "message"),
    ] {
        let json = format!(r#"{{"type":"key","page":"a","key":"{name}"}}"#);
        assert_eq!(said(BrowserEvent::Key { page: page(), key }), json);
    }
}

/// A page cannot reach the app because these are nowhere here, and no type can say so. The
/// last one would give a site the microphone without a question.
#[test]
fn gives_a_page_no_way_into_the_app() {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/services/browser");
    let mut looked_at = 0;
    for file in std::fs::read_dir(folder).unwrap() {
        let path = file.unwrap().path();
        if path.ends_with("tests.rs") {
            continue;
        }
        let source = std::fs::read_to_string(&path).unwrap();
        for way in [
            "addScriptMessageHandler",
            "setURLSchemeHandler",
            "addUserScript",
            "evaluateJavaScript",
            "callAsyncJavaScript",
            "WKPermissionDecision::Grant",
        ] {
            assert!(!source.contains(way), "{way} in {}", path.display());
        }
        looked_at += 1;
    }
    assert!(looked_at > 10, "{looked_at}");
}
