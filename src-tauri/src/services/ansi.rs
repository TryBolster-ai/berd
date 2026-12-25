//! What programs print is made for a terminal. People read it here as plain text.

/// One line without colours and other signs for a terminal.
pub(crate) fn strip_ansi(value: &str) -> String {
    let mut chars = value.chars().peekable();
    let mut output = String::new();

    while let Some(ch) = chars.next() {
        if ch == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for next in chars.by_ref() {
                    if ('\u{40}'..='\u{7e}').contains(&next) {
                        break;
                    }
                }
            }
            continue;
        }

        if ch.is_ascii_control() {
            continue;
        }

        output.push(ch);
    }

    output
}
