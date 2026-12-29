//! A picture of what the window shows (Linux), asked for by the page (`/api/desktop/command` "sight") and handed back to it
//! as a `kitty:sight` event: a note from the corner of the window keeps what was open under it
//! (web/src/lib/ink/CornerSheet.svelte). A page has no way to make one itself, and no other window is ever in it.
use std::thread;

use base64::Engine;
use gtk::cairo::{Context, Format, ImageSurface};
use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};

pub fn hand_over(window: &tauri::WebviewWindow) {
    let page = window.clone();
    let _ = window.with_webview(move |webview| {
        webview.inner().snapshot(SnapshotRegion::Visible, SnapshotOptions::NONE, None::<&gtk::gio::Cancellable>, move |surface| {
            let Some((width, height, row, pixels)) = surface.ok().and_then(|surface| ImageSurface::try_from(surface).ok()).and_then(on_black) else { return };
            // Packing it takes longer than a picture on the screen lasts.
            thread::spawn(move || {
                let Some(picture) = packed(width, height, row, &pixels) else { return };
                let data = base64::engine::general_purpose::STANDARD.encode(picture);
                let _ = page.eval(format!("window.dispatchEvent(new CustomEvent('kitty:sight', {{ detail: {{ data: '{data}' }} }}))"));
            });
        });
    });
}

type Pixels = (u32, u32, usize, Vec<u8>);

/// The window is see-through at its rims: there it is black.
fn on_black(from: ImageSurface) -> Option<Pixels> {
    let (width, height) = (from.width(), from.height());
    let mut whole = ImageSurface::create(Format::Rgb24, width, height).ok()?;
    {
        let context = Context::new(&whole).ok()?;
        from.set_device_scale(1.0, 1.0);
        context.set_source_surface(&from, 0.0, 0.0).ok()?;
        context.paint().ok()?;
    }
    whole.flush();
    let (row, pixels) = (whole.stride() as usize, whole.data().ok()?.to_vec());
    Some((width as u32, height as u32, row, pixels))
}

/// Cairo's pixels (blue, green, red, nothing) as a PNG.
fn packed(width: u32, height: u32, row: usize, pixels: &[u8]) -> Option<Vec<u8>> {
    let colours: Vec<u8> = pixels.chunks(row).flat_map(|line| line[..width as usize * 4].chunks(4).flat_map(|at| [at[2], at[1], at[0]])).collect();
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_compression(png::Compression::Fast);
    encoder.write_header().ok()?.write_image_data(&colours).ok()?;
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_has_its_colours_and_black_where_the_window_is_see_through() {
        let from = ImageSurface::create(Format::ARgb32, 3, 2).unwrap();
        let context = Context::new(&from).unwrap();
        context.set_source_rgb(1.0, 0.5, 0.0);
        context.rectangle(1.0, 0.0, 1.0, 1.0);
        context.fill().unwrap();
        drop(context);
        let (width, height, row, pixels) = on_black(from).unwrap();
        let picture = packed(width, height, row, &pixels).unwrap();
        let mut reader = png::Decoder::new(std::io::Cursor::new(picture)).read_info().unwrap();
        let mut shown = vec![0; reader.output_buffer_size().unwrap()];
        reader.next_frame(&mut shown).unwrap();
        assert_eq!((width, height, &shown[..6]), (3, 2, &[0, 0, 0, 255, 128, 0][..]));
    }
}
