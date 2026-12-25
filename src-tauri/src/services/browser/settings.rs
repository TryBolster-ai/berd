//! What the web view of a page is made with. Nothing of HQ's is added to it, and that a page
//! cannot reach the app rests on this. A test keeps it so.

use dispatch2::MainThreadBound;
use objc2::rc::Retained;
use objc2::{available, MainThreadMarker};
use objc2_foundation::{NSDate, NSProcessInfo, NSString, NSUUID};
use objc2_web_kit::{WKAudiovisualMediaTypes, WKWebViewConfiguration, WKWebsiteDataStore};
use std::sync::OnceLock;

/// The name of the store that all pages share. It stays the same, or people would be signed out
/// of every page with an update.
const STORE: [u8; 16] = *b"hq-pages-storage";

pub fn configuration(mtm: MainThreadMarker) -> Retained<WKWebViewConfiguration> {
    // SAFETY: plain setters on an object that nobody else has yet.
    unsafe {
        let configuration = WKWebViewConfiguration::new(mtm);
        configuration.setWebsiteDataStore(storage(mtm));
        // On a Mac it starts out true, and then a page opens windows whenever it likes.
        configuration
            .preferences()
            .setJavaScriptCanOpenWindowsAutomatically(false);
        // As in Safari: no page starts to sound before the person did something in it.
        configuration.setMediaTypesRequiringUserActionForPlayback(WKAudiovisualMediaTypes::Audio);
        configuration.setApplicationNameForUserAgent(Some(&NSString::from_str(&name())));
        configuration
    }
}

/// Everything the pages stored, sign-ins too. Other stores, such as HQ's own, stay as they are.
pub fn forget_everything(mtm: MainThreadMarker, done: impl Fn() + 'static) {
    // SAFETY: every kind of data there is, since the beginning of time.
    unsafe {
        storage(mtm).removeDataOfTypes_modifiedSince_completionHandler(
            &WKWebsiteDataStore::allWebsiteDataTypes(mtm),
            &NSDate::distantPast(),
            &block2::RcBlock::new(done),
        );
    }
}

/// Never the ordinary store: HQ's own sign-in is in there. Before macOS 14 there is no second
/// one that lasts, so there pages forget their sign-ins when HQ closes.
fn storage(mtm: MainThreadMarker) -> &'static WKWebsiteDataStore {
    static STORAGE: OnceLock<MainThreadBound<Retained<WKWebsiteDataStore>>> = OnceLock::new();
    STORAGE
        .get_or_init(|| {
            // SAFETY: the name is not zero, which is the only one that is not allowed.
            let store = unsafe {
                if available!(macos = 14.0) {
                    WKWebsiteDataStore::dataStoreForIdentifier(&NSUUID::from_bytes(STORE), mtm)
                } else {
                    WKWebsiteDataStore::nonPersistentDataStore(mtm)
                }
            };
            MainThreadBound::new(store, mtm)
        })
        .get(mtm)
}

/// Pages see Safari. Some refuse a browser that does not say its version, and some then show a
/// page for old ones. It is Safari's engine, so what they send fits.
fn name() -> String {
    let system = NSProcessInfo::processInfo().operatingSystemVersion();
    format!(
        "Version/{}.0 Safari/605.1.15",
        safari_of(system.majorVersion)
    )
}

/// The Safari that came with this macOS. Since 26 they count together.
fn safari_of(system: isize) -> isize {
    if system >= 26 {
        system
    } else {
        system + 3
    }
}

#[cfg(test)]
mod tests {
    use super::safari_of;

    #[test]
    fn knows_the_safari_of_a_system() {
        assert_eq!(safari_of(12), 15);
        assert_eq!(safari_of(15), 18);
        assert_eq!(safari_of(26), 26);
    }
}
