//! The other screen as the board of a lecture hall (Linux): a second window of rika! over all of the screen the pen does not
//! write on, which shows the page that is drawn on (web/src/WallWindow.svelte). It is asked for from that page and goes with
//! it, with Escape, and when its screen is unplugged. The page is told whether there is such a screen and whether it is on.
use std::thread;

use gtk::{gdk, glib::translate::from_glib_full, glib::object::ObjectType, prelude::*};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::Desktop;

const LABEL: &str = "wall";

/// Which screen it goes on: one the pen does not write on. That is the screen built into the computer, or else the one with
/// rika!'s window.
fn other(names: &[Option<String>], with_window: usize) -> Option<usize> {
    let pens = names.iter().position(|name| name.as_deref().is_some_and(|name| ["eDP", "LVDS", "DSI"].iter().any(|own| name.starts_with(own)))).unwrap_or(with_window);
    (0..names.len()).find(|&screen| screen != pens)
}

/// What a screen is plugged in as ("eDP-1"), which the bindings leave out.
fn name(screen: &gdk::Screen, place: i32) -> Option<String> {
    // SAFETY: a live screen and a place it has; the text, if any, is given to us.
    unsafe { from_glib_full(gdk::ffi::gdk_screen_get_monitor_plug_name(screen.as_ptr(), place)) }
}

fn others_place(app: &AppHandle) -> Option<(gdk::Screen, i32)> {
    let screen = gdk::Screen::default()?;
    let display = screen.display();
    let names: Vec<Option<String>> = (0..display.n_monitors()).map(|i| name(&screen, i)).collect();
    let window = app.get_webview_window("main").and_then(|main| main.gtk_window().ok()).and_then(|main| main.window());
    let own = window.and_then(|window| display.monitor_at_window(&window));
    let with_window = (0..display.n_monitors()).find(|&i| display.monitor(i) == own).unwrap_or(0) as usize;
    other(&names, with_window).map(|place| (screen, place as i32))
}

/// From now on the page hears of screens that come and go. On the main thread.
pub fn watch(app: &AppHandle) {
    let Some(display) = gdk::Display::default() else { return };
    let added = app.clone();
    display.connect_monitor_added(move |_, _| tell(&added));
    let removed = app.clone();
    display.connect_monitor_removed(move |_, gone| {
        let on = removed.get_webview_window(LABEL).and_then(|wall| wall.gtk_window().ok()).and_then(|wall| wall.window());
        if on.is_some_and(|wall| wall.display().monitor_at_window(&wall).is_none_or(|on| on == *gone)) || others_place(&removed).is_none() { show(&removed, false); }
        tell(&removed);
    });
}

/// Tells the page what there is.
pub fn tell(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(main) = handle.get_webview_window("main") else { return };
        let detail = serde_json::json!({"there": others_place(&handle).is_some(), "on": handle.get_webview_window(LABEL).is_some()});
        let _ = main.eval(format!("window.__KITTY_WALL__={detail};dispatchEvent(new CustomEvent('kitty:wall',{{detail:{detail}}}))"));
    });
}

pub fn show(app: &AppHandle, on: bool) {
    let open = app.get_webview_window(LABEL);
    if !on {
        if let Some(wall) = open { let _ = wall.destroy(); }
        return;
    }
    if open.is_some() { return; }
    let app = app.clone();
    // Window creation from event callbacks must not block the main loop.
    thread::spawn(move || {
        let state = app.state::<Desktop>();
        let mut url = state.origin.clone();
        url.set_fragment(Some(LABEL));
        let (origin, frames) = (state.origin.clone(), state.frames.clone());
        let built = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(url)).title("rika! on the other screen")
            .visible(false).decorations(false)
            .initialization_script(state.window_script.as_str())
            .devtools(cfg!(debug_assertions))
            .data_directory(state.root.join(".private/webview"))
            .on_navigation(move |url| crate::local_url(url, &origin, &frames.lock()))
            .build();
        let Ok(wall) = built else { return tell(&app) };
        let left = app.clone();
        wall.on_window_event(move |event| if let WindowEvent::Destroyed = event { tell(&left); });
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let (Some((screen, place)), Ok(window)) = (others_place(&handle), wall.gtk_window()) else { let _ = wall.destroy(); return };
            window.fullscreen_on_monitor(&screen, place);
            let _ = wall.show();
            tell(&handle);
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_goes_on_the_screen_the_pen_does_not_write_on() {
        let names = |names: &[&str]| names.iter().map(|name| (!name.is_empty()).then(|| (*name).to_owned())).collect::<Vec<_>>();
        assert_eq!(other(&names(&["eDP-1", "HDMI-A-1"]), 1), Some(1));
        assert_eq!(other(&names(&["HDMI-A-1", "eDP-1"]), 0), Some(0));
        assert_eq!(other(&names(&["", ""]), 1), Some(0));
        assert_eq!(other(&names(&["eDP-1"]), 0), None);
        assert_eq!(other(&[], 0), None);
    }
}
