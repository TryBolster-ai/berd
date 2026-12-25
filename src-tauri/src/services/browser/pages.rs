//! The open pages, and what may be done with them.
//!
//! The screens give a page its id and say where it is. A page belongs to the connection it was
//! opened under and ends with it, because the screens that knew it are gone then, and nobody
//! else could take it off HQ's window again.

use super::{BrowserEvent, Content, Move, Part, Place, Shown, Spot, Target};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use tauri::ipc::Channel;
use tauri::webview::PlatformWebview;
use tokio::sync::oneshot;

/// Where an answer goes that only comes later.
pub type Tell<T> = oneshot::Sender<Result<T, String>>;

/// One page on the screen, as `Pages` needs it. WebKit's is in `view.rs`, `elsewhere.rs`
/// stands for a computer that has none, and the tests have one that needs no window.
pub trait View: Send + Sync + Sized + 'static {
    /// HQ's own web view, which pages lie over.
    type Hq: Send + Sync;

    /// Nothing where pages cannot be shown.
    fn hq(webview: &PlatformWebview) -> Option<Self::Hq>;
    /// `Away`, and without the keyboard.
    fn new(hq: &Self::Hq, owner: Owner<Self>) -> Self;
    fn load(&self, content: Content) -> Result<(), String>;
    fn back(&self);
    fn forward(&self);
    fn reload(&self);
    fn stop(&self);

    fn show(&self, hq: &Self::Hq, place: Place);
    fn cover(&self);
    fn put_away(&self);
    fn is_shown(&self) -> bool;

    fn has_keyboard(&self) -> bool;
    /// Neither HQ nor a page has it, as after a page that had it was hidden.
    fn is_keyboard_free(&self) -> bool;
    fn take_keyboard(&self);
    /// Nobody has it afterwards.
    fn let_go_of_keyboard(&self);

    /// A PNG of what is visible. A page that hangs never gives one.
    fn picture(&self, tell: Tell<Vec<u8>>);
    fn picture_of_hq(hq: &Self::Hq, part: Part, tell: Tell<Vec<u8>>);

    /// Everything that websites stored on this computer.
    fn forget_everything(tell: Tell<()>);
    /// Whatever it still asks the person is answered with "cancel" first.
    fn close(&self);
}

/// Which connection a call was made under. See `Pages::under`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Connection(u64);

/// The open pages. Everything but `connection` is called on the main thread, where web views
/// live, so nothing changes between a look at the connection and what is done under it.
pub struct Pages<V: View>(Mutex<State<V>>);

struct State<V: View> {
    connected: Option<Connected<V>>,
    /// How many there have been.
    connections: u64,
    pages: HashMap<String, Open<V>>,
    /// How many pages there have been, over all connections.
    made: u64,
    /// The page that had the keyboard when it was hidden.
    had_keyboard: Option<String>,
}

struct Connected<V: View> {
    hq: Arc<V::Hq>,
    events: Channel<BrowserEvent>,
}

struct Open<V> {
    view: Arc<V>,
    /// The screens use an id again when a page that slept wakes up. This is another each time.
    number: u64,
    /// The page that opened it, or none when the person did.
    by: Option<String>,
}

/// More than a person has open at once, and few enough for the computer.
const MOST_PAGES: usize = 20;
/// A page that opens others is mostly after one, to sign in for example.
const MOST_BY_ONE_PAGE: usize = 5;

const NOT_CONNECTED: &str = "HQ cannot show pages here.";
const TOO_MANY: &str = "Close a tab first.";
const PAGE_IS_CLOSED: &str = "This page is closed.";

impl<V: View> Default for Pages<V> {
    fn default() -> Self {
        Self(Mutex::new(State {
            connected: None,
            connections: 0,
            pages: HashMap::new(),
            made: 0,
            had_keyboard: None,
        }))
    }
}

impl<V: View> Pages<V> {
    /// Takes over from the connection before. False where pages cannot be shown.
    pub fn connect(&self, hq: Option<V::Hq>, events: Channel<BrowserEvent>) -> bool {
        self.disconnect();
        let mut state = self.state();
        state.connected = hq.map(|hq| Connected {
            hq: Arc::new(hq),
            events,
        });
        state.connected.is_some()
    }

    /// Closes every page. Until the next `connect` none can be opened.
    pub fn disconnect(&self) {
        let pages = {
            let mut state = self.state();
            state.connected = None;
            state.connections += 1;
            state.had_keyboard = None;
            std::mem::take(&mut state.pages)
        };
        for page in pages.into_values() {
            page.view.close();
        }
    }

    /// Asked when a call arrives, before it goes to the main thread.
    pub fn connection(&self) -> Connection {
        Connection(self.state().connections)
    }

    /// An error for a call that was still on its way when HQ's page loaded again. It would
    /// leave a page lying over HQ that the new screens know nothing of.
    pub fn under(self: &Arc<Self>, connection: Connection) -> Result<&Arc<Self>, String> {
        let state = self.state();
        if state.connected.is_none() || state.connections != connection.0 {
            return Err(NOT_CONNECTED.to_string());
        }
        Ok(self)
    }

    /// Opens a page, or gives one that is open the new target.
    pub fn open(self: &Arc<Self>, page: &str, target: Target, spot: Spot) -> Result<(), String> {
        let content = Content::of(target)?;
        let known = self.page(page);
        let is_new = known.is_none();
        if is_new && self.state().pages.len() >= MOST_PAGES {
            return Err(TOO_MANY.to_string());
        }
        let view = match known {
            Some(view) => view,
            None => self.make(Some(page), None, V::new)?,
        };
        // First its place, so that a page is not laid out twice.
        self.place(page, spot)?;
        let loaded = view.load(content);
        if loaded.is_err() && is_new {
            self.close(page);
        }
        loaded
    }

    /// Does nothing for a page that is gone: a place may still be on its way when one closes.
    pub fn place(&self, page: &str, spot: Spot) -> Result<(), String> {
        let hq = self.connected(|to| to.hq.clone())?;
        let Some(view) = self.page(page) else {
            return Ok(());
        };
        if let Spot::At(place) = spot {
            view.show(&hq, place);
            self.give_keyboard_back(page, &view);
            return Ok(());
        }
        // Before it is out of sight. A page that keeps the keyboard would go on getting every
        // letter while nobody sees it.
        if view.has_keyboard() {
            view.let_go_of_keyboard();
            self.state().had_keyboard = Some(page.to_string());
        }
        if spot == Spot::Covered {
            view.cover();
        } else {
            view.put_away();
        }
        Ok(())
    }

    /// Nothing for a page that is gone, as with its place.
    pub fn go(&self, page: &str, to: Move) -> Result<(), String> {
        let Some(view) = self.page(page) else {
            return Ok(());
        };
        match to {
            Move::Back => view.back(),
            Move::Forward => view.forward(),
            Move::Reload => view.reload(),
            Move::Stop => view.stop(),
            Move::To(target) => return view.load(Content::of(target)?),
        }
        Ok(())
    }

    /// Only a page that is shown gets the keyboard, or nobody would see what they type.
    pub fn focus(&self, page: &str) {
        if let Some(view) = self.page(page).filter(|view| view.is_shown()) {
            view.take_keyboard();
        }
    }

    pub fn take_picture(&self, of: Shown, tell: Tell<Vec<u8>>) -> Result<(), String> {
        match of {
            Shown::Page(page) => self.page(&page).ok_or(PAGE_IS_CLOSED)?.picture(tell),
            Shown::Part(part) => {
                let hq = self.connected(|to| to.hq.clone())?;
                V::picture_of_hq(&hq, part, tell);
            }
        }
        Ok(())
    }

    pub fn close(&self, page: &str) {
        let page = self.state().pages.remove(page);
        if let Some(page) = page {
            page.view.close();
        }
    }

    /// After everything was forgotten. The pages would still show what they had.
    pub fn load_all_again(&self) {
        let views: Vec<_> = self
            .state()
            .pages
            .values()
            .map(|page| page.view.clone())
            .collect();
        for view in views {
            view.reload();
        }
    }

    /// `page` is the id the screens gave it, or nothing for one that they do not know yet.
    fn make(
        self: &Arc<Self>,
        page: Option<&str>,
        by: Option<String>,
        make: impl FnOnce(&V::Hq, Owner<V>) -> V,
    ) -> Result<Arc<V>, String> {
        let hq = self.connected(|to| to.hq.clone())?;
        let number = {
            let mut state = self.state();
            state.made += 1;
            state.made
        };
        let page = page.map_or_else(|| format!("opened:{number}"), str::to_string);
        let owner = Owner {
            pages: Arc::downgrade(self),
            page: page.clone(),
            number,
        };
        let view = Arc::new(make(&hq, owner));
        let open = Open {
            view: view.clone(),
            number,
            by: by.clone(),
        };
        self.state().pages.insert(page.clone(), open);
        if let Some(by) = by {
            self.tell(BrowserEvent::Opened { page, by });
        }
        Ok(view)
    }

    /// The person was typing in this page and something lay over it for a moment. Whoever took
    /// the keyboard in the meantime keeps it.
    fn give_keyboard_back(&self, page: &str, view: &V) {
        let had_it = self
            .state()
            .had_keyboard
            .take_if(|had| had == page)
            .is_some();
        if had_it && view.is_keyboard_free() {
            view.take_keyboard();
        }
    }

    pub(super) fn page(&self, page: &str) -> Option<Arc<V>> {
        self.state().pages.get(page).map(|page| page.view.clone())
    }

    fn tell(&self, event: BrowserEvent) {
        if let Ok(events) = self.connected(|to| to.events.clone()) {
            // It fails when HQ's window is gone, and then nobody has to know.
            let _ = events.send(event);
        }
    }

    fn connected<T>(&self, read: impl FnOnce(&Connected<V>) -> T) -> Result<T, String> {
        self.state()
            .connected
            .as_ref()
            .map(read)
            .ok_or_else(|| NOT_CONNECTED.to_string())
    }

    /// Never held while a view is asked to do something: it may call back into here.
    fn state(&self) -> MutexGuard<'_, State<V>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// How a page speaks to the screens. What an old one says does not count for a new one with
/// the same id.
pub struct Owner<V: View> {
    pages: Weak<Pages<V>>,
    page: String,
    number: u64,
}

impl<V: View> Owner<V> {
    pub fn tell(&self, event: impl FnOnce(String) -> BrowserEvent) {
        if let Some(pages) = self.pages() {
            pages.tell(event(self.page.clone()));
        }
    }

    /// The page ends by itself. The screens did not ask for it, so they are told.
    pub fn close(&self) {
        if let Some(pages) = self.pages() {
            pages.close(&self.page);
            pages.tell(BrowserEvent::Closed {
                page: self.page.clone(),
            });
        }
    }

    /// Another page that this one opened. It stays `Away` until the screens give it a place.
    /// Nothing when there are too many, and the page that wanted it is not told why.
    pub fn open_another(&self, make: impl FnOnce(&V::Hq, Owner<V>) -> V) -> Option<Arc<V>> {
        let pages = self.pages()?;
        {
            let state = pages.state();
            let is_ours = |open: &&Open<V>| open.by.as_ref() == Some(&self.page);
            if state.pages.len() >= MOST_PAGES
                || state.pages.values().filter(is_ours).count() >= MOST_BY_ONE_PAGE
            {
                return None;
            }
        }
        pages.make(None, Some(self.page.clone()), make).ok()
    }

    /// Nothing when this page is not one of the open ones any more.
    fn pages(&self) -> Option<Arc<Pages<V>>> {
        let pages = self.pages.upgrade()?;
        let is_open = pages
            .state()
            .pages
            .get(&self.page)
            .is_some_and(|open| open.number == self.number);
        is_open.then_some(pages)
    }
}
