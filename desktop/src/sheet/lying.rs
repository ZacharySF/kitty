//! Whether the sheet lies over the screen, and how it comes and goes: pulled up by the corner, pushed back into it, or
//! brought and put away at once. Knows nothing of a compositor; times are ms of one clock.
use super::ink::{Lies, Point};

/// The corner of the screen the pen pulls it up by, and the sheet's own upper left one, which it is pushed back by (px).
pub const CORNER: f32 = 28.0;
/// How far the corner lifts when the pen is over it.
const LIFT: Point = [30.0, 26.0];
/// How far one pulls: as with the small sheet inside rika!, whose way out is this long; three tenths of it decide.
const WAY: Point = [440.0, 320.0];
const ENOUGH: f32 = 0.3;
const LIFTS: u64 = 160;
const GLIDES: u64 = 220;

/// What the sheet wants of the pen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Takes { Nothing, Corner, All }

/// What a press of the tip begins.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Press { Pull, Write }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turned { Came, Put, /** Pushed back into its corner: he is finished with it. */ Done }

#[derive(Clone, Copy, Debug, PartialEq)]
enum At {
    Away,
    Up,
    /** `up`: it lay there. `held` is where its corner was when the pen took it at `from`. */
    Pulled { up: bool, held: Point, from: Point, now: Point },
    Glides { to_up: bool, from: Point, since: u64 },
}

pub struct Lying {
    size: (f32, f32),
    at: At,
    /** The pen is near the screen at all; over the corner; and over a window of rika!, whose own sheet comes from there. */
    near: bool,
    over: bool,
    rikas: bool,
    lifted: f32,
    seen: u64,
}

impl Lying {
    pub fn new() -> Self { Self { size: (0.0, 0.0), at: At::Away, near: false, over: false, rikas: false, lifted: 0.0, seen: 0 } }
    pub fn resize(&mut self, size: (f32, f32)) { self.size = size; }

    pub fn takes(&self) -> Takes {
        match self.at {
            At::Away if self.rikas || !self.near && self.lifted == 0.0 => Takes::Nothing,
            At::Away => Takes::Corner,
            // It is on its way out: the screen is his again.
            At::Glides { to_up: false, .. } => Takes::Corner,
            _ => Takes::All,
        }
    }
    pub fn is_up(&self) -> bool { matches!(self.at, At::Up | At::Glides { to_up: true, .. }) }
    /// It goes on moving by itself.
    pub fn moves(&self) -> bool { matches!(self.at, At::Glides { .. }) || self.lifted != self.lifts() }
    fn lifts(&self) -> f32 { if self.over && self.near && self.at == At::Away { 1.0 } else { 0.0 } }

    pub fn near(&mut self, near: bool) {
        self.near = near;
        if !near { self.rikas = false; self.over = false; }
    }
    pub fn rikas(&mut self, rikas: bool) { self.rikas = rikas; }

    /// The pen moved to a place on what the sheet takes, or left it.
    pub fn hover(&mut self, now: u64, at: Option<Point>) {
        self.step(now);
        self.over = at.is_some_and(|p| self.in_corner(p));
    }
    fn in_corner(&self, [x, y]: Point) -> bool {
        if self.is_up() { x < CORNER && y < CORNER } else { x >= self.size.0 - CORNER && y >= self.size.1 - CORNER }
    }

    pub fn press(&mut self, now: u64, at: Point) -> Press {
        self.step(now);
        let up = self.is_up();
        if up && !(self.at == At::Up && self.in_corner(at)) { self.at = At::Up; return Press::Write; }
        self.at = At::Pulled { up, held: self.corner(), from: at, now: at };
        self.lifted = 0.0;
        Press::Pull
    }
    pub fn pull(&mut self, to: Point) { if let At::Pulled { now, .. } = &mut self.at { *now = to; } }
    /// The pen lets go of the corner: the sheet goes on to where it was pulled, or back where it came from.
    pub fn release(&mut self, now: u64) -> Option<Turned> {
        let At::Pulled { up, from, now: to, .. } = self.at else { return None };
        let way = ((to[0] - from[0]) / WAY[0] + (to[1] - from[1]) / WAY[1]) / 2.0;
        let (corner, turns) = (self.corner(), if up { way } else { -way } > ENOUGH);
        self.at = At::Glides { to_up: up != turns, from: corner, since: now };
        turns.then_some(if up { Turned::Done } else { Turned::Came })
    }

    /// Brought or put away at once, by a key.
    pub fn toggle(&mut self) -> Turned {
        if self.is_up() { self.put(); return Turned::Put; }
        self.at = At::Up;
        self.lifted = 0.0;
        Turned::Came
    }
    /// Put away by the pen's button or Escape; nothing where it is not there.
    pub fn put(&mut self) -> Option<Turned> {
        if matches!(self.at, At::Away | At::Glides { to_up: false, .. }) { return None; }
        self.at = At::Away;
        self.over = false;
        Some(Turned::Put)
    }

    /// On to `now`; true while it moves.
    pub fn step(&mut self, now: u64) -> bool {
        let passed = now.saturating_sub(self.seen) as f32 / LIFTS as f32;
        self.seen = now;
        let to = self.lifts();
        self.lifted += (to - self.lifted).clamp(-passed, passed);
        if let At::Glides { to_up, since, .. } = self.at {
            if now.saturating_sub(since) >= GLIDES { self.at = if to_up { At::Up } else { At::Away }; }
        }
        self.moves()
    }

    fn corner(&self) -> Point {
        let away = [self.size.0, self.size.1];
        match self.at {
            At::Away => [away[0] - LIFT[0] * eased(self.lifted), away[1] - LIFT[1] * eased(self.lifted)],
            At::Up => [0.0, 0.0],
            At::Pulled { held, from, now, .. } => [0, 1].map(|i| (held[i] + now[i] - from[i]).clamp(0.0, away[i])),
            At::Glides { to_up, from, since } => {
                let (part, to) = (eased(self.seen.saturating_sub(since) as f32 / GLIDES as f32), if to_up { [0.0, 0.0] } else { away });
                [0, 1].map(|i| from[i] + (to[i] - from[i]) * part)
            }
        }
    }
    pub fn lies(&self) -> Lies { Lies { corner: self.corner(), edge: self.at != At::Up && (self.at != At::Away || self.lifted > 0.0) } }
}

fn eased(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (2.0 - 2.0 * t).powi(3) / 2.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sheet() -> Lying {
        let mut sheet = Lying::new();
        sheet.resize((1536.0, 960.0));
        sheet
    }
    /// The pen comes down at `from` and lifts at `to`.
    fn drag(sheet: &mut Lying, now: u64, from: Point, to: Point) -> (Press, Option<Turned>) {
        let press = sheet.press(now, from);
        sheet.pull(to);
        (press, sheet.release(now + 10))
    }
    const OUT: Point = [1530.0, 955.0];

    #[test]
    fn the_corner_is_there_only_while_the_pen_is_near_and_rikas_own_wins() {
        let mut sheet = sheet();
        assert_eq!(sheet.takes(), Takes::Nothing);
        sheet.near(true);
        assert_eq!(sheet.takes(), Takes::Corner);
        sheet.rikas(true);
        assert_eq!(sheet.takes(), Takes::Nothing);
        sheet.near(false);
        sheet.near(true);
        assert_eq!(sheet.takes(), Takes::Corner, "it is asked anew each time the pen comes");
    }

    #[test]
    fn a_pull_brings_it_a_short_one_does_not() {
        let mut sheet = sheet();
        sheet.near(true);
        assert_eq!(drag(&mut sheet, 1000, OUT, [1480.0, 920.0]), (Press::Pull, None));
        assert_eq!(sheet.takes(), Takes::Corner);
        assert!(!sheet.step(1300));
        assert_eq!(sheet.lies(), Lies { corner: [1536.0, 960.0], edge: false });
        assert_eq!(drag(&mut sheet, 2000, OUT, [1380.0, 840.0]), (Press::Pull, Some(Turned::Came)));
        assert_eq!(sheet.takes(), Takes::All);
        assert!(sheet.step(2100) && sheet.lies().edge);
        assert!(!sheet.step(2300));
        assert_eq!(sheet.lies(), Lies { corner: [0.0, 0.0], edge: false });
    }

    #[test]
    fn its_corner_follows_the_pen_without_a_jump() {
        let mut sheet = sheet();
        sheet.near(true);
        sheet.hover(1000, Some(OUT));
        sheet.step(1200);
        let lifted = sheet.lies();
        assert_eq!(lifted.corner, [1506.0, 934.0]);
        sheet.press(1210, OUT);
        assert_eq!(sheet.lies().corner, lifted.corner);
        sheet.pull([OUT[0] - 100.0, OUT[1] - 50.0]);
        assert_eq!(sheet.lies().corner, [1406.0, 884.0]);
    }

    #[test]
    fn pushed_back_into_its_corner_he_is_done_and_everywhere_else_he_writes() {
        let mut sheet = sheet();
        assert_eq!(sheet.toggle(), Turned::Came);
        assert_eq!(sheet.press(10, OUT), Press::Write);
        assert_eq!(drag(&mut sheet, 20, [5.0, 5.0], [60.0, 40.0]), (Press::Pull, None));
        assert!(sheet.is_up());
        sheet.step(400);
        assert_eq!(drag(&mut sheet, 500, [5.0, 5.0], [200.0, 150.0]), (Press::Pull, Some(Turned::Done)));
        assert!(!sheet.is_up());
        sheet.step(800);
        assert_eq!(sheet.takes(), Takes::Nothing);
    }

    #[test]
    fn a_key_brings_it_and_puts_it_away_a_button_only_puts_it_away() {
        let mut sheet = sheet();
        assert_eq!(sheet.put(), None);
        assert_eq!(sheet.toggle(), Turned::Came);
        assert_eq!(sheet.put(), Some(Turned::Put));
        assert_eq!((sheet.put(), sheet.takes()), (None, Takes::Nothing));
        assert_eq!((sheet.toggle(), sheet.toggle()), (Turned::Came, Turned::Put));
        // One sheet: pulled while a key brings it, it is the same one.
        sheet.near(true);
        sheet.press(0, OUT);
        assert_eq!(sheet.toggle(), Turned::Came);
        assert_eq!((sheet.release(10), sheet.is_up()), (None, true));
    }
}
