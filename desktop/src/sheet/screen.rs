//! The sheet on the screen: a connection of its own to the compositor, and a clear surface over everything (wlr-layer-shell)
//! that takes the pen (tablet-v2) and is drawn into shared memory, only where something changed. While it is away there is
//! no surface, and nothing wakes this thread but the pen's coming.
use std::{
    os::{fd::{AsFd, AsRawFd, FromRawFd, OwnedFd}, unix::net::UnixStream},
    io::Read,
    sync::mpsc::Sender,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

use serde_json::Value;
use wayland_client::{
    backend::WaylandError, delegate_noop, event_created_child,
    globals::{registry_queue_init, GlobalList, GlobalListContents},
    protocol::{wl_buffer, wl_callback, wl_compositor, wl_keyboard, wl_output, wl_pointer, wl_region, wl_registry, wl_seat, wl_shm, wl_shm_pool, wl_surface},
    Connection, Dispatch, Proxy, QueueHandle, WEnum,
};
use wayland_protocols::wp::{
    cursor_shape::v1::client::{wp_cursor_shape_device_v1::{Shape, WpCursorShapeDeviceV1}, wp_cursor_shape_manager_v1::WpCursorShapeManagerV1},
    tablet::zv2::client::{
        zwp_tablet_manager_v2::ZwpTabletManagerV2, zwp_tablet_pad_group_v2::{self, ZwpTabletPadGroupV2}, zwp_tablet_pad_ring_v2::ZwpTabletPadRingV2,
        zwp_tablet_pad_strip_v2::ZwpTabletPadStripV2, zwp_tablet_pad_v2::{self, ZwpTabletPadV2}, zwp_tablet_seat_v2::{self, ZwpTabletSeatV2},
        zwp_tablet_tool_v2::{self, ZwpTabletToolV2}, zwp_tablet_v2::ZwpTabletV2,
    },
    viewporter::client::{wp_viewport::WpViewport, wp_viewporter::WpViewporter},
};
use wayland_protocols_wlr::{
    layer_shell::v1::client::{zwlr_layer_shell_v1::{Layer, ZwlrLayerShellV1}, zwlr_layer_surface_v1::{self, Anchor, KeyboardInteractivity, ZwlrLayerSurfaceV1}},
    screencopy::v1::client::{zwlr_screencopy_frame_v1::{self, ZwlrScreencopyFrameV1}, zwlr_screencopy_manager_v1::ZwlrScreencopyManagerV1},
};

use super::{
    ink::{ring, unmark, Area, Ink, Lies, Paper, Sample, Stroke, MOST, RING},
    keep::{element, Kept, Picture},
    lying::{Lying, Press, Takes, Turned, CORNER},
    near::{Devices, Pen},
    TOGGLE, ELSEWHERE, OVER_RIKA,
};

/// Put away with ink on it and not brought back for this long (ms), it becomes a page.
const KEEPS: u64 = 10 * 60 * 1000;
/// rika!'s own window hears of the pen a moment after the kernel does; until then nobody knows whose corner it is (ms).
const ASKS: u64 = 40;
const ESCAPE: u32 = 1;

/// Shared memory the compositor draws from, or copies the screen into.
struct Memory { fd: OwnedFd, at: *mut u32, len: usize }

impl Memory {
    fn new(len: usize) -> std::io::Result<Self> {
        // SAFETY: a file of this process alone, mapped for as long as this value lives.
        unsafe {
            let fd = libc::memfd_create(c"rika-sheet".as_ptr(), libc::MFD_CLOEXEC);
            if fd < 0 { return Err(std::io::Error::last_os_error()); }
            let fd = OwnedFd::from_raw_fd(fd);
            if libc::ftruncate(fd.as_raw_fd(), len as libc::off_t) < 0 { return Err(std::io::Error::last_os_error()); }
            let at = libc::mmap(std::ptr::null_mut(), len, libc::PROT_READ | libc::PROT_WRITE, libc::MAP_SHARED, fd.as_raw_fd(), 0);
            if at == libc::MAP_FAILED { return Err(std::io::Error::last_os_error()); }
            Ok(Self { fd, at: at.cast(), len })
        }
    }
    fn pixels(&mut self) -> &mut [u32] {
        // SAFETY: mapped, page aligned and `len` bytes long. The compositor reads what it was given; it never writes but a copy asked for.
        unsafe { std::slice::from_raw_parts_mut(self.at, self.len / 4) }
    }
}
impl Drop for Memory { fn drop(&mut self) { unsafe { libc::munmap(self.at.cast(), self.len) }; } }

struct Screen { output: wl_output::WlOutput, name: String, size: (i32, i32), turned: bool }

/// Which screen the pen writes on: the one built into the computer, or the first by name where none is.
fn pens_screen<'a>(names: impl Iterator<Item = &'a str>) -> Option<usize> {
    let outside = |name: &str| !["eDP", "LVDS", "DSI"].iter().any(|own| name.starts_with(own));
    names.enumerate().min_by_key(|(_, name)| (outside(name), *name)).map(|(i, _)| i)
}

/// The pictures that take turns. niri keeps each of them for up to two frames of the screen, and his pen brings a new one
/// 133 times a second: with fewer the newest ink waits for a picture to come back, and is a frame late.
const TURNS: usize = 6;
/// `stale` is where it is older than the sheet.
struct Buffer { buffer: wl_buffer::WlBuffer, free: bool, stale: Area }
struct Buffers { memory: Memory, all: Vec<Buffer> }
impl Drop for Buffers { fn drop(&mut self) { for one in &self.all { one.buffer.destroy(); } } }

struct Surface {
    surface: wl_surface::WlSurface,
    layer: ZwlrLayerSurfaceV1,
    viewport: WpViewport,
    screen: String,
    /** In logical pixels, once the compositor has said it, and in the screen's own. */
    size: Option<(u32, u32)>,
    fine: (i32, i32),
    takes: Takes,
    buffers: Option<Buffers>,
    /** How it lay when it was last drawn, and what changed since. */
    lies: Option<Lies>,
    changed: Area,
    awaits: bool,
}
impl Drop for Surface {
    fn drop(&mut self) { self.buffers = None; self.viewport.destroy(); self.layer.destroy(); self.surface.destroy(); }
}

struct Copy { frame: ZwlrScreencopyFrameV1, into: Option<(Memory, wl_buffer::WlBuffer, wl_shm::Format, usize)>, flipped: bool }

#[derive(Default)]
struct Nib {
    tool: Option<ZwpTabletToolV2>,
    sample: Sample,
    /** What came since the last frame of it. */
    entered: Option<u32>, left: bool, pressed: bool, lifted: bool, button: bool,
}

enum Doing { Nothing, Pulls, Erases { any: bool }, Writes { stroke: Stroke, at: u64, from: u32 } }

pub struct Sheet {
    queue: QueueHandle<Self>,
    compositor: wl_compositor::WlCompositor,
    shm: wl_shm::WlShm,
    viewporter: WpViewporter,
    shell: ZwlrLayerShellV1,
    copier: Option<ZwlrScreencopyManagerV1>,
    shapes: Option<WpCursorShapeManagerV1>,
    screens: Vec<Screen>,
    keyboard: Option<wl_keyboard::WlKeyboard>,
    pointer: Option<wl_pointer::WlPointer>,
    cursor: Option<(wl_surface::WlSurface, WpViewport)>,
    blank: wl_buffer::WlBuffer,
    erasers: Vec<ZwpTabletToolV2>,
    nib: Nib,
    /** Where it was the moment before. */
    was: [f32; 2],
    doing: Doing,
    surface: Option<Surface>,
    copy: Option<Copy>,
    lying: Lying,
    ink: Ink,
    /** The same strokes as Notes keeps them. */
    kept: Vec<Value>,
    keep: Sender<Kept>,
    began: Instant,
    /** When the pen came, while nobody has said whose corner it is. */
    asked: Option<u64>,
    /** Since when it lies away with ink on it. */
    away: Option<u64>,
    /** Its ink is a page already and only still to be seen leaving. */
    finished: bool,
}

/// Runs until the app ends or the compositor is gone. Without a pen this account may read there is not even a connection;
/// without the protocols it ends at once.
pub fn run(mut commands: UnixStream, keep: Sender<Kept>) -> Result<(), Box<dyn std::error::Error>> {
    commands.set_nonblocking(true)?;
    let (mut devices, mut bytes) = (Devices::watch().ok(), [0u8; 64]);
    let mut pen = Pen::find();
    while pen.is_none() {
        let Some(devices) = &mut devices else { return Ok(()) };
        wait(&[commands.as_raw_fd(), devices.as_raw_fd()], None)?;
        if let Ok(0) = commands.read(&mut bytes) { return Ok(()); }
        devices.drain();
        pen = Pen::find();
    }
    let connection = Connection::connect_to_env()?;
    let (globals, mut queue) = registry_queue_init::<Sheet>(&connection)?;
    let mut sheet = Sheet::new(&globals, queue.handle(), keep)?;
    queue.roundtrip(&mut sheet)?;
    let mut near = false;
    loop {
        let is_near = pen.as_ref().is_some_and(Pen::is_near);
        if is_near != near { near = is_near; sheet.came(near); }
        queue.dispatch_pending(&mut sheet)?;
        sheet.settle();
        connection.flush()?;
        let Some(guard) = queue.prepare_read() else { continue };
        let source = pen.as_ref().map(AsRawFd::as_raw_fd).or(devices.as_ref().map(AsRawFd::as_raw_fd)).unwrap_or(-1);
        let ready = wait(&[connection.as_fd().as_raw_fd(), commands.as_raw_fd(), source], sheet.next())?;
        if ready[0] {
            // Half a message is none yet.
            if let Err(error) = guard.read() { if !matches!(&error, WaylandError::Io(io) if io.kind() == std::io::ErrorKind::WouldBlock) { return Err(error.into()); } }
        } else { drop(guard); }
        if ready[1] {
            match commands.read(&mut bytes) {
                Ok(0) => return Ok(()),
                Ok(size) => for command in &bytes[..size] { sheet.hear(*command, pen.is_some()); },
                Err(_) => {}
            }
        }
        if ready[2] {
            if let Some(found) = &mut pen {
                if found.read().is_err() { pen = Pen::find(); }
            } else if let Some(devices) = &mut devices {
                devices.drain();
                pen = Pen::find();
            }
        }
    }
}

/// Sleeps until one of them has something, or for `most` ms.
fn wait(files: &[i32], most: Option<u64>) -> std::io::Result<Vec<bool>> {
    let mut files: Vec<libc::pollfd> = files.iter().map(|&fd| libc::pollfd { fd, events: libc::POLLIN, revents: 0 }).collect();
    // SAFETY: a list of this length that outlives the call.
    let found = unsafe { libc::poll(files.as_mut_ptr(), files.len() as libc::nfds_t, most.map_or(-1, |ms| ms.min(i32::MAX as u64) as i32)) };
    if found < 0 {
        let error = std::io::Error::last_os_error();
        if error.kind() != std::io::ErrorKind::Interrupted { return Err(error); }
    }
    Ok(files.iter().map(|file| found > 0 && file.revents != 0).collect())
}

impl Sheet {
    fn new(globals: &GlobalList, queue: QueueHandle<Self>, keep: Sender<Kept>) -> Result<Self, Box<dyn std::error::Error>> {
        let compositor: wl_compositor::WlCompositor = globals.bind(&queue, 4..=5, ())?;
        let shm: wl_shm::WlShm = globals.bind(&queue, 1..=1, ())?;
        let viewporter: WpViewporter = globals.bind(&queue, 1..=1, ())?;
        let shell = globals.bind(&queue, 1..=4, ())?;
        let tablets: ZwpTabletManagerV2 = globals.bind(&queue, 1..=1, ())?;
        let seat: wl_seat::WlSeat = globals.bind(&queue, 1..=5, ())?;
        tablets.get_tablet_seat(&seat, &queue, ());
        let blank = still(&shm, &queue, &[0], 1)?;
        let mut sheet = Self {
            copier: globals.bind(&queue, 1..=1, ()).ok(), shapes: globals.bind(&queue, 1..=1, ()).ok(),
            compositor, shm, viewporter, shell, blank, queue, screens: Vec::new(), keyboard: None, pointer: None, cursor: None, erasers: Vec::new(),
            nib: Nib::default(), was: [0.0; 2], doing: Doing::Nothing, surface: None, copy: None, lying: Lying::new(), ink: Ink::default(), kept: Vec::new(), keep,
            began: Instant::now(), asked: None, away: None, finished: false,
        };
        for global in globals.contents().clone_list() {
            if global.interface == wl_output::WlOutput::interface().name { sheet.screen(globals.registry(), global.name, global.version); }
        }
        Ok(sheet)
    }
    fn screen(&mut self, registry: &wl_registry::WlRegistry, name: u32, version: u32) {
        let output = registry.bind(name, version.min(4), &self.queue, name);
        self.screens.push(Screen { output, name: String::new(), size: (0, 0), turned: false });
    }
    fn now(&self) -> u64 { self.began.elapsed().as_millis() as u64 }

    /// When there is something to do without anything happening, in ms from now.
    fn next(&self) -> Option<u64> {
        let now = self.now();
        [self.asked.map(|at| at + ASKS), self.away.map(|at| at + KEEPS)].into_iter().flatten().min().map(|at| at.saturating_sub(now) + 1)
    }

    fn came(&mut self, near: bool) {
        self.asked = (near && self.surface.is_none()).then(|| self.now());
        self.lying.near(near);
    }

    fn hear(&mut self, command: u8, has_pen: bool) {
        match command {
            TOGGLE if has_pen => { self.finish(); let turned = self.lying.toggle(); self.turned(turned); }
            OVER_RIKA | ELSEWHERE => { self.lying.rikas(command == OVER_RIKA); self.asked = None; }
            _ => {}
        }
    }

    fn turned(&mut self, turned: Turned) {
        let now = self.now();
        match turned {
            Turned::Came => { self.away = None; if self.finished { self.empty(); } }
            Turned::Put => self.away = (!self.kept.is_empty()).then_some(now),
            Turned::Done if !self.kept.is_empty() => { let _ = self.keep.send(Kept::Page); self.finished = true; }
            Turned::Done => {}
        }
    }
    fn empty(&mut self) {
        self.finished = false;
        self.away = None;
        self.ink.strokes.clear();
        self.kept.clear();
        self.change(Area(f32::MIN, f32::MIN, f32::MAX, f32::MAX));
    }
    fn change(&mut self, area: Area) { if let Some(surface) = &mut self.surface { surface.changed = surface.changed.and(area); } }

    // What the pen does ------------------------------------------------------------------------

    /// All that came of the pen at one moment.
    fn pen(&mut self, time: u32) {
        let now = self.now();
        let nib = std::mem::take(&mut self.nib);
        let at = [nib.sample.x, nib.sample.y];
        if let (Some(serial), Some(tool)) = (nib.entered, &nib.tool) { self.point(tool, serial); }
        if nib.left { self.finish(); self.lying.hover(now, None); }
        if nib.button && self.lying.is_up() {
            self.finish();
            if let Some(turned) = self.lying.put() { self.turned(turned); }
        } else if nib.pressed {
            self.finish();
            let eraser = nib.tool.as_ref().is_some_and(|tool| self.erasers.contains(tool));
            match self.lying.press(now, at) {
                Press::Pull => self.doing = Doing::Pulls,
                Press::Write if eraser => { self.doing = Doing::Erases { any: false }; self.erase(at, at); }
                Press::Write => self.write(nib.sample, time),
            }
        } else if !nib.left {
            match &mut self.doing {
                Doing::Pulls => self.lying.pull(at),
                Doing::Erases { .. } => self.erase(self.was, at),
                Doing::Writes { stroke, from, .. } => {
                    let changed = stroke.push(Sample { time: time.wrapping_sub(*from) as f32, ..nib.sample });
                    let full = stroke.samples.len() >= MOST;
                    self.change(changed);
                    if full { self.finish(); self.write(nib.sample, time); }
                }
                Doing::Nothing => self.lying.hover(now, Some(at)),
            }
        }
        if nib.lifted { self.finish(); }
        self.was = at;
        self.nib = Nib { tool: nib.tool, sample: nib.sample, ..Nib::default() };
    }

    fn write(&mut self, sample: Sample, time: u32) {
        let at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |since| since.as_millis() as u64);
        if self.kept.is_empty() { self.first(at); }
        let stroke = Stroke::new(Sample { time: 0.0, ..sample });
        self.change(Area(sample.x - 3.0, sample.y - 3.0, sample.x + 3.0, sample.y + 3.0));
        self.doing = Doing::Writes { stroke, at, from: time };
    }
    /// The first stroke on an empty sheet: the screen as it is now is what the page will lie on.
    fn first(&mut self, at: u64) {
        let Some(Surface { size: Some(size), screen, .. }) = &self.surface else { return };
        let _ = self.keep.send(Kept::Began { at, output: screen.clone(), size: *size });
        let Some(screen) = self.screens.iter().find(|one| one.name == *screen && !one.turned) else { return };
        self.copy = self.copier.as_ref().map(|copier| Copy { frame: copier.capture_output(0, &screen.output, &self.queue, ()), into: None, flipped: false });
    }
    fn erase(&mut self, from: [f32; 2], to: [f32; 2]) {
        let steps = ((to[0] - from[0]).hypot(to[1] - from[1]) / 6.0).ceil().clamp(1.0, 200.0);
        for i in 1..=steps as u32 {
            let part = i as f32 / steps;
            let (area, gone) = self.ink.erase(from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part);
            if gone.is_empty() { continue; }
            for i in gone.into_iter().rev() { self.kept.remove(i); }
            self.change(area);
            if let Doing::Erases { any } = &mut self.doing { *any = true; }
        }
    }
    /// The pen lifted, or what it did is over for another reason: what was written until then stays.
    fn finish(&mut self) {
        match std::mem::replace(&mut self.doing, Doing::Nothing) {
            Doing::Pulls => if let Some(turned) = self.lying.release(self.now()) { self.turned(turned); },
            Doing::Writes { mut stroke, at, .. } => {
                self.kept.push(element(&stroke, at));
                stroke.samples = Vec::new();
                self.ink.strokes.push(stroke);
            }
            Doing::Erases { any: true } => {}
            _ => return,
        }
        let _ = self.keep.send(Kept::Ink(self.kept.clone()));
    }

    /// The ring under the nib.
    fn point(&mut self, tool: &ZwpTabletToolV2, serial: u32) {
        if self.cursor.is_none() {
            let Ok(picture) = still(&self.shm, &self.queue, &ring(2), RING as i32 * 2) else { return };
            let surface = self.compositor.create_surface(&self.queue, ());
            let viewport = self.viewporter.get_viewport(&surface, &self.queue, ());
            viewport.set_destination(RING as i32, RING as i32);
            surface.attach(Some(&picture), 0, 0);
            surface.damage_buffer(0, 0, i32::MAX, i32::MAX);
            surface.commit();
            self.cursor = Some((surface, viewport));
        }
        if let Some((surface, _)) = &self.cursor { tool.set_cursor(serial, Some(surface), RING as i32 / 2, RING as i32 / 2); }
    }

    // What is on the screen --------------------------------------------------------------------

    /// Brings the screen to where the sheet is by now.
    fn settle(&mut self) {
        let now = self.now();
        self.lying.step(now);
        if self.asked.is_some_and(|at| now >= at + ASKS) { self.asked = None; }
        if self.away.is_some_and(|at| now >= at + KEEPS) { let _ = self.keep.send(Kept::Page); self.empty(); }
        if self.finished && !self.lying.moves() && !self.lying.is_up() { self.empty(); }
        let takes = self.lying.takes();
        if takes == Takes::Nothing { self.surface = None; return; }
        if self.surface.is_none() && (takes == Takes::All || self.asked.is_none()) { self.surface = self.open(); }
        self.draw(takes);
    }

    fn open(&mut self) -> Option<Surface> {
        let screen = &self.screens[pens_screen(self.screens.iter().map(|one| one.name.as_str()))?];
        let surface = self.compositor.create_surface(&self.queue, ());
        let layer = self.shell.get_layer_surface(&surface, Some(&screen.output), Layer::Overlay, "rika-sheet".into(), &self.queue, ());
        layer.set_anchor(Anchor::all());
        layer.set_exclusive_zone(-1);
        let viewport = self.viewporter.get_viewport(&surface, &self.queue, ());
        surface.commit();
        Some(Surface { surface, layer, viewport, screen: screen.name.clone(), size: None, fine: screen.size, takes: Takes::Nothing, buffers: None, lies: None, changed: Area::NONE, awaits: false })
    }

    fn draw(&mut self, takes: Takes) {
        let Some(shown) = &mut self.surface else { return };
        let Some((wide, high)) = shown.size else { return };
        let size = (wide as f32, high as f32);
        let mut commits = false;
        if shown.takes != takes {
            let region = self.compositor.create_region(&self.queue, ());
            let corner = CORNER as i32;
            if takes == Takes::All { region.add(0, 0, wide as i32, high as i32); } else { region.add(wide as i32 - corner, high as i32 - corner, corner, corner); }
            shown.surface.set_input_region(Some(&region));
            region.destroy();
            shown.layer.set_keyboard_interactivity(if takes == Takes::All { KeyboardInteractivity::Exclusive } else { KeyboardInteractivity::None });
            shown.takes = takes;
            commits = true;
        }
        let lies = self.lying.lies();
        let first = shown.lies.is_none();
        if shown.lies != Some(lies) { shown.changed = Area(0.0, 0.0, size.0, size.1); shown.lies = Some(lies); }
        // All of it is past the corner: a single clear pixel stands for the screen, and the memory of the pictures is free.
        if lies.corner == [size.0, size.1] {
            if first || shown.buffers.is_some() {
                shown.buffers = None;
                shown.surface.attach(Some(&self.blank), 0, 0);
                shown.surface.damage_buffer(0, 0, i32::MAX, i32::MAX);
                commits = true;
            }
            shown.changed = Area::NONE;
        } else if !shown.changed.is_empty() && !(self.copy.is_some() && !lies.edge) {
            // While the screen is being copied the first ink waits, so it isn't in the picture.
            if shown.buffers.is_none() { shown.buffers = pictures(&self.shm, &self.queue, shown.fine).ok(); }
            if let Some(Buffers { memory, all }) = &mut shown.buffers {
                if let Some(i) = all.iter().position(|one| one.free) {
                    for one in all.iter_mut() { one.stale = one.stale.and(shown.changed); }
                    let pixels = (shown.fine.0 * shown.fine.1) as usize;
                    let mut paper = Paper { pixels: &mut memory.pixels()[i * pixels..(i + 1) * pixels], wide: shown.fine.0, high: shown.fine.1, scale: shown.fine.0 as f32 / size.0 };
                    let live = if let Doing::Writes { stroke, .. } = &self.doing { Some(stroke) } else { None };
                    paper.draw(all[i].stale, &self.ink, live, lies, size);
                    let (left, top, right, bottom) = paper.pixels_of(shown.changed);
                    (all[i].stale, all[i].free, shown.changed) = (Area::NONE, false, Area::NONE);
                    shown.surface.attach(Some(&all[i].buffer), 0, 0);
                    shown.surface.damage_buffer(left, top, right - left, bottom - top);
                    commits = true;
                }
            }
        }
        if self.lying.moves() && !shown.awaits { shown.surface.frame(&self.queue, ()); shown.awaits = true; commits = true; }
        if commits { shown.surface.commit(); }
    }

    /// The screen is copied: what lay on it, without the sheet's own line.
    fn copied(&mut self) {
        let Some(Copy { frame, into: Some((mut memory, buffer, format, wide)), flipped }) = self.copy.take() else { return };
        frame.destroy();
        buffer.destroy();
        let turned = matches!(format, wl_shm::Format::Abgr8888 | wl_shm::Format::Xbgr8888);
        let mut pixels = memory.pixels().to_vec();
        if turned { for pixel in &mut pixels { *pixel = (*pixel & 0xff00) | (*pixel & 0xff) << 16 | *pixel >> 16 & 0xff; } }
        if flipped { pixels = pixels.chunks_exact(wide).rev().flatten().copied().collect(); }
        if let Some(size) = self.surface.as_ref().and_then(|surface| surface.size) { unmark(&mut pixels, wide, wide as f32 / size.0 as f32); }
        let _ = self.keep.send(Kept::Picture(Picture { pixels, wide }));
    }
}

fn buffer_of(shm: &wl_shm::WlShm, queue: &QueueHandle<Sheet>, memory: &Memory, format: wl_shm::Format, (wide, high): (i32, i32), many: i32) -> Vec<wl_buffer::WlBuffer> {
    let pool = shm.create_pool(memory.fd.as_fd(), memory.len as i32, queue, ());
    let buffers = (0..many).map(|i| pool.create_buffer(i * wide * high * 4, wide, high, wide * 4, format, queue, ())).collect();
    pool.destroy();
    buffers
}
fn pictures(shm: &wl_shm::WlShm, queue: &QueueHandle<Sheet>, size: (i32, i32)) -> std::io::Result<Buffers> {
    let memory = Memory::new(TURNS * (size.0 * size.1 * 4) as usize)?;
    let all = buffer_of(shm, queue, &memory, wl_shm::Format::Argb8888, size, TURNS as i32).into_iter().map(|buffer| Buffer { buffer, free: true, stale: Area::NONE }).collect();
    Ok(Buffers { memory, all })
}
/// A small square picture that never changes; the compositor keeps what it needs of the memory.
fn still(shm: &wl_shm::WlShm, queue: &QueueHandle<Sheet>, pixels: &[u32], wide: i32) -> std::io::Result<wl_buffer::WlBuffer> {
    let mut memory = Memory::new(pixels.len() * 4)?;
    memory.pixels().copy_from_slice(pixels);
    Ok(buffer_of(shm, queue, &memory, wl_shm::Format::Argb8888, (wide, wide), 1).remove(0))
}

// What the compositor says ---------------------------------------------------------------------

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for Sheet {
    fn event(state: &mut Self, registry: &wl_registry::WlRegistry, event: wl_registry::Event, _: &GlobalListContents, _: &Connection, _: &QueueHandle<Self>) {
        match event {
            wl_registry::Event::Global { name, interface, version } if interface == wl_output::WlOutput::interface().name => state.screen(registry, name, version),
            wl_registry::Event::GlobalRemove { name } => state.screens.retain(|screen| screen.output.data::<u32>() != Some(&name)),
            _ => {}
        }
    }
}
impl Dispatch<wl_output::WlOutput, u32> for Sheet {
    fn event(state: &mut Self, output: &wl_output::WlOutput, event: wl_output::Event, _: &u32, _: &Connection, _: &QueueHandle<Self>) {
        let Some(screen) = state.screens.iter_mut().find(|screen| screen.output == *output) else { return };
        match event {
            wl_output::Event::Name { name } => screen.name = name,
            wl_output::Event::Mode { flags: WEnum::Value(flags), width, height, .. } if flags.contains(wl_output::Mode::Current) =>
                screen.size = if screen.turned { (height, width) } else { (width, height) },
            wl_output::Event::Geometry { transform, .. } => screen.turned = transform != WEnum::Value(wl_output::Transform::Normal),
            _ => {}
        }
    }
}
impl Dispatch<wl_seat::WlSeat, ()> for Sheet {
    fn event(state: &mut Self, seat: &wl_seat::WlSeat, event: wl_seat::Event, _: &(), _: &Connection, queue: &QueueHandle<Self>) {
        let wl_seat::Event::Capabilities { capabilities: WEnum::Value(has) } = event else { return };
        if state.keyboard.is_none() && has.contains(wl_seat::Capability::Keyboard) { state.keyboard = Some(seat.get_keyboard(queue, ())); }
        if state.pointer.is_none() && has.contains(wl_seat::Capability::Pointer) { state.pointer = Some(seat.get_pointer(queue, ())); }
    }
}
impl Dispatch<wl_keyboard::WlKeyboard, ()> for Sheet {
    fn event(state: &mut Self, _: &wl_keyboard::WlKeyboard, event: wl_keyboard::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {
        if let wl_keyboard::Event::Key { key: ESCAPE, state: WEnum::Value(wl_keyboard::KeyState::Pressed), .. } = event {
            state.finish();
            if let Some(turned) = state.lying.put() { state.turned(turned); }
        }
    }
}
impl Dispatch<wl_pointer::WlPointer, ()> for Sheet {
    /// The mouse does nothing on the sheet but show where it is.
    fn event(state: &mut Self, pointer: &wl_pointer::WlPointer, event: wl_pointer::Event, _: &(), _: &Connection, queue: &QueueHandle<Self>) {
        if let (wl_pointer::Event::Enter { serial, .. }, Some(shapes)) = (event, &state.shapes) {
            let device = shapes.get_pointer(pointer, queue, ());
            device.set_shape(serial, Shape::Default);
            device.destroy();
        }
    }
}
impl Dispatch<ZwpTabletSeatV2, ()> for Sheet {
    fn event(_: &mut Self, _: &ZwpTabletSeatV2, _: zwp_tablet_seat_v2::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
    event_created_child!(Sheet, ZwpTabletSeatV2, [
        zwp_tablet_seat_v2::EVT_TABLET_ADDED_OPCODE => (ZwpTabletV2, ()),
        zwp_tablet_seat_v2::EVT_TOOL_ADDED_OPCODE => (ZwpTabletToolV2, ()),
        zwp_tablet_seat_v2::EVT_PAD_ADDED_OPCODE => (ZwpTabletPadV2, ()),
    ]);
}
impl Dispatch<ZwpTabletPadV2, ()> for Sheet {
    fn event(_: &mut Self, _: &ZwpTabletPadV2, _: zwp_tablet_pad_v2::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
    event_created_child!(Sheet, ZwpTabletPadV2, [zwp_tablet_pad_v2::EVT_GROUP_OPCODE => (ZwpTabletPadGroupV2, ())]);
}
impl Dispatch<ZwpTabletPadGroupV2, ()> for Sheet {
    fn event(_: &mut Self, _: &ZwpTabletPadGroupV2, _: zwp_tablet_pad_group_v2::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {}
    event_created_child!(Sheet, ZwpTabletPadGroupV2, [
        zwp_tablet_pad_group_v2::EVT_RING_OPCODE => (ZwpTabletPadRingV2, ()),
        zwp_tablet_pad_group_v2::EVT_STRIP_OPCODE => (ZwpTabletPadStripV2, ()),
    ]);
}
impl Dispatch<ZwpTabletToolV2, ()> for Sheet {
    fn event(state: &mut Self, tool: &ZwpTabletToolV2, event: zwp_tablet_tool_v2::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {
        use zwp_tablet_tool_v2::{ButtonState, Event, Type};
        let nib = &mut state.nib;
        match event {
            Event::Type { tool_type: WEnum::Value(Type::Eraser) } => state.erasers.push(tool.clone()),
            Event::Removed => { state.erasers.retain(|one| one != tool); tool.destroy(); }
            Event::ProximityIn { serial, .. } => { nib.tool = Some(tool.clone()); nib.entered = Some(serial); }
            Event::ProximityOut => nib.left = true,
            Event::Down { .. } => nib.pressed = true,
            Event::Up => nib.lifted = true,
            Event::Motion { x, y } => (nib.sample.x, nib.sample.y) = (x as f32, y as f32),
            Event::Pressure { pressure } => nib.sample.pressure = pressure as f32 / 65535.0,
            Event::Tilt { tilt_x, tilt_y } => nib.sample.tilt = (tilt_x as f32, tilt_y as f32),
            Event::Button { state: WEnum::Value(ButtonState::Pressed), .. } => nib.button = true,
            Event::Frame { time } => state.pen(time),
            _ => {}
        }
    }
}
impl Dispatch<ZwlrLayerSurfaceV1, ()> for Sheet {
    fn event(state: &mut Self, layer: &ZwlrLayerSurfaceV1, event: zwlr_layer_surface_v1::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {
        let Some(shown) = state.surface.as_mut().filter(|shown| shown.layer == *layer) else { return };
        match event {
            zwlr_layer_surface_v1::Event::Configure { serial, width, height } => {
                layer.ack_configure(serial);
                let fine = state.screens.iter().find(|one| one.name == shown.screen).map_or(shown.fine, |screen| screen.size);
                // Some compositors say it again after every change.
                if width == 0 || height == 0 || (shown.size, shown.fine) == (Some((width, height)), fine) { return; }
                shown.fine = fine;
                shown.viewport.set_destination(width as i32, height as i32);
                (shown.size, shown.lies, shown.buffers, shown.takes) = (Some((width, height)), None, None, Takes::Nothing);
                state.lying.resize((width as f32, height as f32));
            }
            // The screen is gone, or locked away from it.
            zwlr_layer_surface_v1::Event::Closed => {
                state.surface = None;
                state.copy = None;
                state.finish();
                if let Some(turned) = state.lying.put() { state.turned(turned); }
                state.lying.near(false);
            }
            _ => {}
        }
    }
}
impl Dispatch<wl_callback::WlCallback, ()> for Sheet {
    fn event(state: &mut Self, _: &wl_callback::WlCallback, _: wl_callback::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {
        if let Some(shown) = &mut state.surface { shown.awaits = false; }
    }
}
impl Dispatch<wl_buffer::WlBuffer, ()> for Sheet {
    fn event(state: &mut Self, buffer: &wl_buffer::WlBuffer, _: wl_buffer::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {
        for one in state.surface.iter_mut().flat_map(|shown| &mut shown.buffers).flat_map(|buffers| &mut buffers.all) { if one.buffer == *buffer { one.free = true; } }
    }
}
impl Dispatch<ZwlrScreencopyFrameV1, ()> for Sheet {
    fn event(state: &mut Self, frame: &ZwlrScreencopyFrameV1, event: zwlr_screencopy_frame_v1::Event, _: &(), _: &Connection, queue: &QueueHandle<Self>) {
        use wl_shm::Format::{Abgr8888, Argb8888, Xbgr8888, Xrgb8888};
        let Some(copy) = state.copy.as_mut().filter(|copy| copy.frame == *frame) else { return };
        match event {
            zwlr_screencopy_frame_v1::Event::Buffer { format: WEnum::Value(format), width, height, stride }
                if matches!(format, Abgr8888 | Argb8888 | Xbgr8888 | Xrgb8888) && stride == width * 4 => {
                if let Ok(memory) = Memory::new((stride * height) as usize) {
                    let buffer = buffer_of(&state.shm, queue, &memory, format, (width as i32, height as i32), 1).remove(0);
                    frame.copy(&buffer);
                    copy.into = Some((memory, buffer, format, width as usize));
                }
                if copy.into.is_none() { state.copy = None; }
            }
            zwlr_screencopy_frame_v1::Event::Buffer { .. } | zwlr_screencopy_frame_v1::Event::Failed => { frame.destroy(); state.copy = None; }
            zwlr_screencopy_frame_v1::Event::Flags { flags: WEnum::Value(flags) } => copy.flipped = flags.contains(zwlr_screencopy_frame_v1::Flags::YInvert),
            zwlr_screencopy_frame_v1::Event::Ready { .. } => state.copied(),
            _ => {}
        }
    }
}
delegate_noop!(Sheet: wl_compositor::WlCompositor);
delegate_noop!(Sheet: wl_region::WlRegion);
delegate_noop!(Sheet: ignore wl_shm::WlShm);
delegate_noop!(Sheet: wl_shm_pool::WlShmPool);
delegate_noop!(Sheet: ignore wl_surface::WlSurface);
delegate_noop!(Sheet: WpViewporter);
delegate_noop!(Sheet: WpViewport);
delegate_noop!(Sheet: WpCursorShapeManagerV1);
delegate_noop!(Sheet: WpCursorShapeDeviceV1);
delegate_noop!(Sheet: ZwpTabletManagerV2);
delegate_noop!(Sheet: ignore ZwpTabletV2);
delegate_noop!(Sheet: ignore ZwpTabletPadRingV2);
delegate_noop!(Sheet: ignore ZwpTabletPadStripV2);
delegate_noop!(Sheet: ZwlrLayerShellV1);
delegate_noop!(Sheet: ZwlrScreencopyManagerV1);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pen_writes_on_the_screen_that_is_built_in() {
        assert_eq!(pens_screen(["HDMI-A-1", "eDP-1"].into_iter()), Some(1));
        assert_eq!(pens_screen(["HEADLESS-2", "HEADLESS-1"].into_iter()), Some(1));
        assert_eq!(pens_screen([].into_iter()), None);
    }

    #[test]
    fn without_a_pen_that_may_be_read_nothing_is_there_until_the_app_ends() {
        // No other test of this build looks for pens.
        std::env::set_var("KITTY_PEN", "/nonexistent/pen");
        std::env::set_var("WAYLAND_DISPLAY", "/nonexistent/wayland");
        let ((mut app, own), (keep, kept)) = (UnixStream::pair().unwrap(), std::sync::mpsc::channel());
        let sheet = std::thread::spawn(move || run(own, keep).is_ok());
        std::io::Write::write_all(&mut app, &[TOGGLE]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(50));
        assert!(!sheet.is_finished(), "it waits for a pen and asks no compositor");
        drop(app);
        assert!(sheet.join().unwrap());
        assert!(kept.recv().is_err());
    }
}
