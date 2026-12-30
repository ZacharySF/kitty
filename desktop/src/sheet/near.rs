//! Whether the pen is near the screen, from the kernel: a compositor tells only the program under the pen. Only a device that
//! is a pen is ever opened (what it can do stands in /sys), and of what it gives only its coming and going is asked for, so
//! writing elsewhere wakes nothing here. An account that may not read it has no sheet.
use std::{
    ffi::CString,
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read},
    os::{fd::{AsRawFd, FromRawFd, OwnedFd}, unix::fs::OpenOptionsExt},
    path::{Path, PathBuf},
};

const INPUT: &str = "/dev/input";
const EV_KEY: u16 = 1;
/// The nib and the eraser end, which the kernel says are there while the pen is near, and a touch of either.
const PEN: usize = 0x140;
const RUBBER: usize = 0x141;
const TOUCH: usize = 0x14a;
/// Every key of a keyboard and every button of a mouse has a smaller number.
const FIRST_TOOL: usize = 0x140;
const EVENT: usize = size_of::<libc::input_event>();

/// `capabilities/key` of a device: words in hex, the highest first. A pen says so, touches, and has no key.
fn is_pen(keys: &str) -> bool {
    let words: Vec<u64> = keys.split_whitespace().rev().filter_map(|word| u64::from_str_radix(word, 16).ok()).collect();
    let has = |key: usize| words.get(key / 64).is_some_and(|word| word >> (key % 64) & 1 == 1);
    has(PEN) && has(TOUCH) && !(0..FIRST_TOOL).any(has)
}

/// The pens of this computer. `KITTY_PEN` names a file in their place: a test never reads the real one.
fn pens() -> Vec<PathBuf> {
    if let Some(named) = std::env::var_os("KITTY_PEN") { return vec![named.into()]; }
    let Ok(devices) = fs::read_dir("/sys/class/input") else { return Vec::new() };
    devices.flatten().filter(|device| device.file_name().to_string_lossy().starts_with("event"))
        .filter(|device| fs::read_to_string(device.path().join("device/capabilities/key")).is_ok_and(|keys| is_pen(keys.trim())))
        .map(|device| Path::new(INPUT).join(device.file_name())).collect()
}

/// `EVIOCSMASK`: the events of a kind that are delivered.
#[repr(C)]
struct Mask { kind: u32, size: u32, codes: u64 }
const EVIOCSMASK: libc::c_ulong = 0x4010_4593;
/// `EVIOCGKEY(96)`: which keys are down now.
const EVIOCGKEY: libc::c_ulong = 0x8060_4518;

pub struct Pen { device: File, held: [bool; 2] }

impl Pen {
    /// The first pen there is that may be read.
    pub fn find() -> Option<Self> { pens().iter().find_map(|path| Self::open(path).ok()) }

    fn open(path: &Path) -> std::io::Result<Self> {
        let device = OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK | libc::O_CLOEXEC).open(path)?;
        let mut tools = [0u8; 96];
        tools[PEN / 8] = 0b11;
        for kind in 1..=5u32 {
            let mask = Mask { kind, size: if kind == u32::from(EV_KEY) { 96 } else { 0 }, codes: tools.as_ptr() as u64 };
            // SAFETY: the kernel reads `size` bytes of `tools`, which outlives the call. A file that is no device refuses it.
            unsafe { libc::ioctl(device.as_raw_fd(), EVIOCSMASK, &mask) };
        }
        let mut down = [0u8; 96];
        // SAFETY: the kernel writes at most the 96 bytes its number says.
        unsafe { libc::ioctl(device.as_raw_fd(), EVIOCGKEY, down.as_mut_ptr()) };
        Ok(Self { device, held: [down[PEN / 8] & 1 != 0, down[RUBBER / 8] & 2 != 0] })
    }

    pub fn is_near(&self) -> bool { self.held[0] || self.held[1] }

    /// Reads what came; an error where the device is gone.
    pub fn read(&mut self) -> std::io::Result<()> {
        let mut bytes = [0u8; EVENT * 16];
        loop {
            match self.device.read(&mut bytes) {
                Ok(0) => return Err(ErrorKind::UnexpectedEof.into()),
                Ok(size) => for event in bytes[..size].chunks_exact(EVENT) { self.hear(event); },
                Err(error) if error.kind() == ErrorKind::WouldBlock => return Ok(()),
                Err(error) if error.kind() == ErrorKind::Interrupted => {}
                Err(error) => return Err(error),
            }
        }
    }
    fn hear(&mut self, event: &[u8]) {
        let half = |at: usize| u16::from_ne_bytes([event[at], event[at + 1]]);
        let (kind, code, down) = (half(EVENT - 8), usize::from(half(EVENT - 6)), event[EVENT - 4] != 0);
        if kind == EV_KEY && (code == PEN || code == RUBBER) { self.held[code - PEN] = down; }
    }
}
impl AsRawFd for Pen { fn as_raw_fd(&self) -> i32 { self.device.as_raw_fd() } }

/// Says when a device came or may be read now: a tablet is plugged in, or the pen's own comes back after a sleep.
pub struct Devices(File);

impl Devices {
    pub fn watch() -> std::io::Result<Self> {
        let folder = CString::new(INPUT).expect("no NUL");
        // SAFETY: plain calls; the descriptor is owned here from then on.
        unsafe {
            let fd = libc::inotify_init1(libc::IN_NONBLOCK | libc::IN_CLOEXEC);
            if fd < 0 { return Err(std::io::Error::last_os_error()); }
            let file = File::from(OwnedFd::from_raw_fd(fd));
            if libc::inotify_add_watch(fd, folder.as_ptr(), libc::IN_CREATE | libc::IN_ATTRIB) < 0 { return Err(std::io::Error::last_os_error()); }
            Ok(Self(file))
        }
    }
    pub fn drain(&mut self) { let mut bytes = [0u8; 4096]; while matches!(self.0.read(&mut bytes), Ok(size) if size > 0) {} }
}
impl AsRawFd for Devices { fn as_raw_fd(&self) -> i32 { self.0.as_raw_fd() } }

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, os::unix::fs::PermissionsExt};

    fn event(kind: u16, code: usize, value: i32) -> Vec<u8> {
        let mut bytes = vec![0u8; EVENT - 8];
        bytes.extend(kind.to_ne_bytes());
        bytes.extend((code as u16).to_ne_bytes());
        bytes.extend(value.to_ne_bytes());
        bytes
    }

    #[test]
    fn only_a_pen_is_ever_opened() {
        assert!(is_pen("1c03 0 0 0 0 0"), "a stylus with an eraser and two buttons");
        for (keys, what) in [("400 0 0 0 0 0", "a touch screen"), ("e520 10000 0 0 0 0", "a touchpad"), ("30000 0 0 0 0", "a mouse"),
                             ("402000000 3803078f800d001 feffffdfffefffff fffffffffffffffe", "a keyboard"),
                             ("1c03 0 0 0 0 fffffffffffffffe", "a keyboard with a pen in it"), ("", "nothing")] {
            assert!(!is_pen(keys), "{what}");
        }
    }

    #[test]
    fn the_pen_is_near_from_either_end_until_it_leaves() {
        let path = std::env::temp_dir().join(format!("rika-pen-{}", std::process::id()));
        let name = CString::new(path.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        let mut pen = Pen::open(&path).unwrap();
        let mut hand = OpenOptions::new().write(true).open(&path).unwrap();
        assert!(!pen.is_near());
        for (code, down, near) in [(PEN, 1, true), (PEN, 0, false), (RUBBER, 1, true), (TOUCH, 1, true), (RUBBER, 0, false)] {
            hand.write_all(&[event(EV_KEY, code, down), event(3, 0, 700), event(0, 0, 0)].concat()).unwrap();
            pen.read().unwrap();
            assert_eq!(pen.is_near(), near, "{code:#x} {down}");
        }
        drop(hand);
        assert!(pen.read().is_err(), "gone with its device");
        // One that may not be read is none (the tests of a build may run as root, which may read everything).
        fs::set_permissions(&path, fs::Permissions::from_mode(0o000)).unwrap();
        if unsafe { libc::geteuid() } != 0 { assert!(Pen::open(&path).is_err()); }
        fs::remove_file(&path).unwrap();
    }
}
