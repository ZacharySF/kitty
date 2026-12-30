//! A clear sheet over the whole screen, over every program (Linux): the pen pulls it up by the screen's lower right corner, or
//! `kitty-workspace --sheet` brings it, and what he wrote on it becomes a page in Notes. It needs a compositor with
//! wlr-layer-shell and tablet-v2 and a pen this account may read; anywhere else there is none.
mod ink;
mod keep;
mod lying;
mod near;
mod screen;

use std::{io::Write, os::unix::net::UnixStream, path::Path, thread};

use parking_lot::Mutex;

pub use keep::Server;

/// What the app tells the sheet's thread: a key or a second start wants it; the pen is over a window of rika! that brings
/// its own sheet from that corner, or no longer.
const TOGGLE: u8 = b't';
const OVER_RIKA: u8 = b'r';
const ELSEWHERE: u8 = b'e';

pub struct Sheet { thread: Mutex<UnixStream>, over_rika: Mutex<bool> }

impl Sheet {
    /// Hands over what an earlier run left and waits for the pen.
    pub fn start(root: &Path, server: Server) -> std::io::Result<Self> {
        let (app, own) = UnixStream::pair()?;
        let keep = keep::start(root.join(".private/sheet"), server);
        thread::spawn(move || if let Err(error) = screen::run(own, keep) { eprintln!("rika!: no sheet over the screen: {error}"); });
        Ok(Self { thread: Mutex::new(app), over_rika: Mutex::new(false) })
    }
    fn tell(&self, what: u8) { let _ = self.thread.lock().write_all(&[what]); }
    /// Brings it, or puts it away.
    pub fn toggle(&self) { self.tell(TOGGLE); }
    /// Told with every move of the pen over a window of rika!, passed on when it changes.
    pub fn over_rika(&self, over: bool, first: bool) {
        let mut was = self.over_rika.lock();
        if *was != over || first { *was = over; self.tell(if over { OVER_RIKA } else { ELSEWHERE }); }
    }
}
