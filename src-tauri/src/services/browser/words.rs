//! Text that a page wrote, as text of ours. A page can cut a letter in two, for example an
//! emoji in its title. The usual way to turn a system's text into ours ends the app then, or
//! does something undefined. Here such a half becomes a mark, and it is the only way that text
//! of a page is read.

use objc2_foundation::{NSRange, NSString};
use std::ptr::NonNull;

/// At most `most` letters: a page can write fifty million into its title.
pub fn words(text: &NSString, most: usize) -> String {
    let length = text.length().min(most);
    let mut letters = vec![0_u16; length];
    if let Some(start) = NonNull::new(letters.as_mut_ptr()) {
        // SAFETY: there is room for exactly the letters that are asked for, and the text has them.
        unsafe { text.getCharacters_range(start, NSRange::new(0, length)) };
    }
    String::from_utf16_lossy(&letters)
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::rc::Retained;
    use objc2::AllocAnyThread;

    fn written(letters: &[u16]) -> Retained<NSString> {
        let start = NonNull::from(letters).cast();
        // SAFETY: it copies the letters it is given.
        unsafe { NSString::initWithCharacters_length(NSString::alloc(), start, letters.len()) }
    }

    #[test]
    fn half_an_emoji_becomes_a_mark() {
        let cut = written(&[0x61, 0xD83D]);
        assert_eq!(words(&cut, 100), "a\u{FFFD}");
        let other_half = written(&[0xDE00, 0x62]);
        assert_eq!(words(&other_half, 100), "\u{FFFD}b");
    }

    #[test]
    fn whole_text_stays_as_it_is_and_has_an_end() {
        let text = NSString::from_str("Größe 😀 ok");
        assert_eq!(words(&text, 100), "Größe 😀 ok");
        assert_eq!(words(&text, 5), "Größe");
        assert_eq!(words(&text, 7), "Größe \u{FFFD}", "cut in the emoji");
        assert_eq!(words(&NSString::new(), 100), "");
    }
}
