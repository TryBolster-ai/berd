//! One press, one thing. A page may leave itself, with a new page or by opening Mail, only when
//! the person has pressed something in it, and each press is good for one of these. WebKit
//! alone lets one click open four pages, and it takes a script's `a.click()` for a press, so a
//! page could open Mail again and again.

use std::cell::Cell;

/// In seconds. As long as a page may take to find out where to go, such as a sign-in that asks
/// its server first.
const GOOD_FOR: f64 = 5.0;

/// The last press in one page. Times are those of the computer's own events, in seconds since
/// it started.
#[derive(Default)]
pub struct Press {
    at: Cell<Option<f64>>,
    is_used: Cell<bool>,
}

impl Press {
    /// WebKit sends a key that the page did not take through the app once more. That is still
    /// the same press, and it has the same time.
    pub fn note(&self, at: f64) {
        if self.at.get().is_none_or(|last| at > last) {
            self.at.set(Some(at));
            self.is_used.set(false);
        }
    }

    /// When it was, however long ago.
    pub fn last(&self) -> Option<f64> {
        self.at.get()
    }

    /// Whether the page may do one such thing now.
    pub fn take(&self, now: f64) -> bool {
        let is_good = self.at.get().is_some_and(|at| now - at <= GOOD_FOR);
        is_good && !self.is_used.replace(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_that_nobody_pressed_in_may_do_nothing() {
        assert!(!Press::default().take(100.0));
    }

    #[test]
    fn one_press_is_good_for_one_thing() {
        let press = Press::default();
        press.note(100.0);
        assert!(press.take(101.0));
        assert!(!press.take(101.0));
        press.note(100.0);
        assert!(!press.take(101.0), "the same press, sent once more");
        press.note(102.0);
        assert!(press.take(102.0));
    }

    #[test]
    fn an_old_press_is_good_for_nothing() {
        let press = Press::default();
        press.note(100.0);
        assert!(!press.take(105.1));
        press.note(106.0);
        assert!(press.take(111.0));
    }
}
