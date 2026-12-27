//! Files let go on the window, and files copied in a file manager and pasted (Linux). WebKitGTK tells a page nothing about
//! them, so they are read here and handed to the page as a `kitty:files` event: Rika's field and Home take pictures from it,
//! Study gives what is dropped to Cram. Links, words and what the page itself drags or copies reach it as in any browser.
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc, thread};

use base64::Engine;
use gtk::{gdk, glib, prelude::*};
use serde_json::{json, Value};
use url::Url;

/// WebKit's number for a list of addresses, among the forms it takes a drag in.
const ADDRESSES: u32 = 2;
/// More than any photo takes; of a larger file the page learns only the name.
const MOST: u64 = 64 * 1024 * 1024;

pub fn watch(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let page = window.clone();
    window.with_webview(move |webview| {
        let view = webview.inner();
        let files = Rc::new(RefCell::new(Vec::<PathBuf>::new()));
        let coming = files.clone();
        view.connect_drag_data_received(move |_, _, _, _, data, form, _| {
            if form == ADDRESSES { *coming.borrow_mut() = data.uris().iter().filter_map(|address| local(address)).collect(); }
        });
        let leaving = files.clone();
        // GTK reports a drag as leaving just before it is let go: it is forgotten only after that.
        view.connect_drag_leave(move |_, _, _| {
            let leaving = leaving.clone();
            gtk::glib::idle_add_local_once(move || leaving.borrow_mut().clear());
        });
        let pasting = page.clone();
        view.connect_drag_drop(move |_, context, x, y, time| {
            let files = files.take();
            if files.is_empty() { return false; }
            context.drag_finish(true, false, time);
            hand(&page, files, json!({ "x": x, "y": y }));
            true
        });
        view.connect_key_press_event(move |_, key| {
            if pastes(key.keyval(), key.state()) {
                let page = pasting.clone();
                gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD).request_uris(move |_, addresses| {
                    let files: Vec<PathBuf> = addresses.iter().filter_map(|address| local(address)).collect();
                    if !files.is_empty() { hand(&page, files, json!({ "pasted": true })); }
                });
            }
            glib::Propagation::Proceed
        });
    })
}

/// Ctrl V or Shift Insert, whatever lock is on; with a further key it is another chord.
fn pastes(key: gdk::keys::Key, held: gdk::ModifierType) -> bool {
    use gdk::{keys::constants, ModifierType as M};
    let held = held & (M::CONTROL_MASK | M::SHIFT_MASK | M::MOD1_MASK | M::SUPER_MASK);
    (held == M::CONTROL_MASK && matches!(key, constants::v | constants::V)) || (held == M::SHIFT_MASK && matches!(key, constants::Insert | constants::KP_Insert))
}

/// Reads the files and gives them to the page, with what `detail` says of how they came.
fn hand(page: &tauri::WebviewWindow, files: Vec<PathBuf>, mut detail: Value) {
    let page = page.clone();
    thread::spawn(move || {
        let (given, large) = read(&files);
        detail["files"] = given.into();
        detail["large"] = large.into();
        let _ = page.eval(format!("window.dispatchEvent(new CustomEvent('kitty:files', {{ detail: {detail} }}))"));
    });
}

fn local(address: &str) -> Option<PathBuf> {
    Url::parse(address).ok().filter(|url| url.scheme() == "file")?.to_file_path().ok()
}

/// The files as the page takes them, and the names of those larger than `MOST`. Folders and what is gone are left out.
fn read(paths: &[PathBuf]) -> (Vec<Value>, Vec<String>) {
    let (mut given, mut large) = (Vec::new(), Vec::new());
    for path in paths {
        let (Some(name), Ok(meta)) = (path.file_name(), fs::metadata(path)) else { continue };
        let name = name.to_string_lossy().into_owned();
        if !meta.is_file() { continue; }
        if meta.len() > MOST {
            large.push(name);
        } else if let Ok(data) = fs::read(path) {
            given.push(json!({ "name": name, "data": base64::engine::general_purpose::STANDARD.encode(data) }));
        }
    }
    (given, large)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_files_of_this_computer_are_taken() {
        assert_eq!(local("file:///home/me/My%20photo.png"), Some(PathBuf::from("/home/me/My photo.png")));
        for other in ["https://example.com/cat.png", "http://127.0.0.1:43721/#calendar", "file://server/share/cat.png", "cat.png", ""] {
            assert_eq!(local(other), None, "{other}");
        }
    }

    #[test]
    fn only_a_paste_reads_what_was_copied() {
        use gdk::{keys::constants::{c, v, Insert, V}, ModifierType as M};
        assert!(pastes(v, M::CONTROL_MASK) && pastes(V, M::CONTROL_MASK | M::LOCK_MASK) && pastes(Insert, M::SHIFT_MASK | M::MOD2_MASK));
        assert!(!pastes(v, M::empty()) && !pastes(c, M::CONTROL_MASK) && !pastes(V, M::CONTROL_MASK | M::SHIFT_MASK) && !pastes(Insert, M::empty()));
    }

    #[test]
    fn a_file_is_handed_over_a_large_one_named_and_a_folder_left() {
        let folder = std::env::temp_dir().join(format!("kitty-dropped-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let (file, book) = (folder.join("My cat.png"), folder.join("Scanned book.pdf"));
        fs::write(&file, b"\x89PNG").unwrap();
        fs::File::create(&book).unwrap().set_len(MOST + 1).unwrap();
        let read = read(&[folder.clone(), file, folder.join("gone.png"), book]);
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(read, (vec![json!({ "name": "My cat.png", "data": "iVBORw==" })], vec!["Scanned book.pdf".to_owned()]));
    }
}
