//! Notices that something about a page is different, that nobody can see HQ's window any more,
//! and that the person has come back to HQ from another program. It only says that it is time to look, not what is different: a page can do this
//! thousands of times a second, and reading it each time would be work.

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol};
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSApplicationDidBecomeActiveNotification, NSWindow};
use objc2_foundation::{
    ns_string, NSDictionary, NSKeyValueChangeKey, NSKeyValueObservingOptions, NSNotification,
    NSNotificationCenter, NSObjectNSKeyValueObserverRegistration, NSString,
};
use objc2_web_kit::WKWebView;
use std::ffi::c_void;
use std::ptr::null_mut;

/// `URL` is not what is told, see `Page::now`. That it changes is the sign for the address, the
/// title and the way back to be looked at.
const OF_A_PAGE: [&str; 5] = ["URL", "title", "loading", "canGoBack", "canGoForward"];

/// Where it is time to look.
#[derive(Clone, Copy, Debug)]
pub enum Sign {
    Page,
    Window,
    /// HQ is the program in front now.
    Front,
}

pub struct Watched {
    page: Retained<WKWebView>,
    /// HQ sometimes only hides its window, for a voice conversation or while a second window is
    /// open. Nothing else tells that then.
    window: Option<Retained<NSWindow>>,
    tell: Box<dyn Fn(Sign)>,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "HqPageWatch"]
    #[ivars = Watched]
    pub struct Watch;

    impl Watch {
        #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
        fn observe(
            &self,
            key: Option<&NSString>,
            _of: Option<&AnyObject>,
            _change: Option<&NSDictionary<NSKeyValueChangeKey, AnyObject>>,
            _context: *mut c_void,
        ) {
            let is_window = key.is_some_and(|key| key.isEqualToString(window_is_visible()));
            (self.ivars().tell)(if is_window { Sign::Window } else { Sign::Page });
        }

        #[unsafe(method(hqIsInFront:))]
        fn front(&self, _: &NSNotification) {
            (self.ivars().tell)(Sign::Front);
        }
    }

    unsafe impl NSObjectProtocol for Watch {}
);

impl Watch {
    pub fn new(
        page: Retained<WKWebView>,
        window: Option<Retained<NSWindow>>,
        tell: impl Fn(Sign) + 'static,
        mtm: MainThreadMarker,
    ) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Watched {
            page,
            window,
            tell: Box::new(tell),
        });
        // SAFETY: the plain initializer of NSObject.
        let this: Retained<Self> = unsafe { msg_send![super(this), init] };
        this.each(|of, key| {
            // SAFETY: these can be observed, and `stop` ends it while both are still there.
            unsafe {
                of.addObserver_forKeyPath_options_context(
                    &this,
                    key,
                    NSKeyValueObservingOptions::empty(),
                    null_mut(),
                );
            }
        });
        // SAFETY: the method above takes what is sent here, and `stop` ends it.
        unsafe {
            NSNotificationCenter::defaultCenter().addObserver_selector_name_object(
                &this,
                sel!(hqIsInFront:),
                Some(NSApplicationDidBecomeActiveNotification),
                None,
            );
        }
        this
    }

    /// Called once, when the page closes.
    pub fn stop(&self) {
        // SAFETY: `new` began each of them.
        self.each(|of, key| unsafe { of.removeObserver_forKeyPath(self, key) });
        // SAFETY: as above.
        unsafe { NSNotificationCenter::defaultCenter().removeObserver(self) };
    }

    fn each(&self, act: impl Fn(&NSObject, &NSString)) {
        let watched = self.ivars();
        for key in OF_A_PAGE {
            act(&watched.page, &NSString::from_str(key));
        }
        if let Some(window) = &watched.window {
            act(window, window_is_visible());
        }
    }
}

fn window_is_visible() -> &'static NSString {
    ns_string!("visible")
}
