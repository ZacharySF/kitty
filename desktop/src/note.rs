//! Quick notes in small windows of their own (web/src/QuickNoteWindow.svelte): the one a key of the desktop brings and puts
//! away (`--quick-note`, and the tray), and those popped out of the app. No window goes by itself: the page is asked, and goes
//! once its last words are saved. The key's window is only hidden, so it is there again without loading.
use std::{sync::atomic::Ordering, thread};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, webview::NewWindowResponse};

use crate::{local_url, open_external, Desktop, TRANSPARENT_MARKER};

/// Saves and goes; a page that does not listen yet has nothing to save.
const AWAY: &str = "if (dispatchEvent(new Event('kitty:away', { cancelable: true }))) window.close();";
/// Tells the page that its window is the key's: it asks to be hidden (`quick-note-away`) instead of closing.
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

/// The key's window, by its label: a new one each time, since a window that is gone keeps its label for a moment.
#[derive(Default)]
pub struct KeyWindow { key: Key, label: String }

/// The key: brings an empty note, or puts it away.
pub fn press(app: &AppHandle) {
    // Pressed while rika! still starts: its own start brings the note.
    let Some(state) = app.try_state::<Desktop>() else { return };
    let mut note = state.note.lock();
    match note.key.press() {
        Turn::Make => make(app, &mut note),
        // Where it is still being made, its maker shows it.
        Turn::Show => if let Some(window) = app.get_webview_window(&note.label) { show(&window) },
        Turn::Away => if let Some(window) = app.get_webview_window(&note.label) { let _ = window.eval(AWAY); },
    }
}

/// The page has saved: its window waits for the next press.
pub fn away(app: &AppHandle) {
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

fn show(window: &WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

fn label(app: &AppHandle) -> String { format!("quick-note-{}", app.state::<Desktop>().next_note.fetch_add(1, Ordering::SeqCst)) }

fn make(app: &AppHandle, note: &mut KeyWindow) {
    note.label = label(app);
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
        if state.note.lock().key == Key::Up { show(&window); }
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
    let (origin, frames) = (state.origin.clone(), state.frames.clone());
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
    goes_with_its_page(&window)?;
    Ok(window)
}

/// `window.close()` ends only the web view, and a crash only its process: an empty, see-through window would stay on top.
#[cfg(target_os = "linux")]
fn goes_with_its_page(window: &WebviewWindow) -> tauri::Result<()> {
    use gtk::prelude::WidgetExt;
    use webkit2gtk::WebViewExt;
    let (closed, broken) = (window.clone(), window.clone());
    window.with_webview(move |webview| {
        let view = webview.inner();
        view.connect_destroy(move |_| {
            let window = closed.clone();
            // Not from within the end of its own web view.
            gtk::glib::idle_add_local_once(move || { let _ = window.destroy(); });
        });
        view.connect_web_process_terminated(move |_, _| { let _ = broken.destroy(); });
    })
}
