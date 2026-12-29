//! Words the user mistyped, and what a search shows when nothing has every word.
//!
//! They type fast, to their agents and to Rika. Only what they typed and titles are read this way: what agents and tools
//! wrote is spelled as it is meant.

use std::cmp::Reverse;

/// Slips of short words that spell no word of their own. Below five letters every other rule would take one word for
/// another: form and from, note and not.
const SLIPS: &[(&str, &str)] = &[
    ("the", "teh"), ("and", "adn"), ("this", "tihs"), ("that", "taht"), ("with", "wiht"), ("what", "waht"), ("when", "wehn"),
    ("just", "jsut"), ("like", "liek"), ("have", "ahve"), ("make", "mkae"), ("some", "soem"), ("work", "wrok"), ("than", "tahn"),
];
/// Longer runs of letters are no words anybody mistyped.
const LONGEST: usize = 40;

/// The asked words that can be found mistyped, each with its place among them, in small letters.
pub struct Typos(Vec<(usize, Vec<char>)>);

/// A word of a text that is likely one of the asked ones.
#[derive(Debug, PartialEq)]
pub struct Typo<'t> {
    /// Which of the asked words.
    pub word: usize,
    /// Where in the text.
    pub at: usize,
    pub typed: &'t str,
}

impl Typos {
    pub fn new(words: &[String]) -> Self {
        let small = |word: &String| word.chars().flat_map(char::to_lowercase).collect::<Vec<_>>();
        let can = |word: &[char]| word.len() <= LONGEST && word.iter().all(|letter| letter.is_alphabetic()) && (word.len() > 4 || SLIPS.iter().any(|(right, slip)| spells(word, right) || spells(word, slip)));
        Self(words.iter().map(small).enumerate().filter(|(_, word)| can(word)).collect())
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// For each asked word that `text` does not have as it is (`exact`, as bits), the first one there that is likely it.
    pub fn found<'t>(&self, text: &'t str, exact: u32) -> Vec<Typo<'t>> {
        let mut open: Vec<_> = self.0.iter().filter(|(word, _)| exact & 1u32 << word == 0).collect();
        let (mut found, mut typed) = (Vec::new(), Vec::new());
        for part in text.split(|letter: char| !letter.is_alphabetic()) {
            if open.is_empty() {
                break;
            }
            // Most words are done here: the first two letters of a typo are those of the word, in either order.
            let mut letters = part.chars().flat_map(char::to_lowercase);
            let (Some(first), Some(second)) = (letters.next(), letters.next()) else { continue };
            if part.len() > 4 * LONGEST || !open.iter().any(|(_, asked)| asked[0] == first || asked[0] == second) {
                continue;
            }
            typed.clear();
            typed.extend([first, second]);
            typed.extend(letters);
            open.retain(|(word, asked)| {
                let likely = likely(asked, &typed);
                if likely {
                    found.push(Typo { word: *word, at: part.as_ptr() as usize - text.as_ptr() as usize, typed: part });
                }
                !likely
            });
        }
        found
    }
}

fn spells(letters: &[char], word: &str) -> bool {
    word.chars().eq(letters.iter().copied())
}

/// Whether `typed` is likely a slip of `asked`: one from five letters on, two from eight on. The first letter is nearly
/// always right, so it may only have changed places with the second (class is not glass).
fn likely(asked: &[char], typed: &[char]) -> bool {
    let slips = match asked.len() {
        0..=4 => return SLIPS.iter().any(|(right, slip)| (spells(asked, right) && spells(typed, slip)) || (spells(asked, slip) && spells(typed, right))),
        5..=7 => 1,
        _ => 2,
    };
    if asked[0] == typed[0] { within(&asked[1..], &typed[1..], slips) } else { swapped(asked, typed) && within(&asked[2..], &typed[2..], slips - 1) }
}

fn swapped(asked: &[char], typed: &[char]) -> bool {
    asked.len() > 1 && typed.len() > 1 && asked[0] == typed[1] && asked[1] == typed[0]
}

/// Whether at most `slips` letters are too many, missing, wrong or swapped with their neighbour.
fn within(asked: &[char], typed: &[char], slips: usize) -> bool {
    let same = asked.iter().zip(typed).take_while(|(asked, typed)| asked == typed).count();
    let (asked, typed) = (&asked[same..], &typed[same..]);
    if asked.is_empty() || typed.is_empty() {
        return asked.len() + typed.len() <= slips;
    }
    slips > 0
        && (within(&asked[1..], &typed[1..], slips - 1)
            || within(&asked[1..], typed, slips - 1)
            || within(asked, &typed[1..], slips - 1)
            || (swapped(asked, typed) && within(&asked[2..], &typed[2..], slips - 1)))
}

/// How well something fits what was asked. The order is the order of the answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Fit {
    /// How many of the words it does not have.
    pub missing: u32,
    /// It has one of them only mistyped.
    pub mistyped: bool,
    /// Where the words are: the lower, the more it is about them.
    pub place: u8,
    pub newest: Reverse<i64>,
}

/// The best `limit` of what was found, and how many there were to choose from: all that has every word, or, when nothing
/// has, what has some. A quarter of the places is kept for mistyped ones: they come after the exact ones, and a word
/// that is everywhere in the agents' answers would leave none for the chat the user means.
pub fn best<T>(mut found: Vec<(Fit, T)>, limit: usize) -> (Vec<(Fit, T)>, usize) {
    found.sort_by_key(|(fit, _)| *fit);
    if found.first().is_some_and(|(fit, _)| fit.missing == 0) {
        found.retain(|(fit, _)| fit.missing == 0);
    }
    let (matched, mut left) = (found.len(), limit);
    let mut mistyped = found.iter().filter(|(fit, _)| fit.mistyped).count();
    found.retain(|(fit, _)| {
        mistyped -= usize::from(fit.mistyped);
        let kept = if fit.mistyped { 0 } else { mistyped.min(limit / 4) };
        let shown = left > kept;
        left -= usize::from(shown);
        shown
    });
    (found, matched)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(asked: &str, text: &str) -> Vec<String> {
        let words: Vec<String> = asked.split(' ').map(str::to_owned).collect();
        Typos::new(&words).found(text, 0).into_iter().map(|typo| typo.typed.to_owned()).collect()
    }

    #[test]
    fn a_slip_of_a_fast_typist_is_the_word_they_meant() {
        for (word, typed) in [
            ("calendar", "calander"), ("calendar", "Calender"), ("calendar", "claendar"), ("calendar", "aclendar"), ("design", "deseign"), ("the", "teh"), ("first", "fisrt"),
            ("because", "becuase"), ("receive", "recieve"), ("flashcards", "flahscrads"), ("settings", "setings"), ("button", "buttton"), ("übung", "übnug"),
        ] {
            assert_eq!(found(word, &format!("so {typed}, too")), [typed], "{word}");
            // They ask as fast as they type.
            assert_eq!(found(typed, word), [word], "{typed}");
        }
    }

    #[test]
    fn another_word_is_not_a_slip() {
        for (word, other) in [
            ("form", "from"), ("class", "glass"), ("note", "not"), ("light", "right"), ("month.ts", "mnoth.ts"), ("design", "sign"), ("design", "designers"),
            ("calendar", "colander"), ("a", "b"), ("calendar", "c"),
        ] {
            assert_eq!((found(word, other), found(other, word)), (vec![], vec![]), "{word} and {other}");
        }
    }

    #[test]
    fn a_word_that_stands_there_as_asked_is_not_looked_for_again() {
        let typos = Typos::new(&["calendar".into(), "design".into()]);
        let text = "é deseign the calander calender";
        assert_eq!(typos.found(text, 0), [Typo { word: 1, at: 3, typed: "deseign" }, Typo { word: 0, at: 15, typed: "calander" }]);
        assert_eq!(typos.found(text, 0b01).len(), 1);
        assert!(typos.found(text, 0b11).is_empty() && Typos::new(&["from".into(), "a phrase".into()]).is_empty());
    }

    #[test]
    fn exact_ones_come_first_and_leave_room_for_mistyped_ones() {
        let fit = |missing, mistyped, place, at| Fit { missing, mistyped, place, newest: Reverse(at) };
        let mut all: Vec<(Fit, i64)> = (0..30).map(|at| (fit(0, false, 3, at), at)).collect();
        all.extend((100..103).map(|at| (fit(0, true, 0, at), at)));
        all.push((fit(1, false, 0, 200), 200));
        let (shown, matched) = best(all, 20);
        assert_eq!(matched, 33);
        assert_eq!(shown.iter().map(|(_, at)| *at).collect::<Vec<_>>(), (13..30).rev().chain([102, 101, 100]).collect::<Vec<_>>());
        // Only when nothing has every word: the most words first.
        let (shown, matched) = best(vec![(fit(2, false, 0, 1), 'a'), (fit(1, true, 1, 1), 'b'), (fit(1, false, 3, 1), 'c')], 20);
        assert_eq!((shown.iter().map(|(_, one)| *one).collect::<String>(), matched), ("cba".into(), 3));
    }
}
