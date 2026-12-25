//! Windows and Linux have no pages: the screens ask once, hear so, and open links in the
//! person's own browser. There is nothing to make a page of here, and the types say it, so no
//! call can get further than "HQ cannot show pages here."

use super::pages::Owner;
use super::{Content, Part, Place, Tell, View};
use std::convert::Infallible;
use tauri::webview::PlatformWebview;

pub enum PageView {}

impl View for PageView {
    type Hq = Infallible;

    fn hq(_: &PlatformWebview) -> Option<Infallible> {
        None
    }

    fn new(hq: &Infallible, _: Owner<Self>) -> Self {
        match *hq {}
    }

    fn load(&self, _: Content) -> Result<(), String> {
        match *self {}
    }

    fn back(&self) {
        match *self {}
    }

    fn forward(&self) {
        match *self {}
    }

    fn reload(&self) {
        match *self {}
    }

    fn stop(&self) {
        match *self {}
    }

    fn show(&self, _: &Infallible, _: Place) {
        match *self {}
    }

    fn cover(&self) {
        match *self {}
    }

    fn put_away(&self) {
        match *self {}
    }

    fn is_shown(&self) -> bool {
        match *self {}
    }

    fn has_keyboard(&self) -> bool {
        match *self {}
    }

    fn is_keyboard_free(&self) -> bool {
        match *self {}
    }

    fn take_keyboard(&self) {
        match *self {}
    }

    fn let_go_of_keyboard(&self) {
        match *self {}
    }

    fn picture(&self, _: Tell<Vec<u8>>) {
        match *self {}
    }

    fn picture_of_hq(hq: &Infallible, _: Part, _: Tell<Vec<u8>>) {
        match *hq {}
    }

    /// Nothing was ever stored.
    fn forget_everything(tell: Tell<()>) {
        // It fails when nobody waits any more.
        let _ = tell.send(Ok(()));
    }

    fn close(&self) {
        match *self {}
    }
}
