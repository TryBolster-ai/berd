//! How often the screens hear of a page. A page can change its title two thousand times a
//! second, and each of them would be work for HQ's own screen. So what it does is only looked
//! at about ten times a second, and only what is different is told. The newest state is never
//! left out: a sign that comes too early is looked at a little later.

use std::time::{Duration, Instant};

/// The shortest time between two looks at one page.
const PAUSE: Duration = Duration::from_millis(100);
/// One step of a page changes several things one after the other, its address and its title
/// for example. They are told together.
const SETTLE: Duration = Duration::from_millis(20);

/// What a page is like at the moment.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Now {
    pub address: String,
    pub title: String,
    pub loading: bool,
    /// The address that the person asked for is what loads. The screens show it until then, so
    /// they have to know when a page has put something else in its place.
    pub on_its_way: bool,
    pub can_go_back: bool,
    pub can_go_forward: bool,
}

/// Why something is not shown.
#[derive(Clone, Debug, PartialEq)]
pub enum Trouble {
    Failed { address: String, words: String },
    CannotShow { address: String },
}

/// What is told after a look, the trouble last: it is about what came after the page that is
/// there.
#[derive(Debug, Default, PartialEq)]
pub struct Told {
    pub now: Option<Now>,
    pub trouble: Option<Trouble>,
}

#[derive(Default)]
pub struct News {
    told: Option<Now>,
    trouble: Option<Trouble>,
    looked_at: Option<Instant>,
    is_look_due: bool,
}

impl News {
    /// Something is different. Says in how long to look, or nothing when a look is due anyway.
    pub fn sign(&mut self, at: Instant) -> Option<Duration> {
        if self.is_look_due {
            return None;
        }
        self.is_look_due = true;
        let rest = self
            .looked_at
            .map_or(Duration::ZERO, |last| PAUSE.saturating_sub(at - last));
        Some(rest.max(SETTLE))
    }

    /// Something did not open. Only the newest is told, for a page can try as often as it
    /// likes. It is told again when the same happens again: the person has tried again.
    pub fn trouble(&mut self, trouble: Trouble) {
        self.trouble = Some(trouble);
    }

    /// Something else is on its way or has arrived, so what went wrong before is over.
    pub fn forget_trouble(&mut self) {
        self.trouble = None;
    }

    /// The person has asked for an address, and the screens show it already. So the next look is
    /// told in any case: the page before can end that load within a moment, and then nothing
    /// would be different from what was told last.
    pub fn tell_in_any_case(&mut self) {
        self.told = None;
    }

    pub fn look(&mut self, now: Now, at: Instant) -> Told {
        self.is_look_due = false;
        self.looked_at = Some(at);
        let is_new = self.told.as_ref() != Some(&now);
        if is_new {
            self.told = Some(now.clone());
        }
        Told {
            now: is_new.then_some(now),
            trouble: self.trouble.take(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn titled(title: &str) -> Now {
        Now {
            title: title.to_string(),
            ..Now::default()
        }
    }

    fn failed(address: &str) -> Trouble {
        Trouble::Failed {
            address: address.to_string(),
            words: "no".to_string(),
        }
    }

    #[test]
    fn a_flood_is_told_ten_times_a_second_and_ends_with_the_newest() {
        let start = Instant::now();
        let mut news = News::default();
        let (mut due, mut told) = (None, Vec::new());
        // Two titles in each millisecond, for one second.
        for change in 0..2000_u32 {
            let at = start + Duration::from_micros(500) * change;
            if due.is_some_and(|due| due <= at) {
                due = None;
                told.extend(news.look(titled(&change.to_string()), at).now);
            }
            if let Some(wait) = news.sign(at) {
                assert!(due.is_none(), "one look at a time");
                due = Some(at + wait);
            }
        }
        assert!((8..=11).contains(&told.len()), "{}", told.len());
        let due = due.expect("the last change is looked at too");
        assert_eq!(news.look(titled("last"), due).now, Some(titled("last")));
    }

    #[test]
    fn tells_nothing_twice() {
        let (mut news, at) = (News::default(), Instant::now());
        assert!(news.look(Now::default(), at).now.is_some(), "a new page");
        assert_eq!(news.look(Now::default(), at), Told::default());
        assert!(news.look(titled("a"), at).now.is_some());
        assert_eq!(news.look(titled("a"), at), Told::default());
        assert!(news.look(Now::default(), at).now.is_some());
    }

    #[test]
    fn tells_that_an_address_is_not_on_its_way_even_when_nothing_else_changed() {
        let (mut news, at) = (News::default(), Instant::now());
        news.look(titled("a"), at);
        news.tell_in_any_case();
        assert_eq!(news.look(titled("a"), at).now, Some(titled("a")));
        assert_eq!(news.look(titled("a"), at), Told::default());
    }

    #[test]
    fn a_page_that_was_quiet_is_looked_at_soon() {
        let (mut news, at) = (News::default(), Instant::now());
        assert_eq!(news.sign(at), Some(SETTLE));
        news.look(titled("a"), at);
        assert!(news.sign(at).is_some_and(|wait| wait == PAUSE));
        news.look(titled("b"), at);
        assert_eq!(news.sign(at + PAUSE * 5), Some(SETTLE));
    }

    #[test]
    fn trouble_is_told_after_the_state_and_again_when_it_happens_again() {
        let (mut news, at) = (News::default(), Instant::now());
        news.trouble(failed("a"));
        news.trouble(failed("b"));
        let told = news.look(titled("a"), at);
        assert_eq!(told.now, Some(titled("a")));
        assert_eq!(told.trouble, Some(failed("b")));
        assert_eq!(news.look(titled("a"), at), Told::default());

        news.trouble(failed("b"));
        assert_eq!(news.look(titled("a"), at).trouble, Some(failed("b")));
        news.trouble(failed("b"));
        news.forget_trouble();
        assert_eq!(news.look(titled("a"), at).trouble, None);
    }
}
