//! The pen (Linux). WebKitGTK hands a page the pen as a mouse: no pressure, no tilt, no eraser end, no buttons of its own.
//! What GDK knows of each move is handed over here as a `kitty:pen` event, and the page makes pointer events of it
//! (web/src/lib/ink/nativePen.ts). The mouse events still come; where the page draws it takes the pen's instead.
use std::{cell::RefCell, rc::Rc};

use gtk::{gdk::{AxisUse, DeviceToolType, Event, EventMask, EventType, InputSource, WindowState}, prelude::*};
use tauri::{plugin::{Builder, TauriPlugin}, AppHandle, Manager, Runtime};
use webkit2gtk::WebViewExt;

/// The buttons as Pointer Events count them: the tip, the button on the barrel, the one above it, the eraser end.
const TIP: u8 = 1;
const BARREL: u8 = 2;
const UPPER: u8 = 4;
const ERASER: u8 = 32;

/// So near the lower right corner of the main window (px) the pen is on its way to the sheet it brings from there.
const CORNER: f64 = 120.0;

/// For every window the app opens. `corner`: whether the pen, wherever it goes next, is over the main window's own corner,
/// and whether it just came.
pub fn every_sample<R: Runtime>(corner: fn(&AppHandle<R>, bool, bool)) -> TauriPlugin<R> {
    Builder::new("pen").on_webview_ready(move |webview| {
        let (app, main) = (webview.app_handle().clone(), webview.label() == "main");
        let _ = webview.with_webview(move |webview| watch(&webview.inner(), move |over, first| if main { corner(&app, over, first) }));
    }).build()
}

/// A window on the whole screen has the screen's corner for its own.
fn over_corner(view: &webkit2gtk::WebView, (x, y): (f64, f64)) -> bool {
    let whole = view.toplevel().and_then(|window| window.window()).is_some_and(|window| window.state().contains(WindowState::FULLSCREEN));
    whole || (x > f64::from(view.allocated_width()) - CORNER && y > f64::from(view.allocated_height()) - CORNER)
}

/// The samples the page has not been given, and whether it is still busy with the ones before them: what comes meanwhile
/// goes together, so a page that takes long to draw is handed fewer, longer lists.
#[derive(Default)]
struct Waiting { samples: Vec<String>, busy: bool, held: u8, near: bool }

fn watch(view: &webkit2gtk::WebView, corner: impl Fn(bool, bool) + 'static) {
    let waiting = Rc::new(RefCell::new(Waiting::default()));
    let near = waiting.clone();
    // A name that opens under the nib hides what is written there.
    view.connect_query_tooltip(move |view, _, _, _, _| {
        if near.borrow().near { view.stop_signal_emission_by_name("query-tooltip"); }
        false
    });
    view.connect_event(move |view, event| {
        let sample = read(event, &mut waiting.borrow_mut().held);
        if let Some(sample) = sample {
            let first = !waiting.borrow().near;
            if let Some(at) = event.coords() { corner(over_corner(view, at), first); }
            if first { until_it_leaves(view, &waiting); }
            waiting.borrow_mut().samples.push(sample);
            hand_over(view, &waiting);
        }
        gtk::glib::Propagation::Proceed
    });
}

/// GTK tells only the window around the view that the pen has left.
fn until_it_leaves(view: &webkit2gtk::WebView, waiting: &Rc<RefCell<Waiting>>) {
    let Some(window) = view.toplevel() else { return };
    waiting.borrow_mut().near = true;
    window.add_events(EventMask::PROXIMITY_OUT_MASK);
    let (view, waiting, heard) = (view.clone(), waiting.clone(), Rc::new(RefCell::new(None)));
    let once = heard.clone();
    *heard.borrow_mut() = Some(window.connect_event(move |window, event| {
        if event.event_type() == EventType::ProximityOut {
            if let Some(heard) = once.borrow_mut().take() { window.disconnect(heard); }
            {
                let mut waiting = waiting.borrow_mut();
                (waiting.near, waiting.held) = (false, 0);
                waiting.samples.push(format!("[{}]", event.time()));
            }
            hand_over(&view, &waiting);
        }
        gtk::glib::Propagation::Proceed
    }));
}

fn hand_over(view: &webkit2gtk::WebView, waiting: &Rc<RefCell<Waiting>>) {
    let samples = {
        let mut waiting = waiting.borrow_mut();
        if waiting.busy || waiting.samples.is_empty() { return; }
        waiting.busy = true;
        std::mem::take(&mut waiting.samples)
    };
    let script = format!("dispatchEvent(new CustomEvent('kitty:pen',{{detail:{{width:{},samples:[{}]}}}}))", view.allocated_width(), samples.join(","));
    let (again, waiting) = (view.clone(), waiting.clone());
    view.evaluate_javascript(&script, None, None, None::<&gtk::gio::Cancellable>, move |_| {
        waiting.borrow_mut().busy = false;
        hand_over(&again, &waiting);
    });
}

/// One sample as the page takes it: `[time, x, y, pressure, tiltX, tiltY, buttons]`, the time in ms and the tilt in degrees
/// (`[time]` alone says that the pen has left). Nothing of any other device.
fn read(event: &Event, held: &mut u8) -> Option<String> {
    let source = event.source_device()?.source();
    if !matches!(source, InputSource::Pen | InputSource::Eraser) { return None; }
    let tip = if source == InputSource::Eraser || event.device_tool().is_some_and(|tool| tool.tool_type() == DeviceToolType::Eraser) { ERASER } else { TIP };
    match event.event_type() {
        EventType::ButtonPress => *held |= button(event.button()?, tip),
        EventType::ButtonRelease => *held &= !button(event.button()?, tip),
        EventType::MotionNotify => {}
        _ => return None,
    }
    let (x, y) = event.coords()?;
    let axis = |axis| event.axis(axis).unwrap_or(0.0);
    Some(sample(event.time(), (x, y), axis(AxisUse::Pressure), (axis(AxisUse::Xtilt), axis(AxisUse::Ytilt)), *held))
}

/// GDK's numbers for the tip and the two buttons.
fn button(number: u32, tip: u8) -> u8 {
    match number { 1 => tip, 2 => BARREL, 3 => UPPER, _ => 0 }
}

/// GDK gives the tilt from -1 to 1 for -90 to 90 degrees.
fn sample(time: u32, (x, y): (f64, f64), pressure: f64, tilt: (f64, f64), buttons: u8) -> String {
    format!("[{time},{x:.3},{y:.3},{pressure:.4},{:.1},{:.1},{buttons}]", tilt.0 * 90.0, tilt.1 * 90.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sample_carries_where_how_hard_how_slanted_and_which_buttons() {
        assert_eq!(sample(7031, (708.25, 391.91015625), 0.61234, (0.2222, -0.3333), TIP | BARREL), "[7031,708.250,391.910,0.6123,20.0,-30.0,3]");
    }

    #[test]
    fn the_eraser_end_is_a_button_of_its_own_and_unknown_buttons_are_none() {
        assert_eq!([button(1, TIP), button(1, ERASER), button(2, TIP), button(3, TIP), button(8, TIP)], [1, 32, 2, 4, 0]);
    }
}
