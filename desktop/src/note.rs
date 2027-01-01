//! Quick notes in small windows of their own (web/src/QuickNoteWindow.svelte): the one a key of the desktop brings and puts
//! away (`--quick-note`, and the tray), and those popped out of the app. No window goes by itself: the page is asked, and goes
//! once its last words are saved. The key's window is only hidden, so it is there again without loading.
use std::{sync::atomic::Ordering, thread};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, webview::NewWindowResponse};

use crate::{local_url, open_external, Desktop, TRANSPARENT_MARKER};

/// Saves and goes; a page that does not listen yet has nothing to save.
const AWAY: &str = "if (dispatchEvent(new Event('kitty:away', { cancelable: true }))) window.close();";
/// Where the key's page goes when it can be written in, and when its words are saved: nowhere, its window is shown and hidden.
/// It has no other way to say so without the worker, which starts seconds after the first note is there.
const READY: &str = "/quick-note-ready";
const HIDE: &str = "/quick-note-away";
/// Tells the page that its window is the key's: it asks to be hidden instead of closing.
const STAYS: &str = "document.documentElement.dataset.stays = '';";

/// Where the key's window is.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum Key {
    #[default]
    None,
    Waits,
    Up,
}

/// What a press of the key does.
#[derive(Debug, PartialEq, Eq)]
pub enum Turn { Make, Show, Away }

impl Key {
    pub fn press(&mut self) -> Turn {
        match std::mem::replace(self, Self::Up) {
            Self::None => Turn::Make,
            Self::Waits => Turn::Show,
            Self::Up => Turn::Away,
        }
    }
}

/// The key's window, by its label: a new one each time, since a window that is gone keeps its label for a moment. `written`:
/// its page can be written in; before that it is not shown, or his first words would be lost.
#[derive(Default)]
pub struct KeyWindow { key: Key, label: String, written: bool }

/// The key: brings an empty note, or puts it away.
pub fn press(app: &AppHandle) {
    // Pressed while rika! still starts: its own start brings the note.
    let Some(state) = app.try_state::<Desktop>() else { return };
    let mut note = state.note.lock();
    match note.key.press() {
        Turn::Make => make(app, &mut note),
        Turn::Show => show(app, &note),
        Turn::Away => if let Some(window) = app.get_webview_window(&note.label) { let _ = window.eval(AWAY); },
    }
}

/// The page has saved: its window waits for the next press.
fn away(app: &AppHandle) {
    let state = app.state::<Desktop>();
    let mut note = state.note.lock();
    if note.key != Key::Up { return; }
    note.key = Key::Waits;
    if let Some(window) = app.get_webview_window(&note.label) { let _ = window.hide(); }
}

/// Has a window wait for the key, where there is none.
pub fn ready(app: &AppHandle) {
    let state = app.state::<Desktop>();
    let mut note = state.note.lock();
    if note.key != Key::None { return; }
    note.key = Key::Waits;
    make(app, &mut note);
}

/// The page is there: from now on its window can be shown, and is where the key was pressed meanwhile.
fn written(app: &AppHandle) {
    let state = app.state::<Desktop>();
    let mut note = state.note.lock();
    note.written = true;
    if note.key == Key::Up { show(app, &note); }
}

fn show(app: &AppHandle, note: &KeyWindow) {
    if !note.written { return; }
    if let Some(window) = app.get_webview_window(&note.label) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn label(app: &AppHandle) -> String { format!("quick-note-{}", app.state::<Desktop>().next_note.fetch_add(1, Ordering::SeqCst)) }

fn make(app: &AppHandle, note: &mut KeyWindow) {
    note.label = label(app);
    note.written = false;
    let (app, label) = (app.clone(), note.label.clone());
    // Window creation from event/menu callbacks must not block the main loop.
    thread::spawn(move || {
        let state = app.state::<Desktop>();
        let Ok(window) = build(&app, &label, "quick-note", true) else {
            state.note.lock().key = Key::None;
            return;
        };
        let left = app.clone();
        // Its page broke: the next press makes another.
        window.on_window_event(move |event| if let WindowEvent::Destroyed = event { left.state::<Desktop>().note.lock().key = Key::None; });
    });
}

/// A window for a note popped out of the app.
pub fn open(app: &AppHandle, fragment: String) {
    let app = app.clone();
    thread::spawn(move || { let _ = build(&app, &label(&app), &fragment, false); });
}

/// A small transparent, undecorated, always-on-top note window; the key's (`keys`) starts out of sight. Same private
/// webview profile and navigation guard as the main window; never IPC.
fn build(app: &AppHandle, label: &str, fragment: &str, keys: bool) -> tauri::Result<WebviewWindow> {
    let state = app.state::<Desktop>();
    let mut url = state.origin.clone();
    url.set_fragment(Some(fragment));
    let (origin, frames, shell) = (state.origin.clone(), state.frames.clone(), app.clone());
    let (width, height) = if keys { (420.0, 560.0) } else { (380.0, 460.0) };
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title("rika! quick note").inner_size(width, height).min_inner_size(260.0, 220.0)
        .visible(!keys)
        .transparent(true).decorations(false).always_on_top(true)
        .initialization_script(TRANSPARENT_MARKER)
        .initialization_script(if keys { STAYS } else { "" })
        .initialization_script(state.window_script.as_str())
        .devtools(cfg!(debug_assertions))
        .data_directory(state.root.join(".private/webview"))
        .on_navigation(move |url| {
            if keys && url.origin() == origin.origin() {
                match url.path() {
                    READY => { written(&shell); return false; }
                    HIDE => { away(&shell); return false; }
                    _ => {}
                }
            }
            if local_url(url, &origin, &frames.lock()) { true } else { open_external(url); false }
        })
        .on_new_window(|url, _features| {
            open_external(&url);
            NewWindowResponse::Deny
        }).build()?;
    let page = window.clone();
    window.on_window_event(move |event| if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = page.eval(AWAY);
    });
    #[cfg(target_os = "linux")]
    follow(&window)?;
    Ok(window)
}

/// `window.close()` ends only the web view, and a crash only its process: an empty, see-through window would stay on top.
/// And WebKitGTK never tells a page that the pointer left the window (`kitty:left`).
#[cfg(target_os = "linux")]
fn follow(window: &WebviewWindow) -> tauri::Result<()> {
    use gtk::{gdk::CrossingMode, glib::Propagation, prelude::WidgetExt};
    use webkit2gtk::WebViewExt;
    let (closed, broken, page) = (window.clone(), window.clone(), window.clone());
    window.with_webview(move |webview| {
        let view = webview.inner();
        view.connect_destroy(move |_| {
            let window = closed.clone();
            // Not from within the end of its own web view.
            gtk::glib::idle_add_local_once(move || { let _ = window.destroy(); });
        });
        view.connect_web_process_terminated(move |_, _| { let _ = broken.destroy(); });
        view.connect_leave_notify_event(move |_, event| {
            if event.mode() == CrossingMode::Normal { let _ = page.eval("dispatchEvent(new Event('kitty:left'));"); }
            Propagation::Proceed
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_makes_once_then_puts_away_until_its_window_is_let_go() {
        let mut key = Key::default();
        assert_eq!(key.press(), Turn::Make, "nothing was there: a window is made");
        assert_eq!(key.press(), Turn::Away, "it is already up: put it away");
        assert_eq!(key.press(), Turn::Away, "still up: its window has not been destroyed yet");
    }
    #[test]
    fn a_window_waiting_out_of_sight_is_shown_at_once() {
        // `away()` puts a window here once the page's save has come back; a unit test stays clear of the AppHandle it needs.
        let mut key = Key::Waits;
        assert_eq!(key.press(), Turn::Show, "preloaded out of sight: show it without delay, not made again");
        assert_eq!(key.press(), Turn::Away, "now up: put it away");
    }
}
