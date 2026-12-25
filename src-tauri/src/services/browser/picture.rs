//! Pictures of a page or of a part of HQ, for marking up what should change. A picture is all
//! that HQ ever gets of what a page shows.

use super::Tell;
use objc2::rc::{autoreleasepool, Retained};
use objc2::{AllocAnyThread, MainThreadMarker};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
use objc2_core_graphics::CGImage;
use objc2_foundation::{NSDictionary, NSError, NSRect};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use std::cell::Cell;
use std::ptr::null_mut;

const NO_PICTURE: &str = "There is no picture of this page.";

/// A PNG in the screen's own pixels: all that is visible, or the part. It is made of the
/// picture on another thread, because that takes a while for a large one and HQ would stand
/// still. A page that hangs never answers, and nothing is told then.
pub fn take(of: &WKWebView, part: Option<NSRect>, tell: Tell<Vec<u8>>, mtm: MainThreadMarker) {
    let tell = Cell::new(Some(tell));
    let done = block2::RcBlock::new(move |image: *mut NSImage, _: *mut NSError| {
        let Some(tell) = tell.take() else { return };
        // SAFETY: WebKit gives a picture or nothing.
        match unsafe { image.as_ref() }.and_then(pixels) {
            // It fails when nobody waits any more.
            Some(pixels) => drop(std::thread::spawn(move || tell.send(png(&pixels)))),
            None => drop(tell.send(Err(NO_PICTURE.to_string()))),
        }
    });
    // SAFETY: a new object, and a block that WebKit keeps until it has called it.
    unsafe {
        let wanted = WKSnapshotConfiguration::new(mtm);
        if let Some(part) = part {
            wanted.setRect(part);
        }
        of.takeSnapshotWithConfiguration_completionHandler(Some(&wanted), &done);
    }
}

/// Unlike the picture itself these may go to another thread.
fn pixels(image: &NSImage) -> Option<Retained<CGImage>> {
    // SAFETY: without a place and without wishes it gives the picture as it is.
    unsafe { image.CGImageForProposedRect_context_hints(null_mut(), None, None) }
}

fn png(pixels: &CGImage) -> Result<Vec<u8>, String> {
    autoreleasepool(|_| {
        let image = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), pixels);
        // SAFETY: no wishes for how it is made.
        let png: Option<Retained<_>> = unsafe {
            image.representationUsingType_properties(
                NSBitmapImageFileType::PNG,
                &NSDictionary::new(),
            )
        };
        png.map(|png| png.to_vec())
            .ok_or_else(|| NO_PICTURE.to_string())
    })
}
