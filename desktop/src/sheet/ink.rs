//! What is written on the sheet: strokes in the screen's logical pixels, the line through them, and how both come to lie in a
//! buffer. All ink has one colour, so where lines cross the stronger pixel stays and nothing is drawn twice as dark.

/// The even line in red, as wide as Notes draws one of `WIDTH` (web/src/lib/ink/inks.ts, `even`).
pub const COLOR: u32 = 0xff6b5e;
pub const WIDTH: f32 = 3.0;
const RADIUS: f32 = 1.35;
/// The two greys of the sheet itself: the line at its top edge, and its own edge while it is moved.
const GREY: u32 = 0x86868b;
const HAIRLINE: u32 = 0x2c2c2e;
/// The line that shows the sheet is there, and how round its corner is.
const MARK: (f32, f32) = (26.0, 2.0);
const ROUND: f32 = 12.0;
/// How near the eraser comes to a line that goes.
const REACH: f32 = 9.0;
/// Nothing between two points of the line closer than this shows.
const FINE: f32 = 0.3;
/// The most samples of a stroke Notes takes; a longer one goes on as another.
pub const MOST: usize = 19_000;

pub type Point = [f32; 2];

/// A part of the screen: left, top, right, bottom.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area(pub f32, pub f32, pub f32, pub f32);

impl Area {
    pub const NONE: Area = Area(f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    pub fn is_empty(&self) -> bool { self.0 >= self.2 || self.1 >= self.3 }
    pub fn and(self, other: Area) -> Area { Area(self.0.min(other.0), self.1.min(other.1), self.2.max(other.2), self.3.max(other.3)) }
    fn around(self, room: f32) -> Area { Area(self.0 - room, self.1 - room, self.2 + room, self.3 + room) }
    fn meets(&self, other: &Area) -> bool { self.0 < other.2 && other.0 < self.2 && self.1 < other.3 && other.1 < self.3 }
    fn of(points: &[Point]) -> Area { points.iter().fold(Area::NONE, |all, &[x, y]| all.and(Area(x, y, x, y))) }
}

/// What the pen gave: where, how hard (0…1), how slanted (degrees), and when (ms since the stroke began).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sample { pub x: f32, pub y: f32, pub pressure: f32, pub tilt: (f32, f32), pub time: f32 }

pub struct Stroke {
    pub samples: Vec<Sample>,
    /// The samples the line goes through, and the line; from `settled` on it still moves with the next one.
    nodes: Vec<Point>,
    line: Vec<Point>,
    settled: usize,
    area: Area,
}

impl Stroke {
    pub fn new(first: Sample) -> Self {
        let at = [first.x, first.y];
        Self { samples: vec![first], nodes: vec![at], line: vec![at], settled: 1, area: Area::of(&[at]).around(RADIUS + 1.0) }
    }

    /// Takes the next sample; what has to be drawn again.
    pub fn push(&mut self, sample: Sample) -> Area {
        self.samples.push(sample);
        let (at, last) = ([sample.x, sample.y], self.nodes[self.nodes.len() - 1]);
        if (at[0] - last[0]).hypot(at[1] - last[1]) < FINE { return Area::NONE; }
        self.nodes.push(at);
        let from = self.settled - 1;
        let before = Area::of(&self.line[from..]);
        self.line.truncate(self.settled);
        let node = |back: usize| self.nodes[self.nodes.len().saturating_sub(back)];
        if self.nodes.len() > 2 {
            let ends = if self.nodes.len() > 3 { node(4) } else { node(3) };
            curve(&mut self.line, ends, node(3), node(2), at);
            self.settled = self.line.len();
        }
        curve(&mut self.line, if self.nodes.len() > 2 { node(3) } else { node(2) }, node(2), at, at);
        let changed = before.and(Area::of(&self.line[from..])).around(RADIUS + 1.0);
        self.area = self.area.and(changed);
        changed
    }

    fn touched(&self, x: f32, y: f32) -> bool {
        self.area.around(REACH).meets(&Area(x, y, x + 0.01, y + 0.01)) && self.pairs().any(|(a, b)| away([x, y], a, b) < REACH)
    }

    /// The pieces of the line; a dot is one from itself to itself.
    fn pairs(&self) -> impl Iterator<Item = (Point, Point)> + '_ {
        self.line.iter().enumerate().skip(usize::from(self.line.len() > 1)).map(|(i, &b)| (self.line[i.saturating_sub(1)], b))
    }
}

/// From `b` to `c` in a bend that heeds the points before and after, without `b` itself.
fn curve(line: &mut Vec<Point>, a: Point, b: Point, c: Point, d: Point) {
    let pieces = ((c[0] - b[0]).hypot(c[1] - b[1]) / 1.5).ceil().max(1.0) as usize;
    for i in 1..=pieces {
        let t = i as f32 / pieces as f32;
        let on = |k: usize| 0.5 * (2.0 * b[k] + (c[k] - a[k]) * t + (2.0 * a[k] - 5.0 * b[k] + 4.0 * c[k] - d[k]) * t * t + (3.0 * b[k] - a[k] - 3.0 * c[k] + d[k]) * t * t * t);
        line.push([on(0), on(1)]);
    }
}

/// How far `p` is from the way between `a` and `b`.
fn away(p: Point, a: Point, b: Point) -> f32 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let long = dx * dx + dy * dy;
    let t = if long > 0.0 { (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long).clamp(0.0, 1.0) } else { 0.0 };
    (p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dy)
}

/// Everything on the sheet.
#[derive(Default)]
pub struct Ink { pub strokes: Vec<Stroke> }

impl Ink {
    /// Takes away every stroke the eraser touches; what has to be drawn again, and which strokes went.
    pub fn erase(&mut self, x: f32, y: f32) -> (Area, Vec<usize>) {
        let gone: Vec<usize> = (0..self.strokes.len()).filter(|&i| self.strokes[i].touched(x, y)).collect();
        let area = gone.iter().rev().fold(Area::NONE, |all, &i| all.and(self.strokes.remove(i).area));
        (area, gone)
    }
}

/// How the sheet lies: where its upper left corner is, and whether its edge shows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lies { pub corner: Point, pub edge: bool }

/// A buffer of the screen's own pixels, premultiplied ARGB.
pub struct Paper<'a> { pub pixels: &'a mut [u32], pub wide: i32, pub high: i32, pub scale: f32 }

impl Paper<'_> {
    /// The whole pixels a part of the screen touches.
    pub fn pixels_of(&self, area: Area) -> (i32, i32, i32, i32) {
        let on = |value: f32, most: i32| (value.clamp(0.0, most as f32)) as i32;
        let k = self.scale;
        (on((area.0 * k).floor(), self.wide), on((area.1 * k).floor(), self.high), on((area.2 * k).ceil(), self.wide), on((area.3 * k).ceil(), self.high))
    }

    /// Draws `part` anew: the sheet as it lies, with its ink.
    pub fn draw(&mut self, part: Area, ink: &Ink, live: Option<&Stroke>, lies: Lies, size: (f32, f32)) {
        let clip = self.pixels_of(part);
        if clip.0 >= clip.2 { return; }
        for y in clip.1..clip.3 { let row = (y * self.wide) as usize; self.pixels[row + clip.0 as usize..row + clip.2 as usize].fill(0); }
        let [cx, cy] = lies.corner;
        if lies.edge {
            let mut edge = vec![[size.0 + 2.0, cy], [cx + ROUND, cy]];
            edge.extend((1..8).map(|i| { let turn = std::f32::consts::FRAC_PI_2 * i as f32 / 8.0; [cx + ROUND * (1.0 - turn.sin()), cy + ROUND * (1.0 - turn.cos())] }));
            edge.extend([[cx, cy + ROUND], [cx, size.1 + 2.0]]);
            for pair in edge.windows(2) { self.line(pair[0], pair[1], 0.5, HAIRLINE, clip); }
        }
        self.mark(cx + (size.0 - MARK.0) / 2.0, cy, clip);
        let seen = Area(part.0 - cx, part.1 - cy, part.2 - cx, part.3 - cy);
        for stroke in ink.strokes.iter().chain(live) {
            if !stroke.area.meets(&seen) { continue; }
            for (a, b) in stroke.pairs() {
                if Area::of(&[a, b]).around(RADIUS + 1.0).meets(&seen) { self.line([a[0] + cx, a[1] + cy], [b[0] + cx, b[1] + cy], RADIUS, COLOR, clip); }
            }
        }
    }

    /// The short grey line, on whole pixels.
    fn mark(&mut self, x: f32, y: f32, clip: (i32, i32, i32, i32)) {
        let k = self.scale;
        let (left, top, wide, high) = ((x * k).round() as i32, (y * k).round() as i32, (MARK.0 * k).round() as i32, (MARK.1 * k).round().max(1.0) as i32);
        for y in top.max(clip.1)..(top + high).min(clip.3) {
            for x in left.max(clip.0)..(left + wide).min(clip.2) { self.pixels[(y * self.wide + x) as usize] = 0xff00_0000 | GREY; }
        }
    }

    /// A line with round ends, `radius` to each side of the way from `a` to `b`.
    fn line(&mut self, a: Point, b: Point, radius: f32, color: u32, clip: (i32, i32, i32, i32)) {
        let (k, r) = (self.scale, radius * self.scale);
        let (a, b) = ([a[0] * k, a[1] * k], [b[0] * k, b[1] * k]);
        let from = |p: f32, q: f32, least: i32| ((p.min(q) - r - 1.0).floor() as i32).max(least);
        let to = |p: f32, q: f32, most: i32| ((p.max(q) + r + 1.0).ceil() as i32).min(most);
        for y in from(a[1], b[1], clip.1)..to(a[1], b[1], clip.3) {
            for x in from(a[0], b[0], clip.0)..to(a[0], b[0], clip.2) {
                let strong = ((r + 0.5 - away([x as f32 + 0.5, y as f32 + 0.5], a, b)).clamp(0.0, 1.0) * 255.0) as u32;
                let pixel = &mut self.pixels[(y * self.wide + x) as usize];
                if strong > 0 && strong >= *pixel >> 24 { *pixel = shaded(color, strong); }
            }
        }
    }
}

fn shaded(color: u32, alpha: u32) -> u32 {
    let part = |shift: u32| ((color >> shift & 255) * alpha + 127) / 255 << shift;
    alpha << 24 | part(16) | part(8) | part(0)
}

/// The mend of a picture of the screen that was taken with the sheet's own line in it: what is there comes from just below.
pub fn unmark(pixels: &mut [u32], wide: usize, scale: f32) {
    let high = (MARK.1 * scale).round().max(1.0) as usize;
    let (left, across) = (((wide as f32 / scale - MARK.0) / 2.0 * scale).round() as usize, (MARK.0 * scale).round() as usize);
    if pixels.len() < (high + 1) * wide || left + across > wide { return; }
    let (above, below) = pixels.split_at_mut(high * wide);
    for row in above.chunks_exact_mut(wide) { row[left..left + across].copy_from_slice(&below[left..left + across]); }
}

/// The ring under the nib, as Notes and the lab have it: 9 px across, drawn at `scale`.
pub const RING: f32 = 9.0;
pub fn ring(scale: usize) -> Vec<u32> {
    let (wide, k) = (RING as usize * scale, scale as f32);
    (0..wide * wide).map(|i| {
        let far = ((i % wide) as f32 + 0.5 - 4.5 * k).hypot((i / wide) as f32 + 0.5 - 4.5 * k);
        shaded(0xf5f5f7, (((0.5 * k + 0.5 - (far - 3.0 * k).abs()).clamp(0.0, 1.0)) * 0.75 * 255.0) as u32)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: f32, y: f32) -> Sample { Sample { x, y, pressure: 0.5, ..Default::default() } }
    fn stroke(points: &[Point]) -> Stroke {
        let mut stroke = Stroke::new(at(points[0][0], points[0][1]));
        for p in &points[1..] { stroke.push(at(p[0], p[1])); }
        stroke
    }
    const LIES: Lies = Lies { corner: [0.0, 0.0], edge: false };

    fn drawn(ink: &Ink, live: Option<&Stroke>, parts: &[Area]) -> Vec<u32> {
        let mut pixels = vec![0u32; 200 * 100];
        for part in parts { Paper { pixels: &mut pixels, wide: 200, high: 100, scale: 1.25 }.draw(*part, ink, live, LIES, (160.0, 80.0)); }
        pixels
    }
    const ALL: Area = Area(0.0, 0.0, 160.0, 80.0);

    #[test]
    fn drawing_only_what_each_sample_changed_gives_the_same_picture_as_drawing_it_all() {
        let mut ink = Ink { strokes: vec![stroke(&[[20.0, 20.0], [60.0, 60.0], [100.0, 20.0]])] };
        let mut pixels = drawn(&ink, None, &[ALL]);
        let mut live = Stroke::new(at(20.0, 60.0));
        for i in 1..40 {
            let part = live.push(at(20.0 + i as f32 * 3.0, 40.0 + 20.0 * (i as f32 * 0.4).cos()));
            Paper { pixels: &mut pixels, wide: 200, high: 100, scale: 1.25 }.draw(part, &ink, Some(&live), LIES, (160.0, 80.0));
        }
        ink.strokes.push(live);
        assert_eq!(pixels, drawn(&ink, None, &[ALL]));
    }

    #[test]
    fn a_dot_shows_and_ink_is_never_darker_where_it_crosses() {
        let pixels = drawn(&Ink { strokes: vec![stroke(&[[40.0, 40.0]]), stroke(&[[60.0, 40.0], [100.0, 40.0]]), stroke(&[[80.0, 20.0], [80.0, 60.0]])] }, None, &[ALL]);
        assert_eq!(pixels[50 * 200 + 50], 0xff00_0000 | COLOR);
        assert!(pixels.iter().all(|pixel| pixel >> 16 & 255 <= pixel >> 24), "premultiplied");
        assert_eq!(pixels[50 * 200 + 100], 0xff00_0000 | COLOR);
    }

    #[test]
    fn the_eraser_takes_whole_strokes_it_touches_and_leaves_the_screen_as_without_them() {
        let mut ink = Ink { strokes: vec![stroke(&[[20.0, 20.0], [60.0, 60.0]]), stroke(&[[20.0, 60.0], [60.0, 20.0]]), stroke(&[[120.0, 20.0], [120.0, 60.0]])] };
        let mut pixels = drawn(&ink, None, &[ALL]);
        assert_eq!(ink.erase(90.0, 70.0), (Area::NONE, vec![]));
        let (part, gone) = ink.erase(28.0, 22.0);
        assert_eq!((gone, ink.strokes.len()), (vec![0], 2));
        Paper { pixels: &mut pixels, wide: 200, high: 100, scale: 1.25 }.draw(part, &ink, None, LIES, (160.0, 80.0));
        assert_eq!(pixels, drawn(&ink, None, &[ALL]));
    }

    #[test]
    fn at_rest_the_sheet_is_one_short_grey_line_and_a_picture_of_it_is_mended() {
        let mut pixels = drawn(&Ink::default(), None, &[ALL]);
        let inked: Vec<usize> = pixels.iter().enumerate().filter(|(_, pixel)| **pixel != 0).map(|(i, _)| i).collect();
        assert_eq!((inked.len(), inked[0] % 200, inked[inked.len() - 1] / 200), (33 * 3, 84, 2));
        unmark(&mut pixels, 200, 1.25);
        assert!(pixels.iter().all(|pixel| *pixel == 0));
    }
}
