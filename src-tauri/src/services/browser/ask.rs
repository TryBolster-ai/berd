//! What a page asks the person, and the pages that it opens.
//!
//! `alert`, `confirm`, `prompt` and choosing a file are sheets on HQ's window that name the
//! site. WebKit waits for each answer, and a question that is dropped without one ends all of
//! HQ, with every agent at work. So an `Answer` is given exactly once whatever happens, and a
//! page that goes has its sheet ended and its answers given before the view is let go of.
//!
//! A question never brings HQ to the front, see `Page::when_in_front`.

use super::follow::stays_in_hq;
use super::view::{address_of, Page, PageView};
use super::words::words;
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject, NSObjectProtocol};
use objc2::{define_class, msg_send, DefinedClass, MainThreadMarker, MainThreadOnly, Message};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSModalResponse, NSModalResponseAbort, NSModalResponseOK,
    NSOpenPanel, NSTextField, NSWindow,
};
use objc2_foundation::{NSArray, NSPoint, NSRect, NSSize, NSString, NSURL};
use objc2_web_kit::{
    WKFrameInfo, WKMediaCaptureType, WKNavigationAction, WKOpenPanelParameters,
    WKPermissionDecision, WKSecurityOrigin, WKUIDelegate, WKWebView, WKWebViewConfiguration,
    WKWindowFeatures,
};
use std::cell::{Cell, RefCell};
use std::ptr::null_mut;
use std::rc::{Rc, Weak};

const LONGEST_TEXT: usize = 1_000;
/// A sheet grows with its text, and one that is larger than the screen has no buttons that
/// could be reached. HQ's window is always higher than this.
const HIGHEST_SHEET: f64 = 480.0;
const LONGEST_SITE: usize = 255;

type Give<T> = Box<dyn FnOnce(Option<T>)>;

/// What WebKit waits for. The first answer counts, and one that is let go of is "cancel".
struct Answer<T>(Cell<Option<Give<T>>>);

impl<T> Answer<T> {
    fn new(give: impl FnOnce(Option<T>) + 'static) -> Rc<Self> {
        Rc::new(Self(Cell::new(Some(Box::new(give)))))
    }

    fn give(&self, answer: Option<T>) {
        if let Some(give) = self.0.take() {
            give(answer);
        }
    }
}

impl<T> Drop for Answer<T> {
    fn drop(&mut self) {
        self.give(None);
    }
}

/// The questions of one page that wait for the person.
#[derive(Default)]
pub struct Questions {
    /// Since the person asked for something in this page. That it loads itself again does not
    /// count, or it could ask for ever.
    asked: Cell<usize>,
    microphone: Microphone,
    open: RefCell<Vec<Open>>,
    /// Until HQ is in front. Each holds its `Answer`, so dropping it is "cancel".
    waiting: RefCell<Vec<Box<dyn FnOnce()>>>,
}

struct Open {
    sheet: Retained<NSWindow>,
    cancel: Box<dyn Fn()>,
}

impl Questions {
    pub fn begin(&self) {
        self.asked.set(0);
        self.microphone.begin();
    }

    /// First the answer, then the sheet: it goes with a movement, and nobody waits for that.
    pub fn cancel_all(&self) {
        drop(self.waiting.take());
        for question in self.open.take() {
            (question.cancel)();
            if let Some(window) = question.sheet.sheetParent() {
                window.endSheet_returnCode(&question.sheet, NSModalResponseAbort);
            }
        }
    }

    pub fn wait(&self, ask: impl FnOnce() + 'static) {
        self.waiting.borrow_mut().push(Box::new(ask));
    }

    pub fn ask_those_that_wait(&self) {
        for ask in self.waiting.take() {
            ask();
        }
    }

    /// How many there were before this one.
    fn count(&self) -> usize {
        self.asked.replace(self.asked.get() + 1)
    }

    fn add<T: 'static>(&self, sheet: Retained<NSWindow>, answer: &Rc<Answer<T>>) {
        let answer = answer.clone();
        self.open.borrow_mut().push(Open {
            sheet,
            cancel: Box::new(move || answer.give(None)),
        });
    }

    fn forget(&self, sheet: &NSWindow) {
        self.open.borrow_mut().retain(|open| *open.sheet != *sheet);
    }
}

/// How often a page may ask for the microphone. WebKit's own question has no button to close the
/// page, and a page that loads itself again could ask until the person gives in. So it may ask
/// once, and then again after each press in the page: a site can ask in its lobby and once more
/// when the person joins the call.
#[derive(Default)]
struct Microphone {
    has_asked: Cell<bool>,
    /// The last press before it asked.
    press: Cell<Option<f64>>,
}

impl Microphone {
    fn begin(&self) {
        self.has_asked.set(false);
    }

    /// Whether it may ask now. That counts as having asked.
    fn may_ask(&self, last_press: Option<f64>) -> bool {
        let is_new_press = self.press.replace(last_press) != last_press;
        !self.has_asked.replace(true) || is_new_press
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Button {
    Ok,
    Cancel,
    ClosePage,
}

impl Button {
    fn name(self) -> &'static str {
        match self {
            Self::Ok => "OK",
            Self::Cancel => "Cancel",
            Self::ClosePage => "Close this page",
        }
    }
}

/// An endless row of questions keeps the person from every ✕. So from the second one on they
/// can close the page in the question itself.
fn buttons(can_cancel: bool, asked: usize) -> Vec<Button> {
    let mut buttons = vec![Button::Ok];
    if can_cancel {
        buttons.push(Button::Cancel);
    }
    if asked > 0 {
        buttons.push(Button::ClosePage);
    }
    buttons
}

/// The person is asked by WebKit, for each site. It is never granted here: macOS asks only once
/// for all of HQ, and HQ has had that yes since somebody dictated something. The camera is
/// refused, because HQ does not say anywhere that it uses one.
fn microphone(wanted: WKMediaCaptureType, may_ask: impl FnOnce() -> bool) -> WKPermissionDecision {
    if wanted == WKMediaCaptureType::Microphone && may_ask() {
        WKPermissionDecision::Prompt
    } else {
        WKPermissionDecision::Deny
    }
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "HqPageAsk"]
    #[ivars = Weak<Page>]
    pub struct Ask;

    unsafe impl NSObjectProtocol for Ask {}

    unsafe impl WKUIDelegate for Ask {
        /// The new page is made with what WebKit hands over, see `PageView::with`.
        #[unsafe(method_id(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn open(
            &self,
            _: &WKWebView,
            configuration: &WKWebViewConfiguration,
            action: &WKNavigationAction,
            _: &WKWindowFeatures,
        ) -> Option<Retained<WKWebView>> {
            self.open_page(configuration, action)
        }

        #[unsafe(method(webViewDidClose:))]
        fn close(&self, _: &WKWebView) {
            if let Some(page) = self.page() {
                page.close_soon();
            }
        }

        #[unsafe(method(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn alert(
            &self,
            _: &WKWebView,
            text: &NSString,
            frame: &WKFrameInfo,
            answer: &block2::DynBlock<dyn Fn()>,
        ) {
            let answer = answer.copy();
            let answer = Answer::new(move |_| answer.call(()));
            self.ask(frame, text, false, None, answer, || ());
        }

        #[unsafe(method(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn confirm(
            &self,
            _: &WKWebView,
            text: &NSString,
            frame: &WKFrameInfo,
            answer: &block2::DynBlock<dyn Fn(Bool)>,
        ) {
            let answer = answer.copy();
            let answer = Answer::new(move |yes: Option<()>| {
                answer.call((Bool::new(yes.is_some()),));
            });
            self.ask(frame, text, true, None, answer, || ());
        }

        #[unsafe(method(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:))]
        fn prompt(
            &self,
            _: &WKWebView,
            text: &NSString,
            typed_before: Option<&NSString>,
            frame: &WKFrameInfo,
            answer: &block2::DynBlock<dyn Fn(*mut NSString)>,
        ) {
            let answer = answer.copy();
            let answer = Answer::new(move |typed: Option<Retained<NSString>>| {
                let typed = typed.as_deref().map_or(null_mut(), |typed| {
                    std::ptr::from_ref(typed).cast_mut()
                });
                answer.call((typed,));
            });
            let before = typed_before.map_or_else(String::new, |text| words(text, LONGEST_TEXT));
            let field = NSTextField::textFieldWithString(&NSString::from_str(&before), self.mtm());
            field.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(230.0, 24.0)));
            let typed = field.clone();
            self.ask(frame, text, true, Some(&field), answer, move || typed.stringValue());
        }

        #[unsafe(method(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:))]
        fn choose_files(
            &self,
            _: &WKWebView,
            wanted: &WKOpenPanelParameters,
            frame: &WKFrameInfo,
            answer: &block2::DynBlock<dyn Fn(*mut NSArray<NSURL>)>,
        ) {
            let answer = answer.copy();
            let answer = Answer::new(move |files: Option<Retained<NSArray<NSURL>>>| {
                let files = files.as_deref().map_or(null_mut(), |files| {
                    std::ptr::from_ref(files).cast_mut()
                });
                answer.call((files,));
            });
            let panel = NSOpenPanel::openPanel(self.mtm());
            // SAFETY: plain getters.
            unsafe {
                panel.setAllowsMultipleSelection(wanted.allowsMultipleSelection());
                panel.setCanChooseDirectories(wanted.allowsDirectories());
            }
            let why = format!("{} gets what you choose.", self.who_asks(frame));
            panel.setMessage(Some(&NSString::from_str(&why)));
            let chosen = panel.clone();
            let sheet: Retained<NSWindow> = panel.clone().into_super().into_super().into_super();
            self.show(sheet, answer, move |code| {
                Choice::from_panel(code, || chosen.URLs())
            }, move |window, done| {
                panel.beginSheetModalForWindow_completionHandler(window, done);
            });
        }

        #[unsafe(method(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:))]
        fn microphone(
            &self,
            _: &WKWebView,
            _: &WKSecurityOrigin,
            _: &WKFrameInfo,
            wanted: WKMediaCaptureType,
            answer: &block2::DynBlock<dyn Fn(WKPermissionDecision)>,
        ) {
            let answer = answer.copy();
            let answer = Answer::new(move |decision: Option<WKPermissionDecision>| {
                answer.call((decision.unwrap_or(WKPermissionDecision::Deny),));
            });
            let Some(page) = self.page() else { return };
            let decision = microphone(wanted, || {
                page.may_ask() && page.questions.microphone.may_ask(page.view.last_press())
            });
            page.when_in_front(move || answer.give(Some(decision)));
        }
    }
);

/// What the person did with a sheet.
enum Choice<T> {
    Answer(T),
    Cancel,
    ClosePage,
}

impl<T> Choice<T> {
    fn from_panel(code: NSModalResponse, chosen: impl FnOnce() -> T) -> Self {
        if code == NSModalResponseOK {
            Self::Answer(chosen())
        } else {
            Self::Cancel
        }
    }

    /// A code that is none of the buttons is a sheet that was ended from outside.
    fn from_alert(code: NSModalResponse, buttons: &[Button], answer: impl FnOnce() -> T) -> Self {
        let pressed = usize::try_from(code - NSAlertFirstButtonReturn)
            .ok()
            .and_then(|place| buttons.get(place));
        match pressed {
            Some(Button::Ok) => Self::Answer(answer()),
            Some(Button::ClosePage) => Self::ClosePage,
            Some(Button::Cancel) | None => Self::Cancel,
        }
    }
}

impl Ask {
    pub fn new(page: Weak<Page>, mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(page);
        // SAFETY: the plain initializer of NSObject.
        unsafe { msg_send![super(this), init] }
    }

    fn page(&self) -> Option<Rc<Page>> {
        self.ivars().upgrade()
    }

    /// An address that no page of HQ's shows, such as `mailto:`, is dealt with here already.
    /// WebKit asks about it only once the new page is there, and that would stay empty. A page
    /// without an address yet is one that the other will write itself.
    fn open_page(
        &self,
        configuration: &WKWebViewConfiguration,
        action: &WKNavigationAction,
    ) -> Option<Retained<WKWebView>> {
        let page = self.page()?;
        // SAFETY: a plain getter.
        let url = unsafe { action.request().URL() };
        let wanted = url.and_then(|url| Some((address_of(&url)?, url)));
        if let Some((address, url)) = wanted.filter(|(address, _)| !address.is_empty()) {
            if !stays_in_hq(&page, &url, &address, true) {
                return None;
            }
        }
        if !page.view.take_press() {
            return None;
        }
        let opened = page
            .owner
            .open_another(|hq, owner| PageView::with(hq, configuration, owner))?;
        Some(Retained::clone(&opened.page().view).into_super())
    }

    fn who_asks(&self, frame: &WKFrameInfo) -> String {
        name_of(site_of(frame), self.page().and_then(|page| page.site()))
    }

    fn ask<T: 'static>(
        &self,
        frame: &WKFrameInfo,
        text: &NSString,
        can_cancel: bool,
        field: Option<&NSTextField>,
        answer: Rc<Answer<T>>,
        read: impl Fn() -> T + 'static,
    ) {
        let asked = self.page().map_or(0, |page| page.questions.count());
        let buttons = buttons(can_cancel, asked);
        let alert = NSAlert::new(self.mtm());
        let who = format!("{} says", self.who_asks(frame));
        alert.setMessageText(&NSString::from_str(&who));
        for button in &buttons {
            alert.addButtonWithTitle(&NSString::from_str(button.name()));
        }
        if let Some(field) = field {
            alert.setAccessoryView(Some(field));
            alert.window().setInitialFirstResponder(Some(field));
        }
        // Last, because everything else in the sheet takes room too.
        shorten(&words(text, LONGEST_TEXT), |text| {
            alert.setInformativeText(&NSString::from_str(text));
            alert.layout();
            alert.window().frame().size.height <= HIGHEST_SHEET
        });
        self.show(
            alert.window(),
            answer,
            move |code| Choice::from_alert(code, &buttons, &read),
            move |window, done| {
                alert.beginSheetModalForWindow_completionHandler(window, Some(done));
            },
        );
    }

    /// Nothing is asked for a page that nobody sees: dropping the answer is "cancel".
    fn show<T: 'static>(
        &self,
        sheet: Retained<NSWindow>,
        answer: Rc<Answer<T>>,
        choice: impl Fn(NSModalResponse) -> Choice<T> + 'static,
        begin: impl FnOnce(&NSWindow, &block2::DynBlock<dyn Fn(NSModalResponse)>) + 'static,
    ) {
        if let Some(page) = self.page().filter(|page| page.may_ask()) {
            let this = self.retain();
            page.when_in_front(move || this.begin(sheet, answer, choice, begin));
        }
    }

    fn begin<T: 'static>(
        &self,
        sheet: Retained<NSWindow>,
        answer: Rc<Answer<T>>,
        choice: impl Fn(NSModalResponse) -> Choice<T> + 'static,
        begin: impl FnOnce(&NSWindow, &block2::DynBlock<dyn Fn(NSModalResponse)>),
    ) {
        let Some(page) = self.page() else { return };
        let Some(window) = page.window() else { return };
        page.questions.add(sheet.clone(), &answer);
        let page = self.ivars().clone();
        let done = block2::RcBlock::new(move |code: NSModalResponse| {
            let page = page.upgrade();
            if let Some(page) = &page {
                page.questions.forget(&sheet);
            }
            match choice(code) {
                Choice::Answer(chosen) => answer.give(Some(chosen)),
                Choice::Cancel => answer.give(None),
                Choice::ClosePage => {
                    answer.give(None);
                    if let Some(page) = page {
                        page.close_soon();
                    }
                }
            }
        });
        begin(&window, &done);
    }
}

/// The name of a part of a page. A page can hold parts of other sites, and it can make one that
/// belongs to no site.
fn site_of(frame: &WKFrameInfo) -> Option<String> {
    // SAFETY: plain getters.
    let (host, port) = unsafe {
        let origin = frame.securityOrigin();
        (words(&origin.host(), LONGEST_SITE), origin.port())
    };
    match (host.is_empty(), port) {
        (true, _) => None,
        (false, 0) => Some(host),
        (false, port) => Some(format!("{host}:{port}")),
    }
}

/// `part` is the one that asks. One without a name stands under the name of the page, or a page
/// could ask without its own being said. A text of HTML has none at all.
fn name_of(part: Option<String>, page: Option<String>) -> String {
    part.or_else(|| page.map(|site| format!("A part of {site}")))
        .unwrap_or_else(|| "This page".to_string())
}

/// Puts in as much of the text as there is room for. It is tried and measured, not counted: a
/// line can end with letters that no list of ours has, and a letter can be as wide as a word.
fn shorten(text: &str, put_in: impl Fn(&str) -> bool) {
    let mut length = text.chars().count();
    let mut shown = text.to_string();
    while !put_in(&shown) && length > 0 {
        length /= 2;
        shown = text.chars().take(length).chain(['…']).collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    type Given = Rc<RefCell<Vec<Option<u8>>>>;

    fn counted() -> (Given, Rc<Answer<u8>>) {
        let given = Rc::new(RefCell::new(Vec::new()));
        let kept = given.clone();
        let answer = Answer::new(move |answer| kept.borrow_mut().push(answer));
        (given, answer)
    }

    #[test]
    fn a_question_is_answered_exactly_once() {
        let (given, answer) = counted();
        answer.give(Some(1));
        answer.give(None);
        drop(answer);
        assert_eq!(*given.borrow(), [Some(1)]);
    }

    #[test]
    fn a_question_that_waits_is_asked_once_or_cancelled_with_the_page() {
        let (questions, (given, answer)) = (Questions::default(), counted());
        questions.wait(move || answer.give(Some(1)));
        assert_eq!(given.borrow().len(), 0);
        questions.ask_those_that_wait();
        questions.ask_those_that_wait();
        questions.cancel_all();
        assert_eq!(*given.borrow(), [Some(1)]);

        let (given, answer) = counted();
        questions.wait(move || answer.give(Some(1)));
        questions.cancel_all();
        questions.ask_those_that_wait();
        assert_eq!(*given.borrow(), [None]);
    }

    #[test]
    fn a_question_that_is_dropped_is_answered_with_cancel() {
        let (given, answer) = counted();
        drop(answer);
        assert_eq!(*given.borrow(), [None]);
    }

    #[test]
    fn from_the_second_question_on_the_page_can_be_closed_in_it() {
        assert_eq!(buttons(false, 0), [Button::Ok]);
        assert_eq!(buttons(true, 0), [Button::Ok, Button::Cancel]);
        assert_eq!(buttons(false, 1), [Button::Ok, Button::ClosePage]);
        assert_eq!(
            buttons(true, 7),
            [Button::Ok, Button::Cancel, Button::ClosePage]
        );
    }

    #[test]
    fn each_button_does_what_it_says() {
        let all = buttons(true, 1);
        let pressed = |place| Choice::from_alert(NSAlertFirstButtonReturn + place, &all, || 1);
        assert!(matches!(pressed(0), Choice::Answer(1)));
        assert!(matches!(pressed(1), Choice::Cancel));
        assert!(matches!(pressed(2), Choice::ClosePage));
        let ended = Choice::from_alert(NSModalResponseAbort, &all, || 1);
        assert!(matches!(ended, Choice::Cancel));
        let alone = Choice::from_alert(NSAlertFirstButtonReturn + 1, &buttons(false, 1), || 1);
        assert!(matches!(alone, Choice::ClosePage));
    }

    #[test]
    fn the_microphone_is_asked_for_and_the_camera_refused() {
        use WKMediaCaptureType as Wanted;
        let ask = WKPermissionDecision::Prompt;
        assert_eq!(microphone(Wanted::Microphone, || true), ask);
        for (wanted, may_ask) in [
            (Wanted::Microphone, false),
            (Wanted::Camera, true),
            (Wanted::CameraAndMicrophone, true),
        ] {
            assert_eq!(microphone(wanted, || may_ask), WKPermissionDecision::Deny);
        }
    }

    #[test]
    fn a_page_asks_for_the_microphone_again_only_after_a_press_in_it() {
        let microphone = Microphone::default();
        assert!(microphone.may_ask(None), "as it loads");
        assert!(!microphone.may_ask(None), "it loaded itself again");
        assert!(microphone.may_ask(Some(5.0)), "the person joined");
        assert!(!microphone.may_ask(Some(5.0)));
        assert!(microphone.may_ask(Some(9.0)));
        microphone.begin();
        assert!(microphone.may_ask(Some(9.0)), "the person loaded it again");
        assert!(!microphone.may_ask(Some(9.0)));
    }

    #[test]
    fn a_part_without_a_name_stands_under_the_name_of_the_page() {
        let named = |name: &str| Some(name.to_string());
        assert_eq!(
            name_of(named("pay.example"), named("a.example")),
            "pay.example"
        );
        assert_eq!(
            name_of(None, named("a.example:81")),
            "A part of a.example:81"
        );
        assert_eq!(name_of(None, None), "This page");
    }

    #[test]
    fn a_long_text_leaves_room_for_the_buttons() {
        let shown = |text: &str, room: usize| {
            let last = RefCell::new(String::new());
            shorten(text, |text| {
                last.replace(text.to_string());
                text.chars().count() <= room
            });
            last.into_inner()
        };
        assert_eq!(shown("a\nb", 3), "a\nb");
        assert_eq!(
            shown(&"\u{2028}".repeat(8), 5),
            "\u{2028}\u{2028}\u{2028}\u{2028}…"
        );
        assert_eq!(shown("abc", 1), "…");
        assert_eq!(shown("abc", 0), "…", "it ends when nothing helps");
    }
}
