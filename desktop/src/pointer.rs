//! Moves of the pointer (Linux). GTK keeps only the newest move, and that until its own next frame, while the page draws at
//! frames of its own: what was dragged stood still in one picture of three, and ink had corners. The page gets every move.
use gtk::prelude::*;
use tauri::{plugin::{Builder, TauriPlugin}, Runtime};

/// For every window the app opens.
pub fn every_move<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("pointer").on_webview_ready(|webview| {
        let _ = webview.with_webview(|webview| take_every_move(&webview.inner()));
    }).build()
}

fn take_every_move<W: IsA<gtk::Widget>>(view: &W) {
    fn take(view: &impl IsA<gtk::Widget>) {
        if let Some(window) = view.window() { window.set_event_compression(false); }
    }
    take(view);
    // The view gets another GDK window when it is made again.
    view.connect_realize(take);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_view_gets_every_move_also_once_it_is_made_again() {
        if gtk::init().is_err() { return; } // No display.
        let (window, view) = (gtk::Window::new(gtk::WindowType::Toplevel), gtk::EventBox::new());
        window.add(&view);
        window.realize();
        view.realize();
        take_every_move(&view);
        assert!(!view.window().unwrap().does_event_compression());
        view.unrealize();
        view.realize();
        assert!(!view.window().unwrap().does_event_compression());
    }
}
