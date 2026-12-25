//! Has the keyboard after a page let go of it, until HQ, a page or the person takes it.
//!
//! It is not handed to HQ: the cursor may still be in the message box there, and the next
//! letters are not meant for it. It used to go to the window, which does nothing with letters
//! either. But then Cmd+W reached the app's menu and closed HQ with every agent at work, and
//! whoever closes two tabs in a row presses it a second time before HQ has the keyboard again.
//! So that one key does nothing here. All others go on to the menu, such as Cmd+Q.

use super::keys::{heard_in, Heard};
use super::HqKey;
use objc2::rc::Retained;
use objc2::runtime::NSObjectProtocol;
use objc2::{define_class, msg_send, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSEvent, NSResponder, NSView, NSWindow};

define_class!(
    /// It has no size, so nobody sees it or presses it.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "HqNobody"]
    pub struct Nobody;

    unsafe impl NSObjectProtocol for Nobody {}

    impl Nobody {
        #[unsafe(method(acceptsFirstResponder))]
        fn accepts_first_responder(&self) -> bool {
            true
        }

        /// The Tab key does not lead here.
        #[unsafe(method(canBecomeKeyView))]
        fn can_become_key_view(&self) -> bool {
            false
        }

        /// Every view of the window is asked before the menu, also while another one has the
        /// keyboard.
        #[unsafe(method(performKeyEquivalent:))]
        fn perform_key_equivalent(&self, event: &NSEvent) -> bool {
            let has_keyboard = self.window().is_some_and(|window| has_keyboard(&window));
            has_keyboard && heard_in(event) == Some(Heard::Key(HqKey::Close))
        }
    }
);

/// The one of this window. It stays there, because it costs nothing.
pub fn of(window: &NSWindow, mtm: MainThreadMarker) -> Option<Retained<Nobody>> {
    let content = window.contentView()?;
    let there = content
        .subviews()
        .into_iter()
        .find_map(|view| view.downcast::<Nobody>().ok());
    Some(there.unwrap_or_else(|| {
        // SAFETY: the plain initializer of NSView.
        let nobody: Retained<Nobody> = unsafe { msg_send![Nobody::alloc(mtm), init] };
        content.addSubview(&nobody);
        nobody
    }))
}

pub fn has_keyboard(window: &NSWindow) -> bool {
    window
        .firstResponder()
        .is_some_and(|first| is_nobody(&first))
}

/// The window itself has it before anybody pressed or asked for it.
fn is_nobody(first: &NSResponder) -> bool {
    first.downcast_ref::<Nobody>().is_some() || first.downcast_ref::<NSWindow>().is_some()
}
