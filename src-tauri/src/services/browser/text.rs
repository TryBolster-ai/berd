//! A text of HTML that a page was opened with. WebKit forgets it at once: it is in no list of
//! pages, so reload leaves an empty page, and after a link there is no way back. So it is kept
//! here, and what "back" and "forward" mean around it.
//!
//! WebKit's list only knows the pages that came after the text. A place in it is the number of
//! pages before it.

#[derive(Default)]
pub struct Text {
    html: Option<String>,
    is_shown: bool,
    /// Where in WebKit's list the page is that was reached from the text. A page that sends
    /// the person on by itself takes the same place, so this still holds then.
    next: Option<usize>,
}

impl Text {
    pub fn keep(&mut self, html: String) {
        *self = Self {
            html: Some(html),
            ..Self::default()
        };
    }

    pub fn html(&self) -> Option<&str> {
        self.html.as_deref()
    }

    /// Something is on the screen now: the text itself, or a page at this place in the list.
    pub fn arrived(&mut self, is_text: bool, place: usize) {
        if self.is_shown && !is_text {
            self.next = Some(place);
        }
        self.is_shown = is_text;
    }

    pub fn is_shown(&self) -> bool {
        self.is_shown
    }

    /// Whether "back" from the page at this place shows the text.
    pub fn is_before(&self, place: usize) -> bool {
        !self.is_shown && self.next == Some(place)
    }

    /// Whether the person was on a page after the text, and came back.
    pub fn has_next(&self) -> bool {
        self.is_shown && self.next.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown() -> Text {
        let mut text = Text::default();
        text.keep("<p>".to_string());
        text.arrived(true, 0);
        text
    }

    #[test]
    fn a_text_begins_with_nothing_around_it() {
        let text = shown();
        assert!(text.is_shown());
        assert!(!text.has_next());
        assert_eq!(text.html(), Some("<p>"));
    }

    #[test]
    fn back_from_the_first_link_shows_the_text_again() {
        let mut text = shown();
        text.arrived(false, 0);
        assert!(text.is_before(0));
        text.arrived(false, 1);
        assert!(!text.is_before(1), "back from the second is the first");
        text.arrived(false, 0);
        assert!(text.is_before(0));

        text.arrived(true, 0);
        assert!(text.has_next());
        assert!(!text.is_before(0));
        // Another link. WebKit puts it after the first one, which it still knows.
        text.arrived(false, 1);
        assert!(text.is_before(1));
    }

    #[test]
    fn a_page_without_a_text_is_left_to_webkit() {
        let mut text = Text::default();
        text.arrived(false, 0);
        assert!(!text.is_before(0));
        assert!(!text.has_next());
        assert_eq!(text.html(), None);
    }

    #[test]
    fn a_new_text_begins_anew() {
        let mut text = shown();
        text.arrived(false, 0);
        text.keep("<b>".to_string());
        text.arrived(true, 0);
        assert!(!text.has_next());
        assert_eq!(text.html(), Some("<b>"));
    }
}
