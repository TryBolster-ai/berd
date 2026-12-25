//! Who has the keyboard, HQ or a page, and what a page's own web view hears of it: the presses
//! of the person, and HQ's own keys.
//!
//! What somebody types into a page can be a password, and what they type in HQ can be private.
//! Neither may end up in the other because a script asked for the keyboard. WebKit lets both
//! do that. A `focus()` in HQ's screens takes the keyboard out of a page, and the chat calls
//! that by itself. A page takes it out of HQ with a field that has `autofocus`. So it moves
//! only when the person presses somewhere, or when `Pages` says so.
//!
//! VoiceOver moves the keyboard the way a script does, and it cannot be told apart. While it
//! runs, nothing is refused.

use super::press::Press;
use super::{nobody, HqKey};
use objc2::rc::Retained;
use objc2::runtime::NSObjectProtocol;
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSMenu, NSResponder, NSView,
    NSWindow, NSWorkspace,
};
use objc2_foundation::{NSPoint, NSProcessInfo, NSRect, NSSize};
use objc2_web_kit::{WKWebView, WKWebViewConfiguration};
use std::cell::Cell;

/// What the web view of a page tells its page.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Heard {
    HasKeyboard,
    /// One of HQ's own keys. The page has let go of the keyboard.
    Key(HqKey),
    Back,
    Forward,
    Reload,
}

pub struct Keyboard {
    /// Set while `Pages` moves the keyboard itself.
    may_move: Cell<bool>,
    /// The time of the event under which the page got it. AppKit's "current event" stays the
    /// same until the next one, so that press must not count as a press somewhere else.
    got_it_at: Cell<f64>,
    /// The time of a key that the page is asked about first. It comes once more when the page
    /// does not take it.
    asked_at: Cell<f64>,
    press: Press,
    hear: Box<dyn Fn(Heard)>,
}

define_class!(
    /// The web view of a page.
    #[unsafe(super(WKWebView))]
    #[thread_kind = MainThreadOnly]
    #[name = "HqPageWebView"]
    #[ivars = Keyboard]
    pub struct PageWebView;

    impl PageWebView {
        #[unsafe(method(becomeFirstResponder))]
        fn become_first_responder(&self) -> bool {
            let is_wanted = self.ivars().may_move.get()
                || self.is_pressed(|hit| hit.isDescendantOf(self))
                || self.has_voice_over();
            // SAFETY: WebKit's own answer, which returns a BOOL.
            let has_it = is_wanted && unsafe { msg_send![super(self), becomeFirstResponder] };
            if has_it {
                self.ivars().got_it_at.set(self.now());
                (self.ivars().hear)(Heard::HasKeyboard);
            }
            has_it
        }

        #[unsafe(method(resignFirstResponder))]
        fn resign_first_responder(&self) -> bool {
            let is_wanted = self.ivars().may_move.get()
                || self.is_pressed(|hit| !hit.isDescendantOf(self))
                || self.has_voice_over();
            // SAFETY: WebKit's own answer, which returns a BOOL.
            is_wanted && unsafe { msg_send![super(self), resignFirstResponder] }
        }

        /// The Tab key goes round in HQ's screens as it did before there were pages. They have
        /// a stop of their own that leads into a page.
        #[unsafe(method(canBecomeKeyView))]
        fn can_become_key_view(&self) -> bool {
            false
        }

        /// Keys with Cmd come here before the page and before the app's menu, where Cmd+W would
        /// close HQ. All others are the page's own, and after it the menu's.
        #[unsafe(method(performKeyEquivalent:))]
        fn perform_key_equivalent(&self, event: &NSEvent) -> bool {
            // SAFETY: WebKit's own answer, which returns a BOOL.
            self.is_taken(event) || unsafe { msg_send![super(self), performKeyEquivalent: event] }
        }

        #[unsafe(method(keyDown:))]
        fn key_down(&self, event: &NSEvent) {
            self.note_press(event);
            // SAFETY: what WebKit does with it, and so with the ones below.
            unsafe { msg_send![super(self), keyDown: event] }
        }

        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, event: &NSEvent) {
            self.note_press(event);
            unsafe { msg_send![super(self), mouseDown: event] }
        }

        #[unsafe(method(rightMouseDown:))]
        fn right_mouse_down(&self, event: &NSEvent) {
            self.note_press(event);
            unsafe { msg_send![super(self), rightMouseDown: event] }
        }

        #[unsafe(method(otherMouseDown:))]
        fn other_mouse_down(&self, event: &NSEvent) {
            self.note_press(event);
            unsafe { msg_send![super(self), otherMouseDown: event] }
        }

        /// "Open Link in New Window" is pressed in a menu, not in the page.
        #[unsafe(method(didCloseMenu:withEvent:))]
        fn did_close_menu(&self, menu: &NSMenu, event: Option<&NSEvent>) {
            self.ivars().press.note(uptime());
            unsafe { msg_send![super(self), didCloseMenu: menu, withEvent: event] }
        }
    }
);

impl PageWebView {
    pub fn new(
        configuration: &WKWebViewConfiguration,
        hear: Box<dyn Fn(Heard)>,
        mtm: MainThreadMarker,
    ) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Keyboard {
            may_move: Cell::new(false),
            got_it_at: Cell::new(0.0),
            asked_at: Cell::new(0.0),
            press: Press::default(),
            hear,
        });
        let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0));
        // SAFETY: the initializer of WKWebView with the arguments it declares.
        let this: Retained<Self> =
            unsafe { msg_send![super(this), initWithFrame: frame, configuration: configuration] };
        this.keep_scripts_from_the_keyboard();
        this
    }

    /// Refusing in `becomeFirstResponder` keeps the keyboard from the page, but AppKit has
    /// taken it from HQ by then, and the person would type into nothing. WebKit has a switch
    /// that stops it before that. It is not a public one, so it is only used while it is there,
    /// and what must never happen does not rest on it.
    fn keep_scripts_from_the_keyboard(&self) {
        if self.respondsToSelector(sel!(_setShouldSuppressFirstResponderChanges:)) {
            // SAFETY: it is there, takes one BOOL and returns nothing.
            unsafe { msg_send![self, _setShouldSuppressFirstResponderChanges: true] }
        }
    }

    pub fn has_keyboard(&self) -> bool {
        self.first_responder()
            .and_then(|first| first.downcast::<NSView>().ok())
            .is_some_and(|first| first.isDescendantOf(self))
    }

    pub fn is_keyboard_free(&self) -> bool {
        self.window()
            .is_some_and(|window| nobody::has_keyboard(&window))
    }

    pub fn take_keyboard(&self) {
        let other = self
            .first_responder()
            .and_then(|first| first.downcast::<PageWebView>().ok());
        if let Some(other) = other.filter(|other| !std::ptr::eq(&**other, self)) {
            other.let_go_of_keyboard();
        }
        self.move_keyboard(Some(self));
    }

    /// Nobody has it then, see `nobody.rs`.
    pub fn let_go_of_keyboard(&self) {
        if self.has_keyboard() {
            let nobody = self
                .window()
                .and_then(|window| nobody::of(&window, self.mtm()));
            self.move_keyboard(nobody.as_deref().map(|nobody| &***nobody));
        }
    }

    /// Whether the page may do one thing that leaves it, see `press.rs`.
    pub fn take_press(&self) -> bool {
        self.ivars().press.take(uptime())
    }

    /// When the person last pressed something in the page.
    pub fn last_press(&self) -> Option<f64> {
        self.ivars().press.last()
    }

    /// A key that is held down is one press.
    fn note_press(&self, event: &NSEvent) {
        if event.r#type() != NSEventType::KeyDown || !event.isARepeat() {
            self.ivars().press.note(event.timestamp());
        }
    }

    /// Whether it is one of HQ's keys, pressed in this page. It is dealt with then.
    fn is_taken(&self, event: &NSEvent) -> bool {
        if !self.has_keyboard() {
            return false;
        }
        let heard = heard_in(event).filter(|heard| self.is_ours(*heard, event));
        match heard {
            Some(Heard::Key(_)) => self.let_go_of_keyboard(),
            Some(_) => {}
            None => self.note_press(event),
        }
        heard.inspect(|heard| (self.ivars().hear)(*heard)).is_some()
    }

    /// Cmd+K is a search in many pages too, so the page is asked first. When it does not take
    /// the key, WebKit sends the same event through the app once more.
    fn is_ours(&self, heard: Heard, event: &NSEvent) -> bool {
        let asked_at = self.ivars().asked_at.replace(event.timestamp());
        heard != Heard::Key(HqKey::Search) || asked_at == event.timestamp()
    }

    fn move_keyboard(&self, to: Option<&NSResponder>) {
        if let Some(window) = self.window() {
            self.ivars().may_move.set(true);
            window.makeFirstResponder(to);
            self.ivars().may_move.set(false);
        }
    }

    fn first_responder(&self) -> Option<Retained<NSResponder>> {
        self.window()?.firstResponder()
    }

    /// Whether the person has just pressed on something in this window that `is_it`.
    fn is_pressed(&self, is_it: impl Fn(&NSView) -> bool) -> bool {
        let (Some(window), Some(event)) = (self.window(), self.current_event()) else {
            return false;
        };
        let is_press = matches!(
            event.r#type(),
            NSEventType::LeftMouseDown | NSEventType::RightMouseDown | NSEventType::OtherMouseDown
        );
        is_press
            && event.windowNumber() == window.windowNumber()
            && event.timestamp() > self.ivars().got_it_at.get()
            && view_at(&window, event.locationInWindow()).is_some_and(|hit| is_it(&hit))
    }

    fn now(&self) -> f64 {
        self.current_event().map_or(0.0, |event| event.timestamp())
    }

    fn current_event(&self) -> Option<Retained<NSEvent>> {
        NSApplication::sharedApplication(self.mtm()).currentEvent()
    }

    fn has_voice_over(&self) -> bool {
        NSWorkspace::sharedWorkspace().isVoiceOverEnabled()
    }
}

fn view_at(window: &NSWindow, point: NSPoint) -> Option<Retained<NSView>> {
    let content = window.contentView()?;
    // SAFETY: the window holds it.
    let around = unsafe { content.superview() }?;
    content.hitTest(around.convertPoint_fromView(point, None))
}

/// The clock of events.
fn uptime() -> f64 {
    NSProcessInfo::processInfo().systemUptime()
}

pub fn heard_in(event: &NSEvent) -> Option<Heard> {
    let held = event.modifierFlags();
    let only_with_shift = NSEventModifierFlags::Command | NSEventModifierFlags::Shift;
    let others = NSEventModifierFlags::Option | NSEventModifierFlags::Control;
    if !held.contains(NSEventModifierFlags::Command) || held.intersects(others) {
        return None;
    }
    let letter = event.charactersIgnoringModifiers()?.to_string();
    heard_key(&letter.to_lowercase(), held.contains(only_with_shift))
}

/// The keys of HQ's coding page, held with Cmd. All others stay the page's own, such as Cmd+B
/// for bold: whoever types in a page means the page.
fn heard_key(letter: &str, with_shift: bool) -> Option<Heard> {
    Some(match (letter, with_shift) {
        ("l", false) => Heard::Key(HqKey::Address),
        ("w", false) => Heard::Key(HqKey::Close),
        ("\\", false) => Heard::Key(HqKey::Panel),
        ("b", true) => Heard::Key(HqKey::Browser),
        ("k", false) => Heard::Key(HqKey::Search),
        ("m", true) => Heard::Key(HqKey::Message),
        ("[", false) => Heard::Back,
        ("]", false) => Heard::Forward,
        ("r", false) => Heard::Reload,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_keys_of_hq_and_leaves_the_others_to_the_page() {
        for (letter, with_shift, heard) in [
            ("l", false, Heard::Key(HqKey::Address)),
            ("w", false, Heard::Key(HqKey::Close)),
            ("\\", false, Heard::Key(HqKey::Panel)),
            ("b", true, Heard::Key(HqKey::Browser)),
            ("k", false, Heard::Key(HqKey::Search)),
            ("m", true, Heard::Key(HqKey::Message)),
            ("r", false, Heard::Reload),
            ("[", false, Heard::Back),
            ("]", false, Heard::Forward),
        ] {
            assert_eq!(heard_key(letter, with_shift), Some(heard), "{letter}");
            assert_eq!(heard_key(letter, !with_shift), None, "{letter}");
        }
        for letter in ["b", "j", "c", "v", "a", "z", "q", "m"] {
            assert_eq!(heard_key(letter, false), None, "{letter}");
        }
    }
}
