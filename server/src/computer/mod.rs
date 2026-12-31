//! This computer, for the search in rika!'s own window (Ctrl K): its programs, and the files and folders a person keeps, by
//! name.
//!
//! `GET /api/computer` makes the list ready, which takes a moment. `GET /api/computer?q=<text>` answers
//! `{hits: [{kind: "program" | "folder" | "file", name, place, open}]}`, the best first, and `POST /api/computer/open {open}`
//! puts one on the screen with the program the desktop has for it. A program among the files is shown in its folder, never
//! started. The list is kept in memory while somebody searches and a minute longer, and nowhere else. The demo reads nothing
//! here, and a paired device cannot ask: its door (crate::front) leads to other routes.
//!
//! What Rika may read follows stricter rules (`kitty.core.rika.guard`): this goes to the person's own screen, never to a model.

mod list;
mod programs;

use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};

use crate::front::{refuse, Refusal};
use crate::target::Target;
use list::List;

const PATH: &str = "/api/computer";
const OPEN: &str = "/api/computer/open";
/// A list younger than this is not made again.
const FRESH: Duration = Duration::from_secs(20);
/// How long the list stays after the last search.
const KEPT: Duration = Duration::from_secs(60);
/// How long the first search waits for the list.
const PATIENCE: Duration = Duration::from_secs(10);
/// Nobody types more than this to find a file.
const LONGEST: usize = 200;
/// What runs when it is opened. (`kitty.core.rika.file_tools` has the same.)
const PROGRAMS: &[&str] = &["desktop", "sh", "bash", "run", "appimage", "exe", "msi", "bat", "cmd", "jar", "com", "scr", "ps1", "vbs"];

struct Shelf {
    list: Option<Arc<List>>,
    /// A new one is being made.
    walking: bool,
    used: Instant,
}

/// What the lists leave out: rika!'s own data. None where nothing is read: in the demo, and where there is no Linux desktop.
static CLOSED: OnceLock<Option<Vec<PathBuf>>> = OnceLock::new();
static SHELF: LazyLock<Mutex<Shelf>> = LazyLock::new(|| Mutex::new(Shelf { list: None, walking: false, used: Instant::now() }));
static MADE: Condvar = Condvar::new();

pub fn start(workspace: &Path, demo: bool) {
    let _ = CLOSED.set((!demo && cfg!(target_os = "linux")).then(|| ["data", "resumes"].iter().map(|name| workspace.join(name)).collect()));
}

fn shelf() -> MutexGuard<'static, Shelf> {
    SHELF.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Begins a new list when there is none or only an old one, which serves until the new one is there.
fn ready(closed: &'static [PathBuf]) {
    let mut held = shelf();
    held.used = Instant::now();
    if held.walking || held.list.as_ref().is_some_and(|list| list.made.elapsed() < FRESH) {
        return;
    }
    held.walking = true;
    std::thread::spawn(move || {
        let list = Arc::new(List::make(closed));
        {
            let mut held = shelf();
            held.list = Some(list);
            held.walking = false;
        }
        MADE.notify_all();
        loop {
            std::thread::sleep(KEPT);
            let mut held = shelf();
            // The next list has a thread of its own.
            if held.walking {
                return;
            }
            if held.used.elapsed() >= KEPT {
                held.list = None;
                return;
            }
        }
    });
}

fn find(closed: &'static [PathBuf], typed: &str) -> Value {
    ready(closed);
    let list = MADE.wait_timeout_while(shelf(), PATIENCE, |shelf| shelf.list.is_none() && shelf.walking)
        .unwrap_or_else(|poisoned| poisoned.into_inner()).0.list.clone();
    let hits = list.map(|list| list.find(typed)).unwrap_or_default();
    json!({ "hits": hits.into_iter().map(|hit| json!({ "kind": hit.kind, "name": hit.name, "place": hit.place, "open": hit.open })).collect::<Vec<_>>() })
}

/// Whether a request is this module's.
pub fn owns(path: &str, mutation: bool) -> bool {
    path == if mutation { OPEN } else { PATH }
}

pub async fn answer(target: &Target, body: Option<Map<String, Value>>) -> Result<Value, Refusal> {
    let closed = CLOSED.get().and_then(|closed| closed.as_deref());
    let work: Box<dyn FnOnce() -> Result<Value, Refusal> + Send> = if let Some(body) = body {
        let what = match body.get("open") {
            Some(Value::String(what)) if body.len() == 1 && !what.contains('\0') => what.clone(),
            _ => return Err(refuse(400, "Expected {open} of something that was found")),
        };
        if closed.is_none() {
            return Err(refuse(409, "Nothing on this computer can be opened from here"));
        }
        Box::new(move || open(&what))
    } else {
        if target.query.iter().any(|(name, value)| name != "q" || value.len() > LONGEST) {
            return Err(refuse(400, "Expected q, a few words"));
        }
        let Some(closed) = closed else { return Ok(json!({ "hits": [] })) };
        let Some(typed) = target.get("q").map(str::to_owned) else {
            ready(closed);
            return Ok(json!({ "hits": [] }));
        };
        Box::new(move || Ok(find(closed, &typed)))
    };
    tokio::task::spawn_blocking(work).await.unwrap_or_else(|_| Err(refuse(500, "Local operation failed; inspect CLI diagnostics")))
}

fn open(what: &str) -> Result<Value, Refusal> {
    let gone = || refuse(409, "It isn't there any more");
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let (command, folder, name) = if let Some(id) = what.strip_prefix("program:") {
        let program = programs::all().into_iter().find(|program| program.id == id).ok_or_else(gone)?;
        (program.command, program.folder.unwrap_or(home), program.name)
    } else {
        let path = what.strip_prefix("file:").map(PathBuf::from)
            .filter(|path| path.is_absolute() && !path.components().any(|part| part == Component::ParentDir) && list::roots().iter().any(|root| path.starts_with(root)))
            .ok_or_else(|| refuse(400, "Expected {open} of something that was found"))?;
        let name = path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        let file = path.metadata().map_err(|_| gone())?.is_file();
        let shown = if file && runs(&path) { path.parent().unwrap_or(&path) } else { &path };
        let opener = which("xdg-open").ok_or_else(|| refuse(409, "This computer has no xdg-open to open files with"))?;
        (vec![opener.display().to_string(), shown.display().to_string()], home, name)
    };
    if start_on_its_own(&command, &folder) { Ok(json!({ "opened": name })) } else { Err(refuse(409, format!("{name} could not be opened"))) }
}

/// Whether opening this file would run it.
fn runs(path: &Path) -> bool {
    let mut head = [0; 4];
    path.extension().and_then(|ending| ending.to_str()).is_some_and(|ending| PROGRAMS.contains(&ending.to_lowercase().as_str()))
        || std::fs::File::open(path).and_then(|mut file| std::io::Read::read(&mut file, &mut head)).is_ok_and(|_| head.starts_with(b"#!") || &head == b"\x7fELF" || head.starts_with(b"MZ"))
}

/// Where the program `name` is, as a shell finds it.
fn which(name: &str) -> Option<PathBuf> {
    let there = |path: &PathBuf| path.metadata().is_ok_and(|meta| meta.is_file() && executable(&meta));
    if name.contains('/') {
        return Some(PathBuf::from(name)).filter(there);
    }
    std::env::split_paths(&std::env::var_os("PATH")?).map(|folder| folder.join(name)).find(there)
}

#[cfg(unix)]
fn executable(meta: &std::fs::Metadata) -> bool {
    std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & 0o111 != 0
}
#[cfg(not(unix))]
fn executable(_: &std::fs::Metadata) -> bool {
    true
}

/// Starts a program as the desktop would: in a unit of its own, which stays when rika! is closed or updated, and with the
/// session's environment, since rika!'s own names libraries that are not for others. Without systemd it is a child of rika!'s.
fn start_on_its_own(command: &[String], folder: &Path) -> bool {
    let quiet = |command: &mut Command| {
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).env_remove("LD_LIBRARY_PATH").env_remove("NIX_LD_LIBRARY_PATH");
    };
    let Some(program) = which(&command[0]) else { return false };
    if let Some(systemd) = which("systemd-run") {
        let mut unit = Command::new(systemd);
        unit.args(["--user", "--quiet", "--collect", "--slice=app.slice", "--expand-environment=no", "--property=Type=exec", "--property=ExitType=cgroup"])
            .arg("--working-directory").arg(folder).arg("--").arg(&program).args(&command[1..]);
        quiet(&mut unit);
        if unit.status().is_ok_and(|status| status.success()) {
            return true;
        }
    }
    let mut child = Command::new(program);
    child.args(&command[1..]).current_dir(folder);
    quiet(&mut child);
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut child, 0);
    match child.spawn() {
        Ok(mut child) => {
            std::thread::spawn(move || child.wait());
            true
        }
        Err(_) => false,
    }
}

/// A folder for one test, which goes with it.
#[cfg(test)]
struct Scratch(PathBuf);

#[cfg(test)]
impl Scratch {
    fn new() -> Self {
        let folder = std::env::temp_dir().join(format!("rika-computer-{}", crate::auth::token_hex(6)));
        std::fs::create_dir(&folder).unwrap();
        Self(folder)
    }
}

#[cfg(test)]
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_would_run_is_known_by_its_ending_and_by_how_it_begins() {
        let top = Scratch::new();
        let is = |name: &str, begins: &[u8]| {
            let path = top.0.join(name);
            std::fs::write(&path, begins).unwrap();
            runs(&path)
        };
        assert!(is("setup.SH", b"echo") && is("tool", b"\x7fELF\x02") && is("script", b"#!/bin/sh\n") && is("App.AppImage", b"") && is("old", b"MZ\x90\0"));
        assert!(!is("plan.pdf", b"%PDF-1.7") && !is("empty", b"") && !is("notes.md", b"# Plan"));
    }
}
