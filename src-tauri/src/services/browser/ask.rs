//! What a page asks the person, and the pages that it opens.
//!
//! `alert`, `confirm`, `prompt` and choosing a file are sheets on HQ's window that name the
//! site. WebKit waits for each answer, and a question that is dropped without one ends all of
//! HQ, with every agent at work. So an `Answer` is given exactly once whatever happens, and a
//! page that goes has its sheet ended and its answers given before the view is let go of.
//!
//! A question never brings HQ to the front, see `Page::when_in_front`.

use super::view::{Page, PageView};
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

/// A sheet grows with its text, and one that is larger than the screen has no buttons that
/// could be reached.
const LONGEST_TEXT: usize = 1_000;
const MOST_LINES: usize = 12;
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
fn microphone(wanted: WKMediaCaptureType, may_ask: bool) -> WKPermissionDecision {
    if may_ask && wanted == WKMediaCaptureType::Microphone {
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
            _: &WKNavigationAction,
            _: &WKWindowFeatures,
        ) -> Option<Retained<WKWebView>> {
            self.open_page(configuration)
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
            let why = format!("{} gets what you choose.", site_of(frame));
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
            let decision = microphone(wanted, page.may_ask());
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

    fn open_page(&self, configuration: &WKWebViewConfiguration) -> Option<Retained<WKWebView>> {
        let page = self.page().filter(|page| page.view.take_press())?;
        let opened = page
            .owner
            .open_another(|hq, owner| PageView::with(hq, configuration, owner))?;
        Some(Retained::clone(&opened.page().view).into_super())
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
        alert.setMessageText(&NSString::from_str(&format!("{} says", site_of(frame))));
        alert.setInformativeText(&NSString::from_str(&short(&words(text, LONGEST_TEXT))));
        for button in &buttons {
            alert.addButtonWithTitle(&NSString::from_str(button.name()));
        }
        if let Some(field) = field {
            alert.setAccessoryView(Some(field));
            alert.window().setInitialFirstResponder(Some(field));
        }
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

/// Who asks, as in the address: a page can hold parts of other sites. A text of HTML has none.
fn site_of(frame: &WKFrameInfo) -> String {
    // SAFETY: plain getters.
    let (host, port) = unsafe {
        let origin = frame.securityOrigin();
        (words(&origin.host(), LONGEST_SITE), origin.port())
    };
    match (host.is_empty(), port) {
        (true, _) => "This page".to_string(),
        (false, 0) => host,
        (false, port) => format!("{host}:{port}"),
    }
}

fn short(text: &str) -> String {
    let lines: Vec<_> = text.lines().take(MOST_LINES).collect();
    lines.join("\n")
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
        assert_eq!(microphone(Wanted::Microphone, true), ask);
        for (wanted, may_ask) in [
            (Wanted::Microphone, false),
            (Wanted::Camera, true),
            (Wanted::CameraAndMicrophone, true),
        ] {
            assert_eq!(microphone(wanted, may_ask), WKPermissionDecision::Deny);
        }
    }

    #[test]
    fn a_long_text_leaves_room_for_the_buttons() {
        assert_eq!(short("a\nb"), "a\nb");
        assert_eq!(short(&"a\n".repeat(500)).lines().count(), MOST_LINES);
    }
}
