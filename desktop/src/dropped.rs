//! Files let go on the window (Linux). WebKitGTK tells a page nothing about them, so they are read here and handed to the
//! page as a `kitty:files` event: Home takes pictures from it, Study gives it to Cram. Links, words and what the page itself
//! drags reach it as in any browser.
use std::{cell::RefCell, fs, path::{Path, PathBuf}, rc::Rc, thread};

use base64::Engine;
use gtk::prelude::*;
use serde_json::{json, Value};
use url::Url;

/// WebKit's number for a list of addresses, among the forms it takes a drag in.
const ADDRESSES: u32 = 2;
/// More than any photo takes; a larger file is left alone.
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
        view.connect_drag_drop(move |_, context, x, y, time| {
            let files = files.take();
            if files.is_empty() { return false; }
            context.drag_finish(true, false, time);
            let page = page.clone();
            thread::spawn(move || {
                let detail = json!({ "x": x, "y": y, "files": files.iter().filter_map(|path| read(path)).collect::<Vec<_>>() });
                let _ = page.eval(format!("window.dispatchEvent(new CustomEvent('kitty:files', {{ detail: {detail} }}))"));
            });
            true
        });
    })
}

fn local(address: &str) -> Option<PathBuf> {
    Url::parse(address).ok().filter(|url| url.scheme() == "file")?.to_file_path().ok()
}

fn read(path: &Path) -> Option<Value> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MOST { return None; }
    let data = base64::engine::general_purpose::STANDARD.encode(fs::read(path).ok()?);
    Some(json!({ "name": path.file_name()?.to_string_lossy(), "data": data }))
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
    fn a_file_is_handed_over_by_its_name_and_a_folder_is_not() {
        let folder = std::env::temp_dir().join(format!("kitty-dropped-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("My cat.png");
        fs::write(&file, b"\x89PNG").unwrap();
        assert_eq!(read(&file), Some(json!({ "name": "My cat.png", "data": "iVBORw==" })));
        assert_eq!(read(&folder), None);
        assert_eq!(read(&folder.join("gone.png")), None);
        fs::remove_dir_all(&folder).unwrap();
    }
}
