//! Where a page may go, and what is told of it on the way.
//!
//! Two questions of WebKit's are left to WebKit itself. A server that asks for a name and a
//! password gets none and shows its own refusal: HQ does not take passwords for websites. And a
//! server whose certificate is wrong does not open, without a way around it.

use super::address::{way_of_a_page, Way};
use super::news::Trouble;
use super::view::{address_of, Page, PageView};
use super::words::words;
use super::View;
use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol};
use objc2::{define_class, msg_send, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSEventModifierFlags, NSWorkspace};
use objc2_foundation::{
    ns_string, NSError, NSHTTPURLResponse, NSURLErrorCancelled, NSURLErrorDomain,
    NSURLErrorFailingURLErrorKey, NSURLResponse, NSURL,
};
use objc2_web_kit::{
    WKNavigation, WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate,
    WKNavigationResponse, WKNavigationResponsePolicy, WKNavigationType, WKWebView,
};
use std::rc::{Rc, Weak};

/// More than a reason ever has.
const LONGEST_REASON: usize = 1_000;
/// The middle button of a mouse, as WebKit counts them.
const MIDDLE_BUTTON: isize = 4;

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "HqPageFollow"]
    #[ivars = Weak<Page>]
    pub struct Follow;

    unsafe impl NSObjectProtocol for Follow {}

    unsafe impl WKNavigationDelegate for Follow {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide(
            &self,
            _: &WKWebView,
            action: &WKNavigationAction,
            answer: &block2::DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            let may_go = self.page().is_some_and(|page| may_go(&page, action));
            answer.call((if may_go {
                WKNavigationActionPolicy::Allow
            } else {
                WKNavigationActionPolicy::Cancel
            },));
        }

        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn decide_response(
            &self,
            _: &WKWebView,
            response: &WKNavigationResponse,
            answer: &block2::DynBlock<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            let may_show = self.page().is_some_and(|page| may_show(&page, response));
            answer.call((if may_show {
                WKNavigationResponsePolicy::Allow
            } else {
                WKNavigationResponsePolicy::Cancel
            },));
        }

        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn started(&self, _: &WKWebView, load: Option<&WKNavigation>) {
            if let Some(page) = self.page() {
                page.started(load);
            }
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn arrived(&self, _: &WKWebView, load: Option<&WKNavigation>) {
            if let Some(page) = self.page() {
                page.arrived(load);
            }
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _: &WKWebView, _: Option<&WKNavigation>) {
            if let Some(page) = self.page() {
                page.sign();
            }
        }

        /// Only before something has arrived. What breaks off later is on the screen as far as
        /// it came, and a message would take that away.
        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed(&self, _: &WKWebView, load: Option<&WKNavigation>, error: &NSError) {
            let Some(page) = self.page() else { return };
            page.ended(load);
            if let Some(trouble) = trouble_in(error) {
                page.has_trouble(trouble);
            }
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn crashed(&self, _: &WKWebView) {
            if let Some(page) = self.page() {
                page.crashed();
            }
        }
    }
);

impl Follow {
    pub fn new(page: Weak<Page>, mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(page);
        // SAFETY: the plain initializer of NSObject.
        unsafe { msg_send![super(this), init] }
    }

    fn page(&self) -> Option<Rc<Page>> {
        self.ivars().upgrade()
    }
}

/// Whatever is not allowed is refused quietly, as other browsers do: a page tries such things
/// without the person knowing of it.
fn may_go(page: &Rc<Page>, action: &WKNavigationAction) -> bool {
    // SAFETY: plain getters.
    let (url, kind, is_main_frame, is_download) = unsafe {
        (
            action.request().URL(),
            action.navigationType(),
            // None is a new page.
            action.targetFrame().is_none_or(|to| to.isMainFrame()),
            action.shouldPerformDownload(),
        )
    };
    let Some((url, address)) = url.and_then(|url| Some((url.clone(), address_of(&url)?))) else {
        return false;
    };
    if is_main_frame && page.is_own_file(&url) {
        return true;
    }
    if !stays_in_hq(page, &url, &address, is_main_frame) {
        return false;
    }
    if is_download {
        cannot_show(page, address);
        return false;
    }
    if !is_main_frame {
        return true;
    }
    // WebKit has forgotten the text and would show an empty page.
    if kind == WKNavigationType::Reload && page.is_text() {
        page.load_again();
        return false;
    }
    // Nobody is asked whether to send a form once more, and it may have bought something. So it
    // is never sent again: the address is opened as a link would.
    if kind == WKNavigationType::FormResubmitted {
        page.load_address(&url);
        return false;
    }
    if kind == WKNavigationType::LinkActivated && is_for_a_new_page(action) {
        open_beside(page, &url);
        return false;
    }
    true
}

/// Whether it is for a page of HQ's. What belongs to another program goes there on the way, if
/// the person has pressed something in this page.
pub fn stays_in_hq(page: &Page, url: &NSURL, address: &str, is_main_frame: bool) -> bool {
    match way_of_a_page(address, is_main_frame) {
        Way::Open => true,
        Way::Refuse => false,
        Way::Hand => {
            if page.view.take_press() {
                NSWorkspace::sharedWorkspace().openURL(url);
            }
            false
        }
    }
}

/// Cmd and a click, or the middle button. WebKit leaves this to the app.
fn is_for_a_new_page(action: &WKNavigationAction) -> bool {
    // SAFETY: plain getters.
    unsafe {
        action
            .modifierFlags()
            .contains(NSEventModifierFlags::Command)
            || action.buttonNumber() == MIDDLE_BUTTON
    }
}

fn open_beside(page: &Page, url: &NSURL) {
    if page.view.take_press() {
        if let Some(opened) = page.owner.open_another(PageView::new) {
            opened.page().load_address(url);
        }
    }
}

fn may_show(page: &Page, response: &WKNavigationResponse) -> bool {
    // SAFETY: plain getters.
    let (answer, can_show, is_main_frame) = unsafe {
        (
            response.response(),
            response.canShowMIMEType(),
            response.isForMainFrame(),
        )
    };
    let is_shown = can_show && !is_attachment(&answer);
    if !is_shown && is_main_frame {
        let address = answer.URL().and_then(|url| address_of(&url));
        cannot_show(page, address.unwrap_or_default());
    }
    is_shown
}

/// The server wants it to be saved, also when it could be shown.
fn is_attachment(answer: &NSURLResponse) -> bool {
    answer
        .downcast_ref::<NSHTTPURLResponse>()
        .and_then(|answer| answer.valueForHTTPHeaderField(ns_string!("Content-Disposition")))
        .is_some_and(|how| {
            words(&how, 100)
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("attachment")
        })
}

/// A file that the page made itself has an address that nobody else can open. So the address of
/// the page is told, where the person can get the file in their own browser.
fn cannot_show(page: &Page, address: String) {
    let is_web = matches!(address.split(':').next(), Some("http" | "https"));
    let address = if is_web { address } else { page.address() };
    page.has_trouble(Trouble::CannotShow { address });
}

/// WebKit's own numbers for "`may_show` said no" and "a video plays without a page around it".
const NOT_A_TROUBLE: [isize; 2] = [102, 204];

/// Nothing when it only ended because something else came. All others are told, also WebKit's
/// own, which used to be left out as a whole. One kind has no error at all: see
/// `address::why_never_opened`.
fn trouble_in(error: &NSError) -> Option<Trouble> {
    // SAFETY: names that the system defines.
    let (of_the_web, address) = unsafe { (NSURLErrorDomain, NSURLErrorFailingURLErrorKey) };
    let domain = error.domain();
    let is_cancelled = domain.isEqualToString(of_the_web) && error.code() == NSURLErrorCancelled;
    let is_webkits = domain.isEqualToString(ns_string!("WebKitErrorDomain"));
    if is_cancelled || (is_webkits && NOT_A_TROUBLE.contains(&error.code())) {
        return None;
    }
    let address = error
        .userInfo()
        .objectForKey(address)
        .and_then(|url| url.downcast::<NSURL>().ok())
        .and_then(|url| address_of(&url));
    Some(Trouble::Failed {
        address: address.unwrap_or_default(),
        words: words(&error.localizedDescription(), LONGEST_REASON),
    })
}
