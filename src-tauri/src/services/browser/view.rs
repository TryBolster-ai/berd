//! One page on a Mac: a plain WebKit view that lies over HQ's own web view.

use super::address::why_never_opened;
use super::ask::{Ask, Questions};
use super::follow::Follow;
use super::keys::{Heard, PageWebView};
use super::news::{News, Now, Trouble};
use super::pages::Owner;
use super::text::Text;
use super::watch::{Sign, Watch};
use super::words::words;
use super::{picture, settings, BrowserEvent, Content, Part, Place, Tell, View};
use dispatch2::{DispatchQueue, DispatchTime, MainThreadBound};
use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2::{available, msg_send, sel, MainThreadMarker, Message};
use objc2_app_kit::{NSApplication, NSAutoresizingMaskOptions, NSWindow, NSWindowOrderingMode};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString, NSURLRequest, NSURL};
use objc2_web_kit::{
    WKBackForwardListItem, WKMediaCaptureState, WKNavigation, WKWebView, WKWebViewConfiguration,
};
use std::cell::{Cell, OnceCell, RefCell};
use std::path::Path;
use std::rc::{Rc, Weak};
use std::time::{Duration, Instant};
use tauri::webview::PlatformWebview;
use url::Url;

/// More than a tab ever shows.
const LONGEST_TITLE: usize = 300;
/// Long enough for every address that works.
const LONGEST_ADDRESS: usize = 100_000;
/// A page that crashes twice within this time will crash again.
const CRASHED_AGAIN: Duration = Duration::from_secs(60);
/// Far outside of every window.
const OUT_OF_SIGHT: f64 = 1_000_000.0;

pub struct PageView(MainThreadBound<Rc<Page>>);

/// HQ's own web view.
pub struct Hq(MainThreadBound<Retained<WKWebView>>);

#[derive(Clone, Copy, Debug, PartialEq)]
enum Position {
    Shown,
    Covered,
    Away,
}

pub struct Page {
    pub view: Retained<PageWebView>,
    pub owner: Owner<PageView>,
    pub questions: Questions,
    me: Weak<Page>,
    position: Cell<Position>,
    /// Nothing until it was said for the first time.
    is_silent: Cell<Option<bool>>,
    news: RefCell<News>,
    text: RefCell<Text>,
    /// The load that brings the text. Another empty page is not it.
    text_load: RefCell<Option<Retained<WKNavigation>>>,
    /// The load of the address that the person asked for, until it arrived or ended.
    asked_load: RefCell<Option<Retained<WKNavigation>>>,
    /// The newest load that began, with where it goes.
    begun_load: RefCell<Option<(Retained<WKNavigation>, String)>>,
    /// The file it was opened with, the only one it may show.
    file: RefCell<Option<Retained<NSURL>>>,
    crashed_at: Cell<Option<Instant>>,
    /// WebKit does not keep them.
    listeners: OnceCell<(Retained<Follow>, Retained<Ask>, Retained<Watch>)>,
}

impl PageView {
    /// `configuration` is ours, or what WebKit hands over when a page opens another one. Only
    /// with that do the two find each other, as a window to sign in must.
    pub fn with(hq: &Hq, configuration: &WKWebViewConfiguration, owner: Owner<Self>) -> Self {
        let mtm = on_main();
        let page = Page::new(configuration, owner, mtm);
        let view = &page.view;
        view.setHidden(true);
        // It keeps to the right edge and grows with the height while the window is resized,
        // until the screens have worked out the next place.
        view.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewMinXMargin
                | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
        let hq = hq.0.get(mtm);
        // SAFETY: the view above HQ's holds it for as long as the window lives.
        if let Some(parent) = unsafe { hq.superview() } {
            parent.addSubview_positioned_relativeTo(view, NSWindowOrderingMode::Above, Some(hq));
        }
        page.listen(mtm);
        page.be_silent_or_not();
        Self(MainThreadBound::new(page, mtm))
    }

    pub fn page(&self) -> &Rc<Page> {
        self.0.get(on_main())
    }
}

impl View for PageView {
    type Hq = Hq;

    /// From macOS 12 on. Before that nothing can keep a page silent that is out of sight.
    fn hq(webview: &PlatformWebview) -> Option<Hq> {
        if !available!(macos = 12.0) {
            return None;
        }
        // SAFETY: on a Mac Tauri gives its live WKWebView here.
        let view = unsafe { Retained::retain(webview.inner().cast::<WKWebView>()) }?;
        Some(Hq(MainThreadBound::new(view, on_main())))
    }

    fn new(hq: &Hq, owner: Owner<Self>) -> Self {
        Self::with(hq, &settings::configuration(on_main()), owner)
    }

    fn load(&self, content: Content) -> Result<(), String> {
        let page = self.page();
        page.begin();
        match content {
            Content::Address(address) => {
                let url = NSURL::URLWithString(&NSString::from_str(address.as_str()))
                    .ok_or("That is not an address.")?;
                page.asked_load.replace(page.load_address(&url));
                page.news.borrow_mut().tell_in_any_case();
                page.sign();
            }
            Content::Html(text) => {
                page.text.borrow_mut().keep(text);
                page.load_text();
            }
            Content::File(path) => {
                let url = file_url(&path);
                page.file.replace(Some(url.clone()));
                page.load_file(&url);
            }
        }
        Ok(())
    }

    fn back(&self) {
        self.page().back();
    }

    fn forward(&self) {
        self.page().forward();
    }

    fn reload(&self) {
        self.page().reload();
    }

    fn stop(&self) {
        self.page().forget_asked_load();
        // SAFETY: a plain call.
        unsafe { self.page().view.stopLoading() };
    }

    fn show(&self, hq: &Hq, place: Place) {
        let page = self.page();
        let view = &page.view;
        let hq = hq.0.get(on_main());
        // SAFETY: a plain getter. What HQ calls a pixel is larger when HQ itself is zoomed.
        let pixel = unsafe { hq.pageZoom() };
        // SAFETY: the page and HQ's view have the same parent, which holds both.
        if let Some(parent) = unsafe { view.superview() } {
            let in_hq = rect(place.x, place.y, place.width, place.height, pixel);
            view.setFrame(parent.convertRect_fromView(in_hq, Some(hq)));
        }
        let zoom = place.zoom * pixel;
        // SAFETY: plain setters. Only when it differs, because it lays the page out again.
        unsafe {
            if view.pageZoom() != zoom {
                view.setPageZoom(zoom);
            }
        }
        view.setHidden(false);
        page.be_at(Position::Shown);
    }

    /// Moved out of the window and not hidden. WebKit tells a hidden page so, stops its
    /// animations and lets its clocks run about once a second, and what the person looks at
    /// under a menu of HQ's would stand still.
    fn cover(&self) {
        let page = self.page();
        let y = page.view.frame().origin.y;
        page.view.setFrameOrigin(NSPoint::new(OUT_OF_SIGHT, y));
        page.view.setHidden(false);
        page.be_at(Position::Covered);
    }

    fn put_away(&self) {
        let page = self.page();
        page.view.setHidden(true);
        page.be_at(Position::Away);
        page.questions.cancel_all();
    }

    fn is_shown(&self) -> bool {
        self.page().position.get() == Position::Shown
    }

    fn has_keyboard(&self) -> bool {
        self.page().view.has_keyboard()
    }

    fn is_keyboard_free(&self) -> bool {
        self.page().view.is_keyboard_free()
    }

    fn take_keyboard(&self) {
        self.page().view.take_keyboard();
    }

    fn let_go_of_keyboard(&self) {
        self.page().view.let_go_of_keyboard();
    }

    fn picture(&self, tell: Tell<Vec<u8>>) {
        picture::take(&self.page().view, None, tell, on_main());
    }

    fn picture_of_hq(hq: &Hq, part: Part, tell: Tell<Vec<u8>>) {
        let hq = hq.0.get(on_main());
        // SAFETY: a plain getter.
        let pixel = unsafe { hq.pageZoom() };
        let part = rect(part.x, part.y, part.width, part.height, pixel);
        picture::take(hq, Some(part), tell, on_main());
    }

    fn forget_everything(tell: Tell<()>) {
        let tell = Cell::new(Some(tell));
        settings::forget_everything(on_main(), move || {
            if let Some(tell) = tell.take() {
                // It fails when nobody waits any more.
                let _ = tell.send(Ok(()));
            }
        });
    }

    fn close(&self) {
        self.page().close();
    }
}

impl Page {
    fn new(
        configuration: &WKWebViewConfiguration,
        owner: Owner<PageView>,
        mtm: MainThreadMarker,
    ) -> Rc<Self> {
        Rc::new_cyclic(|me: &Weak<Self>| {
            let page = me.clone();
            let hear = move |heard| {
                if let Some(page) = page.upgrade() {
                    page.hear(heard);
                }
            };
            Self {
                view: PageWebView::new(configuration, Box::new(hear), mtm),
                owner,
                questions: Questions::default(),
                me: me.clone(),
                position: Cell::new(Position::Away),
                is_silent: Cell::new(None),
                news: RefCell::default(),
                text: RefCell::default(),
                text_load: RefCell::default(),
                asked_load: RefCell::default(),
                begun_load: RefCell::default(),
                file: RefCell::default(),
                crashed_at: Cell::new(None),
                listeners: OnceCell::new(),
            }
        })
    }

    fn listen(&self, mtm: MainThreadMarker) {
        let follow = Follow::new(self.me.clone(), mtm);
        let ask = Ask::new(self.me.clone(), mtm);
        let page = self.me.clone();
        let watch = Watch::new(
            Retained::clone(&self.view).into_super(),
            self.view.window(),
            move |sign| match (page.upgrade(), sign) {
                (Some(page), Sign::Page) => page.sign(),
                (Some(page), Sign::Window) => page.window_came_or_went(),
                (Some(page), Sign::Front) => page.questions.ask_those_that_wait(),
                (None, _) => {}
            },
            mtm,
        );
        // SAFETY: `listeners` keeps both for as long as the view, and `close` takes them away.
        unsafe {
            let view = &self.view;
            view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*follow)));
            view.setUIDelegate(Some(ProtocolObject::from_ref(&*ask)));
        }
        let _ = self.listeners.set((follow, ask, watch));
    }

    fn hear(&self, heard: Heard) {
        match heard {
            Heard::HasKeyboard => self.owner.tell(|page| BrowserEvent::HasKeyboard { page }),
            Heard::Key(key) => self.owner.tell(|page| BrowserEvent::Key { page, key }),
            Heard::Back => self.back(),
            Heard::Forward => self.forward(),
            Heard::Reload => self.reload(),
        }
    }

    // What the person does with it.

    /// The person has asked for something, so what was before is over.
    fn begin(&self) {
        self.questions.begin();
        self.news.borrow_mut().forget_trouble();
        self.forget_asked_load();
    }

    fn back(&self) {
        self.begin();
        if self.text.borrow().is_before(self.place_in_list()) {
            self.load_text();
        } else {
            // SAFETY: plain calls, here and below. They do nothing when there is no page.
            unsafe { self.view.goBack() };
        }
    }

    fn forward(&self) {
        self.begin();
        match self.item().filter(|_| self.text.borrow().has_next()) {
            Some(item) => unsafe { self.view.goToBackForwardListItem(&item) },
            None => unsafe { self.view.goForward() },
        };
    }

    fn reload(&self) {
        self.begin();
        self.load_again();
    }

    /// Also when the page does it itself, or crashed.
    pub fn load_again(&self) {
        let place = self.item().map(|item| url_of(&item));
        let has_text = self.text.borrow().html().is_some();
        if self.is_text() || (has_text && place.is_none()) {
            return self.load_text();
        }
        let is_file = place.is_some_and(|place| self.is_own_file(&place));
        match self.file.borrow().as_deref().filter(|_| is_file) {
            Some(file) => self.load_file(file),
            // SAFETY: a plain call.
            None => drop(unsafe { self.view.reload() }),
        }
    }

    pub fn load_address(&self, address: &NSURL) -> Option<Retained<WKNavigation>> {
        // SAFETY: a plain load, and so are the two below.
        unsafe {
            self.view
                .loadRequest(&NSURLRequest::requestWithURL(address))
        }
    }

    /// Without an address of its own it belongs to no website and to no folder.
    fn load_text(&self) {
        let text = self.text.borrow().html().map(NSString::from_str);
        if let Some(text) = text {
            let load = unsafe { self.view.loadHTMLString_baseURL(&text, None) };
            self.text_load.replace(load);
        }
    }

    /// It may read this one file and nothing beside it.
    fn load_file(&self, file: &NSURL) {
        unsafe { self.view.loadFileURL_allowingReadAccessToURL(file, file) };
    }

    // What comes of it.

    /// Something may be different, so it is time to look soon.
    pub fn sign(&self) {
        let wait = self.news.borrow_mut().sign(Instant::now());
        if let Some(wait) = wait {
            self.later(wait, |page| page.look());
        }
    }

    fn look(&self) {
        let told = self.news.borrow_mut().look(self.now(), Instant::now());
        if let Some(now) = told.now {
            self.owner.tell(|page| BrowserEvent::Changed {
                page,
                address: now.address,
                title: now.title,
                loading: now.loading,
                on_its_way: now.on_its_way,
                can_go_back: now.can_go_back,
                can_go_forward: now.can_go_forward,
            });
        }
        match told.trouble {
            Some(Trouble::Failed { address, words }) => {
                self.owner.tell(|page| BrowserEvent::Failed {
                    page,
                    address,
                    words,
                })
            }
            Some(Trouble::CannotShow { address }) => self
                .owner
                .tell(|page| BrowserEvent::CannotShow { page, address }),
            None => {}
        }
    }

    fn now(&self) -> Now {
        let text = self.text.borrow();
        let place = self.place_in_list();
        // SAFETY: plain getters.
        unsafe {
            Now {
                address: self.address(),
                title: self
                    .view
                    .title()
                    .map_or_else(String::new, |title| words(&title, LONGEST_TITLE)),
                loading: self.view.isLoading(),
                on_its_way: self.asked_load.borrow().is_some() && self.view.isLoading(),
                can_go_back: text.is_before(place) || (!text.is_shown() && self.view.canGoBack()),
                can_go_forward: text.has_next() || (!text.is_shown() && self.view.canGoForward()),
            }
        }
    }

    /// Of what is on the screen. Empty as long as nothing has arrived.
    pub fn address(&self) -> String {
        if self.is_text() {
            return "about:blank".to_string();
        }
        self.arrived_at()
            .and_then(|url| address_of(&url))
            .unwrap_or_default()
    }

    /// WebKit keeps this address but does not list it among what an app may ask for. The two
    /// that it lists are where a page is going, while the old one can still be seen and used:
    /// `URL` during every load, and the place in the list from the first moment of a step back.
    /// The place in the list was what HQ showed before. A page could step back to the site
    /// before it, break that off, and stand there under the address of the other site.
    ///
    /// On a macOS that does not have it any more, no address is shown while anything loads.
    fn arrived_at(&self) -> Option<Retained<NSURL>> {
        // SAFETY: getters that return an NSURL or nothing, and a plain one.
        unsafe {
            if self.view.respondsToSelector(sel!(_committedURL)) {
                msg_send![&*self.view, _committedURL]
            } else if self.view.isLoading() {
                None
            } else {
                self.view.URL()
            }
        }
    }

    /// The site of the page, for a part of it that has no name of its own.
    pub fn site(&self) -> Option<String> {
        let url = Url::parse(&self.address()).ok()?;
        let host = url.host_str()?;
        Some(match url.port() {
            Some(port) => format!("{host}:{port}"),
            None => host.to_string(),
        })
    }

    pub fn started(&self, load: Option<&WKNavigation>) {
        // SAFETY: a plain getter. During a load it is where that goes.
        let to = unsafe { self.view.URL() }.and_then(|url| address_of(&url));
        self.begun_load.replace(load.map(Message::retain).zip(to));
    }

    /// Something else is on the screen now.
    pub fn arrived(&self, load: Option<&WKNavigation>) {
        let is_text = load.is_some() && self.text_load.borrow().as_deref() == load;
        let place = self.place_in_list();
        self.text.borrow_mut().arrived(is_text, place);
        self.news.borrow_mut().forget_trouble();
        // Whatever it is that arrived, nothing else is on its way after it.
        self.forget_asked_load();
        let begun = self.begun_load.take();
        let went_to = begun.filter(|(begun, _)| Some(&**begun) == load);
        if let Some((_, address)) = went_to {
            if let Some(words) = why_never_opened(&address, &self.address()) {
                let trouble = Trouble::Failed { address, words };
                self.news.borrow_mut().trouble(trouble);
            }
        }
        self.sign();
    }

    /// Before anything of it arrived. A page can do that to a load of the person's, by loading
    /// something else itself.
    pub fn ended(&self, load: Option<&WKNavigation>) {
        if load.is_none() || self.asked_load.borrow().as_deref() == load {
            self.forget_asked_load();
        }
    }

    fn forget_asked_load(&self) {
        if self.asked_load.take().is_some() {
            self.sign();
        }
    }

    pub fn has_trouble(&self, trouble: Trouble) {
        self.news.borrow_mut().trouble(trouble);
        self.sign();
    }

    /// Once it is loaded again. A page that crashes again would go on like that for good.
    pub fn crashed(&self) {
        self.questions.cancel_all();
        let last = self.crashed_at.replace(Some(Instant::now()));
        if last.is_some_and(|last| last.elapsed() < CRASHED_AGAIN) {
            self.close_soon();
        } else {
            self.load_again();
        }
    }

    pub fn is_text(&self) -> bool {
        self.text.borrow().is_shown()
    }

    pub fn is_own_file(&self, address: &NSURL) -> bool {
        self.file.borrow().as_deref() == Some(address)
    }

    fn item(&self) -> Option<Retained<WKBackForwardListItem>> {
        // SAFETY: plain getters, here and below.
        unsafe { self.view.backForwardList().currentItem() }
    }

    fn place_in_list(&self) -> usize {
        unsafe { self.view.backForwardList().backList() }.count()
    }

    // Whether the person sees it.

    fn be_at(&self, position: Position) {
        self.position.set(position);
        self.be_silent_or_not();
    }

    /// Only one that is in front may ask something. A question from nowhere would lock HQ, and
    /// a question at a hidden window would bring it back.
    pub fn may_ask(&self) -> bool {
        self.position.get() != Position::Away && self.window().is_some_and(|w| w.isVisible())
    }

    /// macOS brings HQ to the front with every sheet. A page must not do that to a person who
    /// is at work in another program, so its question waits until they are back. The page
    /// stands still so long, as it does while a sheet is open.
    pub fn when_in_front(&self, ask: impl FnOnce() + 'static) {
        if NSApplication::sharedApplication(on_main()).isActive() {
            ask();
        } else {
            self.questions.wait(ask);
        }
    }

    pub fn window(&self) -> Option<Retained<NSWindow>> {
        self.view.window()
    }

    fn window_came_or_went(&self) {
        self.be_silent_or_not();
        if !self.may_ask() {
            self.questions.cancel_all();
        }
    }

    /// A page makes no sound and hears nothing while nobody sees it. It goes on where it was
    /// when it is seen again.
    fn be_silent_or_not(&self) {
        let is_silent = !self.may_ask();
        if self.is_silent.replace(Some(is_silent)) == Some(is_silent) {
            return;
        }
        let microphone = if is_silent {
            WKMediaCaptureState::Muted
        } else {
            WKMediaCaptureState::Active
        };
        // SAFETY: plain setters. The second does nothing when no microphone is in use.
        unsafe {
            self.view
                .setAllMediaPlaybackSuspended_completionHandler(is_silent, None);
            self.view
                .setMicrophoneCaptureState_completionHandler(microphone, None);
        }
    }

    // The end.

    /// WebKit still works with the view when it says that a page is to close.
    pub fn close_soon(&self) {
        self.later(Duration::ZERO, |page| page.owner.close());
    }

    /// In this order: a question that is dropped without an answer ends all of HQ, and a view
    /// that is gone with the keyboard leaves it nowhere.
    fn close(&self) {
        self.questions.cancel_all();
        let view = &self.view;
        view.let_go_of_keyboard();
        // SAFETY: nothing of it speaks to this page afterwards. Without `stopLoading` it would
        // go on loading for a while.
        unsafe {
            view.setNavigationDelegate(None);
            view.setUIDelegate(None);
            view.stopLoading();
        }
        if let Some((_, _, watch)) = self.listeners.get() {
            watch.stop();
        }
        view.removeFromSuperview();
    }

    /// Nothing happens when the page is gone by then.
    fn later(&self, wait: Duration, act: impl FnOnce(&Self) + Send + 'static) {
        let page = MainThreadBound::new(self.me.clone(), on_main());
        let when = DispatchTime::try_from(wait).unwrap_or(DispatchTime::NOW);
        let _ = DispatchQueue::main().after(when, move || {
            if let Some(page) = page.get(on_main()).upgrade() {
                act(&page);
            }
        });
    }
}

fn url_of(item: &WKBackForwardListItem) -> Retained<NSURL> {
    // SAFETY: a plain getter.
    unsafe { item.URL() }
}

/// As plain text for the screens.
pub fn address_of(url: &NSURL) -> Option<String> {
    Some(words(&*url.absoluteString()?, LONGEST_ADDRESS))
}

fn rect(x: f64, y: f64, width: f64, height: f64, pixel: f64) -> NSRect {
    NSRect::new(
        NSPoint::new(x * pixel, y * pixel),
        NSSize::new(width.max(0.0) * pixel, height.max(0.0) * pixel),
    )
}

fn file_url(path: &Path) -> Retained<NSURL> {
    NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()))
}

fn on_main() -> MainThreadMarker {
    MainThreadMarker::new().expect("pages are used on the main thread only")
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::ClassType;

    /// Without it the address field is empty during every load. Then it is time for another way.
    #[test]
    fn this_macos_still_says_where_a_page_is() {
        let getter = sel!(_committedURL);
        assert!(WKWebView::class().instance_method(getter).is_some());
    }
}
