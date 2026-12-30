//! What becomes of the ink: from the first stroke on it lies in `.private/sheet/<when>/`, so it outlives a crash, and at the
//! end it is a page in Notes. A folder goes only once rika!'s server has the page; what is still there is handed over at the
//! next start. All of it on one thread of its own, so the pen never waits for a disk.
use std::{
    fs,
    io::{self, Read, Write},
    net::TcpStream,
    os::unix::net::UnixStream,
    path::{Path, PathBuf},
    sync::mpsc::{channel, Sender},
    thread,
    time::Duration,
};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use url::Url;

use super::ink::{Sample, Stroke, COLOR, WIDTH};

/// The most a picture in Notes may take (server/src/notes/files.rs).
const MOST: usize = 8 * 1024 * 1024;

/// The screen as it was: its own pixels (0xRRGGBB, whatever is above them), row by row.
pub struct Picture { pub pixels: Vec<u32>, pub wide: usize }

pub enum Kept {
    /// The first stroke began, then (ms since 1970), on this screen of this size.
    Began { at: u64, output: String, size: (u32, u32) },
    Picture(Picture),
    /// All there is on the sheet now; nothing takes its folder away.
    Ink(Vec<Value>),
    /// He is done, or it lay away for long.
    Page,
}

/// Where rika!'s own server is, and what it knows its own windows by.
pub struct Server { pub origin: Url, pub secret: String }

/// A finished stroke as Notes keeps one (web/src/lib/notesCanvas.ts, `inkElement`).
pub fn element(stroke: &Stroke, at: u64) -> Value {
    let first = stroke.samples[0];
    let round = |value: f32| (value * 100.0).round() / 100.0;
    let (mut left, mut top, mut right, mut bottom) = (first.x, first.y, first.x, first.y);
    for sample in &stroke.samples { left = left.min(sample.x); top = top.min(sample.y); right = right.max(sample.x); bottom = bottom.max(sample.y); }
    let short = |value: f32| (f64::from(value) * 1000.0).round() / 1000.0;
    let (w, h, x, y) = (short(right - left), short(bottom - top), round(left), round(top));
    json!({"id": format!("sheet-{at}"), "kind": "pen", "nib": "even", "layer": "default", "x": short(x), "y": short(y), "w": w, "h": h,
           "color": format!("#{COLOR:06x}"), "fill": "none", "width": WIDTH, "at": at, "ink": pack(&stroke.samples, x, y)})
}

/// The samples as one short text (web/src/lib/ink/samples.ts, `pack`), counted from `left` and `top`, a hundred steps a pixel.
fn pack(samples: &[Sample], left: f32, top: f32) -> String {
    const SCALE: f64 = 100.0;
    fn write(bytes: &mut Vec<u8>, mut value: u64) {
        while value > 127 { bytes.push((value & 127) as u8 | 128); value >>= 7; }
        bytes.push(value as u8);
    }
    let mut bytes = vec![1u8];
    write(&mut bytes, SCALE as u64);
    write(&mut bytes, samples.len() as u64);
    // What it is, steps a unit, whether the change of the change is written, and whether runs of nothing are counted.
    type Row = (fn(&Sample) -> f32, f64, bool, bool);
    let rows: [Row; 6] = [(|s| s.x, SCALE, true, false), (|s| s.y, SCALE, true, false), (|s| s.pressure, 1023.0, false, true),
                          (|s| s.tilt.0, 1.0, false, true), (|s| s.tilt.1, 1.0, false, true), (|s| s.time, 1.0, true, true)];
    for (i, (of, steps, second, runs)) in rows.into_iter().enumerate() {
        let from = [left, top].get(i).copied().unwrap_or(0.0);
        let (mut last, mut change, mut zeros) = (0i64, 0i64, 0u64);
        for sample in samples {
            let value = (f64::from(of(sample) - from) * steps + 0.5).floor() as i64;
            let step = value - last;
            let d = if second { step - change } else { step };
            (last, change) = (value, step);
            if runs && d == 0 { zeros += 1; continue; }
            if zeros > 0 { bytes.push(0); write(&mut bytes, zeros - 1); zeros = 0; }
            write(&mut bytes, if d < 0 { d.unsigned_abs() * 2 - 1 } else { d as u64 * 2 });
        }
        if zeros > 0 { bytes.push(0); write(&mut bytes, zeros - 1); }
    }
    STANDARD.encode(bytes)
}

/// Starts the thread; what an earlier run left becomes pages first.
pub fn start(folder: PathBuf, server: Server) -> Sender<Kept> {
    let (send, receive) = channel();
    thread::spawn(move || {
        hand_over(&folder, &server);
        let (mut own, mut page) = (None::<PathBuf>, Value::Null);
        for kept in receive {
            match kept {
                Kept::Began { at, output, size } => {
                    let title = title_on(&output).unwrap_or_default();
                    page = json!({"title": title, "at": at, "width": size.0, "height": size.1, "strokes": []});
                    own = Some(folder.join(at.to_string()));
                }
                Kept::Picture(picture) => if let Some(own) = &own {
                    let _ = make(own).and_then(|()| write(&own.join("screen.png"), &png(&picture)?));
                },
                Kept::Ink(strokes) => if let Some(own) = &own {
                    if strokes.is_empty() { let _ = fs::remove_dir_all(own); continue; }
                    page["strokes"] = strokes.into();
                    let _ = make(own).and_then(|()| write(&own.join("page.json"), page.to_string().as_bytes()));
                },
                Kept::Page => { own = None; hand_over(&folder, &server); }
            }
        }
    });
    send
}

fn make(folder: &Path) -> io::Result<()> { fs::create_dir_all(folder) }

/// Whole or not at all.
fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let part = path.with_extension("part");
    fs::write(&part, bytes)?;
    fs::rename(&part, path)
}

/// Every sheet that lies there becomes a page; what the server does not take now stays for the next time.
fn hand_over(folder: &Path, server: &Server) {
    let mut sheets: Vec<PathBuf> = fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path()).collect();
    sheets.sort();
    for sheet in sheets {
        let Ok(text) = fs::read(sheet.join("page.json")) else { let _ = fs::remove_dir_all(&sheet); continue };
        let Ok(mut page) = serde_json::from_slice::<Value>(&text) else { continue };
        page["picture"] = fs::read(sheet.join("screen.png")).map_or(Value::Null, |bytes| STANDARD.encode(bytes).into());
        if post(server, &page.to_string()).is_ok_and(|status| status == 200) { let _ = fs::remove_dir_all(&sheet); }
    }
}

/// One request to the server on this computer; the status it answers with.
fn post(server: &Server, body: &str) -> io::Result<u16> {
    let (host, port) = (server.origin.host_str().unwrap_or("127.0.0.1"), server.origin.port().unwrap_or(80));
    let mut stream = TcpStream::connect((host, port))?;
    stream.set_read_timeout(Some(Duration::from_secs(60)))?;
    let origin = server.origin.origin().ascii_serialization();
    write!(stream, "POST /api/notes/sheet HTTP/1.1\r\nHost: {host}:{port}\r\nOrigin: {origin}\r\nX-Kitty-Request: 1\r\nX-Kitty-Secret: {}\r\nContent-Type: application/json\r\n\
                    Content-Length: {}\r\nConnection: close\r\n\r\n", server.secret, body.len())?;
    stream.write_all(body.as_bytes())?;
    let mut head = [0u8; 12];
    stream.read_exact(&mut head)?;
    std::str::from_utf8(&head[9..]).ok().and_then(|status| status.parse().ok()).ok_or_else(|| io::ErrorKind::InvalidData.into())
}

fn png(picture: &Picture) -> io::Result<Vec<u8>> {
    let high = picture.pixels.len() / picture.wide;
    let bytes = encoded(picture.wide, high, picture.pixels.iter().copied())?;
    if bytes.len() <= MOST { return Ok(bytes); }
    // A film in all its grain: half as fine each way.
    let (wide, high) = (picture.wide / 2, high / 2);
    let at = |x: usize, y: usize| picture.pixels[y * picture.wide + x];
    encoded(wide, high, (0..wide * high).map(|i| {
        let (x, y) = (i % wide * 2, i / wide * 2);
        [16, 8, 0].iter().fold(0, |all, shift| all | ([at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)].iter().map(|p| p >> shift & 255).sum::<u32>() / 4) << shift)
    }))
}
fn encoded(wide: usize, high: usize, pixels: impl Iterator<Item = u32>) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, wide as u32, high as u32);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header()?;
    let mut stream = writer.stream_writer()?;
    let mut row = Vec::with_capacity(wide * 3);
    for pixel in pixels {
        row.extend_from_slice(&pixel.to_be_bytes()[1..]);
        if row.len() == wide * 3 { stream.write_all(&row)?; row.clear(); }
    }
    stream.finish()?;
    drop(writer);
    Ok(bytes)
}

/// The title of the window on a screen, as niri tells it. Another compositor has no such question, and the page the name of its time.
fn title_on(output: &str) -> Option<String> {
    let path = std::env::var_os("NIRI_SOCKET")?;
    let ask = |what: &str| -> Option<Value> {
        let mut socket = UnixStream::connect(&path).ok()?;
        socket.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
        writeln!(socket, "\"{what}\"").ok()?;
        socket.shutdown(std::net::Shutdown::Write).ok()?;
        let mut answer = String::new();
        socket.read_to_string(&mut answer).ok()?;
        Some(serde_json::from_str::<Value>(&answer).ok()?["Ok"][what].take())
    };
    title_among(&ask("Workspaces")?, &ask("Windows")?, output)
}
fn title_among(workspaces: &Value, windows: &Value, output: &str) -> Option<String> {
    let shown = workspaces.as_array()?.iter().find(|space| space["output"] == output && space["is_active"] == true)?;
    let window = windows.as_array()?.iter().find(|window| window["id"] == shown["active_window_id"])?;
    window["title"].as_str().map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn a_stroke_is_packed_as_notes_packs_its_own() {
        // `pack` of web/src/lib/ink/samples.ts of the same samples.
        let samples: Vec<Sample> = (0..9).map(|i| { let i = i as f32; Sample { x: i * 1.5, y: 20.0 - i * 0.75, pressure: (0.25 * i).min(0.75), tilt: (if i > 5.0 { 12.0 } else { 0.0 }, -30.0), time: i * 7.5 } }).collect();
        assert_eq!(pack(&samples, 0.0, 0.0), "AWQJAKwCAAAAAAAAAKAftSAAAAAAAAAAAACABIAE/gMABAAFGAABOwAHAAAQAQIBAgECAQ==");
    }

    #[test]
    fn a_stroke_knows_where_it_is_when_it_was_written_and_with_what() {
        let mut stroke = Stroke::new(Sample { x: 310.5, y: 220.0, pressure: 0.4, ..Default::default() });
        stroke.push(Sample { x: 300.0, y: 260.25, pressure: 0.6, tilt: (20.0, -10.0), time: 8.0 });
        let element = element(&stroke, 1_798_000_000_123);
        for (key, value) in [("x", json!(300.0)), ("y", json!(220.0)), ("w", json!(10.5)), ("h", json!(40.25)), ("color", json!("#ff6b5e")), ("nib", json!("even")), ("at", json!(1_798_000_000_123u64))] {
            assert_eq!(element[key], value, "{key}");
        }
    }

    #[test]
    fn the_page_is_named_after_the_window_on_the_pens_screen() {
        // As niri 26.04 answers, shortened.
        let spaces = json!([{"id": 1, "output": "HDMI-A-1", "is_active": true, "is_focused": true, "active_window_id": 7},
                            {"id": 2, "output": "eDP-1", "is_active": false, "is_focused": false, "active_window_id": 8},
                            {"id": 3, "output": "eDP-1", "is_active": true, "is_focused": false, "active_window_id": 9}]);
        let windows = json!([{"id": 7, "title": "mail"}, {"id": 8, "title": "terminal"}, {"id": 9, "title": "Lecture 4.pdf"}]);
        assert_eq!(title_among(&spaces, &windows, "eDP-1").as_deref(), Some("Lecture 4.pdf"));
        assert_eq!(title_among(&spaces, &windows, "DP-3"), None);
    }

    fn wait(until: impl Fn() -> bool) { for _ in 0..500 { if until() { return; } thread::sleep(Duration::from_millis(10)); } panic!("nothing came"); }

    #[test]
    fn ink_outlives_the_app_and_goes_once_it_is_a_page() {
        let folder = std::env::temp_dir().join(format!("rika-sheet-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        let taken = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = Url::parse(&format!("http://{}", taken.local_addr().unwrap())).unwrap();
        let server = |origin: &Url| Server { origin: origin.clone(), secret: "0123".into() };
        let refuses = Url::parse("http://127.0.0.1:9").unwrap();
        let stroke = || element(&Stroke::new(Sample { x: 5.0, y: 5.0, pressure: 0.5, ..Default::default() }), 1_798_000_000_000);

        let keep = start(folder.clone(), server(&refuses));
        let own = folder.join("1798000000000");
        keep.send(Kept::Began { at: 1_798_000_000_000, output: "eDP-1".into(), size: (1536, 960) }).unwrap();
        keep.send(Kept::Picture(Picture { pixels: vec![0x0012_3456; 40 * 20], wide: 40 })).unwrap();
        keep.send(Kept::Ink(vec![stroke()])).unwrap();
        wait(|| own.join("page.json").exists());
        assert!(own.join("screen.png").exists());
        // Rubbed out again there is nothing to keep, not even the picture.
        keep.send(Kept::Ink(vec![])).unwrap();
        wait(|| !own.exists());
        keep.send(Kept::Picture(Picture { pixels: vec![0x0012_3456; 40 * 20], wide: 40 })).unwrap();
        keep.send(Kept::Ink(vec![stroke()])).unwrap();
        keep.send(Kept::Page).unwrap();
        drop(keep);
        wait(|| own.join("page.json").exists());

        // No server took it; the next start finds one that does.
        let answers = thread::spawn(move || {
            let (mut stream, _) = taken.accept().unwrap();
            let (mut text, mut bytes) = (Vec::new(), [0u8; 4096]);
            loop {
                let size = stream.read(&mut bytes).unwrap();
                text.extend_from_slice(&bytes[..size]);
                let all = String::from_utf8_lossy(&text);
                if let Some((head, body)) = all.split_once("\r\n\r\n") {
                    let long: usize = head.lines().find_map(|line| line.strip_prefix("Content-Length: ")).unwrap().parse().unwrap();
                    if body.len() >= long { stream.write_all(b"HTTP/1.1 200 OK\r\n\r\n{}").unwrap(); return (head.to_owned(), body.to_owned()); }
                }
            }
        });
        let _keep = start(folder.clone(), server(&origin));
        let (head, body) = answers.join().unwrap();
        assert!(head.starts_with("POST /api/notes/sheet "));
        // What rika-server asks of every write (server/src/front.rs).
        for line in ["X-Kitty-Secret: 0123", "X-Kitty-Request: 1", "Content-Type: application/json"] { assert!(head.lines().any(|own| own == line), "{line}"); }
        let page: Value = serde_json::from_str(&body).unwrap();
        assert_eq!((page["at"].as_u64(), page["strokes"].as_array().unwrap().len()), (Some(1_798_000_000_000), 1));
        let picture = STANDARD.decode(page["picture"].as_str().unwrap()).unwrap();
        let mut reader = png::Decoder::new(io::Cursor::new(picture)).read_info().unwrap();
        let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
        reader.next_frame(&mut pixels).unwrap();
        assert_eq!((pixels.len(), &pixels[..3]), (40 * 20 * 3, &[0x12, 0x34, 0x56][..]));
        wait(|| !own.exists());
        fs::remove_dir_all(&folder).unwrap();
    }
}
