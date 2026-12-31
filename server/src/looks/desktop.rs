//! How this desktop looks: the colours skwd-theme made of the wallpaper for the terminal and the bar, and how see-through
//! they are. rika!'s theme "Your desktop" wears the same.
//!
//! The files are `~/.local/state/skwd-theme/quickshell.json` (the bar's colours), `wezterm.lua` (the terminal's blue, which
//! the bar has not), `opacity.json`, and `~/.cache/skwd-wall-v2/last-applied.json`, which names the wallpaper. They are
//! written again on every change, and several times a second while wallpapers are hovered in the picker. A thread waits for
//! that without polling (inotify) and tells every window; a file read half-written changes nothing.
//! The demo reads nothing here, and where the files are missing there is no such theme.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

/// The bar's names for the colours a look has.
const COLOURS: [&str; 15] = ["surface", "surfaceLow", "surfaceHigh", "text", "textMuted", "secondary", "outlineVariant", "accent", "accentText",
    "error", "warning", "success", "info", "magenta", "red"];
/// A picture larger than this is not a wallpaper to send to a page.
const LARGEST: u64 = 64 * 1024 * 1024;

struct Files {
    state: PathBuf,
    cache: PathBuf,
}

impl Files {
    fn at(home: &Path) -> Files {
        Files { state: home.join(".local/state/skwd-theme"), cache: home.join(".cache/skwd-wall-v2") }
    }

    fn json(&self, path: PathBuf) -> Option<Value> {
        serde_json::from_slice(&std::fs::read(path).ok()?).ok()
    }

    fn wallpaper(&self) -> Option<PathBuf> {
        let named = self.json(self.cache.join("last-applied.json"))?;
        let path = ["landscape", "any"].iter().find_map(|side| named.get(side)?.get("path")?.as_str())?;
        Some(PathBuf::from(path)).filter(|path| path.is_absolute() && kind(path).is_some())
    }

    /// The whole look, or nothing while any of its colours or the opacity cannot be read.
    fn read(&self) -> Option<Value> {
        let bar = self.json(self.state.join("quickshell.json"))?;
        let opacity = self.json(self.state.join("opacity.json"))?.get("opacity")?.as_f64().filter(|share| (0.0..=1.0).contains(share))?;
        let mut look = Map::new();
        look.insert("opacity".into(), json!(opacity));
        for name in COLOURS {
            look.insert(name.into(), json!(colour(bar.get(name)?.as_str()?)?));
        }
        let blue = std::fs::read_to_string(self.state.join("wezterm.lua")).ok().and_then(|lua| terminal_blue(&lua));
        look.insert("blue".into(), json!(blue.or_else(|| colour(bar.get("accentContainer")?.as_str()?)).or_else(|| colour(bar.get("accent")?.as_str()?))?));
        // Another value for another picture, so a page knows when to ask for it again.
        look.insert("wallpaper".into(), json!(self.wallpaper().map(|path| hex::encode(&Sha256::digest(path.as_os_str().as_encoded_bytes())[..8]))));
        Some(Value::Object(look))
    }
}

/// `#rrggbb` in small letters.
fn colour(text: &str) -> Option<String> {
    let digits = text.strip_prefix('#')?;
    (digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit())).then(|| text.to_ascii_lowercase())
}

/// The fifth of the terminal's `ansi` colours.
fn terminal_blue(lua: &str) -> Option<String> {
    colour(lua.split_once("ansi")?.1.split('"').skip(1).step_by(2).nth(4)?)
}

fn kind(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

struct State {
    last: Option<Value>,
    watched: bool,
}

/// None where nothing is read: in the demo.
static FILES: OnceLock<Option<Files>> = OnceLock::new();
static STATE: Mutex<State> = Mutex::new(State { last: None, watched: false });

pub fn start(demo: bool) {
    let home = std::env::var_os("HOME").map(PathBuf::from).filter(|home| home.is_absolute() && !demo);
    let _ = FILES.set(home.map(|home| Files::at(&home)));
}

fn files() -> Option<&'static Files> {
    FILES.get()?.as_ref()
}

fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The look now, the last whole one while its files are being written; from the first one on, changes are told to every window.
pub fn look() -> Option<Value> {
    let files = files()?;
    let read = files.read();
    let mut state = state();
    if read.is_some() {
        state.last = read;
        if !state.watched {
            state.watched = watch::follow(files);
        }
    }
    state.last.clone()
}

/// The look is another one: the last whole one from now on, and news for every window.
fn changed(files: &Files) -> bool {
    let Some(look) = files.read() else { return false };
    let mut state = state();
    if state.last.as_ref() == Some(&look) {
        return false;
    }
    state.last = Some(look.clone());
    drop(state);
    crate::live::broadcast_text(json!({ "type": "desktop-look", "look": look }).to_string());
    true
}

pub fn wallpaper() -> Option<(Vec<u8>, &'static str)> {
    let path = files()?.wallpaper()?;
    path.metadata().ok().filter(|meta| meta.is_file() && meta.len() <= LARGEST)?;
    Some((std::fs::read(&path).ok()?, kind(&path)?))
}

#[cfg(target_os = "linux")]
mod watch {
    use std::fs::File;
    use std::io::Read;
    use std::os::fd::FromRawFd;
    use std::os::unix::ffi::OsStrExt;
    use std::time::Duration;

    use super::Files;

    /// One change writes several files: they are read once, when all of them are there.
    const TOGETHER: Duration = Duration::from_millis(40);
    /// Windows hear of a change at most this often. What happens meanwhile waits in the kernel, so the last one is told too.
    const APART: Duration = Duration::from_millis(110);

    /// Waits for changes of the look's files in a thread of its own; false where that is not possible.
    pub fn follow(files: &'static Files) -> bool {
        let Some(mut news) = open(files) else { return false };
        std::thread::Builder::new().name("rika-desktop".into()).spawn(move || {
            let mut buffer = [0; 4096];
            while news.read(&mut buffer).is_ok_and(|read| read > 0) {
                std::thread::sleep(TOGETHER);
                if super::changed(files) {
                    std::thread::sleep(APART);
                }
            }
        }).is_ok()
    }

    /// The two folders, not the files: a file put in the place of another is another file.
    fn open(files: &Files) -> Option<File> {
        // SAFETY: plain system calls; the descriptor is owned by the File from here on, and the paths end in a zero.
        unsafe {
            let descriptor = libc::inotify_init1(libc::IN_CLOEXEC);
            if descriptor < 0 {
                return None;
            }
            let news = File::from_raw_fd(descriptor);
            for folder in [&files.state, &files.cache] {
                let path = std::ffi::CString::new(folder.as_os_str().as_bytes()).ok()?;
                libc::inotify_add_watch(descriptor, path.as_ptr(), libc::IN_CLOSE_WRITE | libc::IN_MOVED_TO);
            }
            Some(news)
        }
    }
}
#[cfg(not(target_os = "linux"))]
mod watch {
    pub fn follow(_: &super::Files) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up home, never his: `.local/state/skwd-theme` and `.cache/skwd-wall-v2` under a fresh temp folder.
    fn home() -> (Files, PathBuf) {
        let root = std::env::temp_dir().join(format!("rika-desktop-{}", crate::auth::token_hex(6)));
        let files = Files::at(&root);
        std::fs::create_dir_all(&files.state).unwrap();
        std::fs::create_dir_all(&files.cache).unwrap();
        (files, root)
    }

    /// Every colour the bar names, each its own hex so a mix-up shows.
    fn bar_colours() -> Map<String, Value> {
        let hexes = ["0c0e12", "111318", "1a1c20", "e2e2e8", "c3c6d2", "b8c7e6", "434750", "a9c7ff", "003063", "ffb4ab", "f6ff8f", "8fffbe", "8ff6ff", "ff8fe3", "ffa28f"];
        COLOURS.iter().zip(hexes).map(|(name, hex)| ((*name).into(), json!(format!("#{hex}")))).collect()
    }

    fn write_quickshell(files: &Files, colours: &Map<String, Value>) {
        std::fs::write(files.state.join("quickshell.json"), Value::Object(colours.clone()).to_string()).unwrap();
    }

    fn write_opacity(files: &Files, opacity: f64) {
        std::fs::write(files.state.join("opacity.json"), json!({ "opacity": opacity }).to_string()).unwrap();
    }

    fn write_wallpaper(files: &Files, path: &str) {
        std::fs::write(files.cache.join("last-applied.json"), json!({ "landscape": { "path": path } }).to_string()).unwrap();
    }

    #[test]
    fn a_good_set_of_files_reads_every_colour_the_opacity_and_a_wallpaper_hash() {
        let (files, root) = home();
        write_quickshell(&files, &bar_colours());
        write_opacity(&files, 0.78);
        std::fs::write(files.state.join("wezterm.lua"), r##"ansi = { "#282a2f", "#ffa28f", "#8fffbe", "#f6ff8f", "#8fa2ff", "#ff8fe3", "#8ff6ff", "#e2e2e8" },"##).unwrap();
        write_wallpaper(&files, "/made/up/wallpaper-one.jpg");
        let look = files.read().expect("a complete set of files reads");
        assert_eq!(look["opacity"], json!(0.78));
        assert_eq!(look["surface"], json!("#0c0e12"));
        assert_eq!(look["accentText"], json!("#003063"));
        // The terminal's own fifth ansi colour, not the bar's accentContainer.
        assert_eq!(look["blue"], json!("#8fa2ff"));
        let hash = look["wallpaper"].as_str().expect("a wallpaper hash").to_owned();
        assert_eq!(hash.len(), 16);
        assert_eq!(files.read().unwrap()["wallpaper"], json!(hash), "the same picture hashes the same");
        write_wallpaper(&files, "/made/up/wallpaper-two.jpg");
        assert_ne!(files.read().unwrap()["wallpaper"], json!(hash), "another picture, another value");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn no_terminal_file_falls_back_to_the_bar_s_accent_container_then_its_accent() {
        let (files, root) = home();
        let mut colours = bar_colours();
        colours.insert("accentContainer".into(), json!("#7da6ec"));
        write_quickshell(&files, &colours);
        write_opacity(&files, 0.78);
        // No wezterm.lua at all: the bar's accentContainer stands in for the terminal's blue.
        let look = files.read().expect("still a complete look without a terminal file");
        assert_eq!(look["blue"], json!("#7da6ec"));
        // Without accentContainer either, the bar's plain accent is the last resort.
        colours.remove("accentContainer");
        write_quickshell(&files, &colours);
        let look = files.read().expect("still a complete look without accentContainer");
        assert_eq!(look["blue"], json!("#a9c7ff"), "falls back to the bar's own accent");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_half_written_or_missing_set_of_files_reads_as_nothing() {
        let (files, root) = home();
        // Nothing at all.
        assert_eq!(files.read(), None, "no files yet");
        // Only the bar's colours, no opacity: a write in progress.
        write_quickshell(&files, &bar_colours());
        assert_eq!(files.read(), None, "opacity.json not written yet");
        // Opacity arrives, but quickshell.json is cut short mid-write.
        write_opacity(&files, 0.78);
        std::fs::write(files.state.join("quickshell.json"), r##"{"surface": "#111318", "te"##).unwrap();
        assert_eq!(files.read(), None, "quickshell.json truncated mid-write");
        // A colour outside #rrggbb is no colour either.
        let mut bad = bar_colours();
        bad.insert("surface".into(), json!("not-a-colour"));
        write_quickshell(&files, &bad);
        assert_eq!(files.read(), None, "surface is not #rrggbb");
        // An opacity outside 0..=1 is rejected too.
        write_quickshell(&files, &bar_colours());
        write_opacity(&files, 1.4);
        assert_eq!(files.read(), None, "opacity above 1");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn many_changes_in_a_second_end_in_the_last_one_and_never_flood() {
        let (files, root) = home();
        write_quickshell(&files, &bar_colours());
        write_opacity(&files, 0.78);
        write_wallpaper(&files, "/made/up/wallpaper-a.jpg");
        assert!(changed(&files), "the first complete look is news");
        assert!(!changed(&files), "asking again before anything changed floods nobody");
        assert!(!changed(&files), "and again");
        // A burst of writes, as a wallpaper picker hovering wallpapers would make, landing on the last one.
        for name in ["wallpaper-b.jpg", "wallpaper-c.jpg", "wallpaper-d.jpg"] {
            write_wallpaper(&files, &format!("/made/up/{name}"));
        }
        assert!(changed(&files), "the look is different now it has settled");
        assert!(!changed(&files), "settled on the last write, not flooded by the ones before it");
        // A half-written file in between changes nothing: the last whole look stands until a new whole one arrives.
        std::fs::write(files.state.join("opacity.json"), "{\"opaci").unwrap();
        assert!(!changed(&files), "a half-written file is not a change");
        write_opacity(&files, 0.78);
        assert!(!changed(&files), "back to the look already on file, still not a change");
        std::fs::remove_dir_all(root).unwrap();
    }
}
