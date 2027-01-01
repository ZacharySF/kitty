//! The covers six themes wear. They are not rika!'s to give away, so they are in no repository and in no download: the
//! first time such a theme is turned on, this computer fetches its cover from Apple Music's own picture server, once, and
//! keeps it in the workspace's private data (`data/looks/`). A page cuts and colours everything from that file. Beside it is
//! a small one, for the sleeve it has among the other themes: that one is fetched when the sleeves are first looked at.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use serde_json::Value;

use crate::front::{refuse, Refusal};

/// The themes with a cover, and its album's number at Apple Music.
const ALBUMS: [(&str, &str); 6] = [
    ("speed", "6826384553"), ("c", "6811154278"), ("red", "1546163603"), ("pretti", "1802238546"), ("bloodluxe", "1882124562"), ("halfblood", "1870439849"),
];
const CATALOGUE: &str = "https://itunes.apple.com";
/// Pictures come from `is1-ssl.mzstatic.com` and its siblings.
const PICTURES: &str = ".mzstatic.com";
/// The two sizes that are kept, in px: for the whole window and for a sleeve.
#[derive(Clone, Copy, PartialEq)]
pub enum Size { Whole = 3000, Sleeve = 600 }
const LARGEST: usize = 12 * 1024 * 1024;

static FOLDER: OnceLock<PathBuf> = OnceLock::new();
/// One fetch at a time: two windows that turn a theme on together ask once.
static FETCHING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub fn start(workspace: &Path) {
    let _ = FOLDER.set(workspace.join("data/looks"));
}

fn album(theme: &str) -> Result<&'static str, Refusal> {
    ALBUMS.iter().find(|(id, _)| *id == theme).map(|(_, album)| *album).ok_or_else(|| refuse(400, "Expected a theme with a cover"))
}

fn name(theme: &str, size: Size) -> String {
    format!("{}-{theme}.jpg", if size == Size::Whole { "cover" } else { "sleeve" })
}
fn file(theme: &str, size: Size) -> PathBuf {
    FOLDER.get().expect("started with the server").join(name(theme, size))
}

pub fn kept(theme: &str, size: Size) -> Result<Vec<u8>, Refusal> {
    album(theme)?;
    std::fs::read(file(theme, size)).map_err(|_| refuse(404, "This cover has not been fetched yet"))
}

/// Fetches the theme's cover unless it is here.
pub async fn keep(theme: &str, size: Size) -> Result<(), Refusal> {
    let album = album(theme)?;
    let _one = FETCHING.lock().await;
    if file(theme, size).is_file() {
        return Ok(());
    }
    // Test-only: a made-up catalogue on this computer. Whoever can set the server's environment can replace the server itself.
    let stand_in = std::env::var("KITTY_COVERS_URL").ok().filter(|url| url.starts_with("http://127.0.0.1:"));
    let data = fetch(album, size, stand_in.as_deref()).await.map_err(|why| refuse(502, why))?;
    let name = name(theme, size);
    tokio::task::spawn_blocking(move || {
        let folder = FOLDER.get().expect("started with the server");
        std::fs::create_dir_all(folder)?;
        crate::packs::write_atomic(folder, &name, &data)
    }).await.ok().and_then(Result::ok).ok_or_else(|| refuse(500, "rika! could not write the cover to disk"))
}

async fn fetch(album: &str, size: Size, stand_in: Option<&str>) -> Result<Vec<u8>, String> {
    let offline = |_| "The cover could not be fetched: Apple Music cannot be reached".to_owned();
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .user_agent(concat!("rika-server/", env!("CARGO_PKG_VERSION")))
        .https_only(stand_in.is_none())
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .build().map_err(offline)?;
    let host = stand_in.unwrap_or(CATALOGUE);
    let answer = receive(&client, &format!("{host}/lookup?id={album}"), 1 << 20).await?;
    let small = serde_json::from_slice::<Value>(&answer).ok()
        .and_then(|answer| answer.get("results")?.get(0)?.get("artworkUrl100")?.as_str().map(str::to_owned))
        .ok_or("Apple Music does not name this cover any more")?;
    let picture = receive(&client, &address(&small, size, stand_in).ok_or("Apple Music names a cover somewhere else")?, LARGEST).await?;
    let side = size as u32;
    match jpeg_size(&picture) {
        Some(found) if found == (side, side) => Ok(picture),
        _ => Err("What Apple Music sent is not the cover".into()),
    }
}

/// The address of the picture of that size beside the one it names, on the picture server's own hosts only.
fn address(small: &str, size: Size, stand_in: Option<&str>) -> Option<String> {
    let (folder, _) = small.rsplit_once('/')?;
    let (host, path) = folder.strip_prefix("https://")?.split_once('/')?;
    let named = host.strip_suffix(PICTURES).is_some_and(|name| !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'));
    let side = size as u32;
    named.then(|| format!("{}/{path}/{side}x{side}bb.jpg", stand_in.map_or(format!("https://{host}"), str::to_owned)))
}

/// The answer's bytes, `most` at most.
async fn receive(client: &reqwest::Client, url: &str, most: usize) -> Result<Vec<u8>, String> {
    let offline = |_| "The cover could not be fetched: Apple Music cannot be reached".to_owned();
    let mut response = client.get(url).send().await.map_err(offline)?;
    if !response.status().is_success() {
        return Err(format!("Apple Music refused the cover (HTTP {})", response.status().as_u16()));
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(offline)? {
        if data.len() + chunk.len() > most {
            return Err("What Apple Music sent is not the cover".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

/// Width and height of a JPEG, from its frame header; None for anything else.
fn jpeg_size(data: &[u8]) -> Option<(u32, u32)> {
    let mut at = data.starts_with(&[0xff, 0xd8]).then_some(2)?;
    loop {
        let [0xff, marker, high, low] = *data.get(at..at + 4)? else { return None };
        // A frame header, among it none of the tables that share its range.
        if (0xc0..=0xcf).contains(&marker) && ![0xc4, 0xc8, 0xcc].contains(&marker) {
            let [h1, h0, w1, w0] = *data.get(at + 5..at + 9)? else { return None };
            return Some((u32::from(u16::from_be_bytes([w1, w0])), u32::from(u16::from_be_bytes([h1, h0]))));
        }
        at += 2 + usize::from(u16::from_be_bytes([high, low]));
    }
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    /// A made-up JPEG: real enough markers for `jpeg_size` to read, never a real cover.
    fn jpeg(width: u16, height: u16) -> Vec<u8> {
        let mut data = vec![0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x0B, 0x08];
        data.extend_from_slice(&height.to_be_bytes());
        data.extend_from_slice(&width.to_be_bytes());
        data.extend_from_slice(&[0x01, 0x01, 0x11, 0x00]);
        data
    }

    /// A made-up lookup answer naming a picture on a host `address()` accepts (`*.mzstatic.com`); the stand-in
    /// host replaces it, so only the path after it matters.
    fn lookup_body() -> Vec<u8> {
        br#"{"results":[{"artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/made-up/v4/xx/100x100bb.jpg"}]}"#.to_vec()
    }

    /// One request, one answer, closing after each as the real hosts do: `path -> (status, content-type, body)`.
    /// Returns the free port it listens on.
    fn serve(mut answer: impl FnMut(&str) -> (u16, &'static str, Vec<u8>) + Send + 'static) -> u16 {
        let std_listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        std_listener.set_nonblocking(true).unwrap();
        let port = std_listener.local_addr().unwrap().port();
        let listener = TcpListener::from_std(std_listener).unwrap();
        tokio::spawn(async move {
            loop {
                let Ok((mut stream, _)) = listener.accept().await else { return };
                let mut buffer = [0u8; 4096];
                let mut request = Vec::new();
                loop {
                    match stream.read(&mut buffer).await {
                        Ok(0) | Err(_) => break,
                        Ok(read) => {
                            request.extend_from_slice(&buffer[..read]);
                            if request.windows(4).any(|w| w == b"\r\n\r\n") {
                                break;
                            }
                        }
                    }
                }
                if request.is_empty() {
                    continue;
                }
                let text = String::from_utf8_lossy(&request);
                let path = text.lines().next().unwrap_or("").split_whitespace().nth(1).unwrap_or("/").to_owned();
                let (status, content_type, body) = answer(&path);
                let reason = if status == 200 { "OK" } else { "Error" };
                let head = format!("HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(head.as_bytes()).await;
                let _ = stream.write_all(&body).await;
                let _ = stream.shutdown().await;
            }
        });
        port
    }

    fn workspace() -> (PathBuf, PathBuf) {
        let root = std::env::temp_dir().join(format!("rika-covers-{}", crate::auth::token_hex(6)));
        (root.clone(), root.join("data/looks"))
    }

    // Env vars are process-global and this is the only test touching `KITTY_COVERS_URL`, so one sequential test
    // covers every scenario: a fresh stand-in host per case keeps them from leaking into one another.
    #[tokio::test]
    async fn a_cover_is_fetched_once_and_every_way_it_can_go_wrong_is_refused() {
        let (root, folder) = workspace();
        let _ = FOLDER.set(folder.clone());
        let set_host = |port: u16| unsafe { std::env::set_var("KITTY_COVERS_URL", format!("http://127.0.0.1:{port}")) };

        // The right picture: kept once, and read back byte for byte.
        let picture = jpeg(3000, 3000);
        let to_keep = picture.clone();
        let port = serve(move |path| if path.starts_with("/lookup") { (200, "application/json", lookup_body()) } else { (200, "image/jpeg", to_keep.clone()) });
        set_host(port);
        keep("c", Size::Whole).await.unwrap_or_else(|_| panic!("a right picture is kept"));
        assert_eq!(kept("c", Size::Whole).unwrap_or_else(|_| panic!("the right picture should be kept")), picture);

        // The small one is a file of its own, asked for at its own size.
        let port = serve(|path| if path.starts_with("/lookup") { (200, "application/json", lookup_body()) } else if path.ends_with("/600x600bb.jpg") { (200, "image/jpeg", jpeg(600, 600)) } else { (404, "text/plain", Vec::new()) });
        set_host(port);
        keep("c", Size::Sleeve).await.unwrap_or_else(|_| panic!("the small picture is kept"));
        assert_eq!(kept("c", Size::Sleeve).unwrap_or_else(|_| panic!("the small picture should be kept")), jpeg(600, 600));
        assert_eq!(kept("c", Size::Whole).unwrap_or_else(|_| panic!("the large one stays")), picture);

        // Wrong type: what comes back is not a JPEG at all. Nothing is kept.
        let port = serve(|path| if path.starts_with("/lookup") { (200, "application/json", lookup_body()) } else { (200, "text/html", b"<html>not a picture</html>".to_vec()) });
        set_host(port);
        assert!(keep("bloodluxe", Size::Whole).await.is_err(), "not a JPEG is refused");
        assert!(kept("bloodluxe", Size::Whole).is_err(), "nothing was kept");

        // Too large: past LARGEST, the fetch stops and refuses rather than keeping a partial file.
        let huge = {
            let mut data = jpeg(3000, 3000);
            data.resize(LARGEST + 4096, 0xAA);
            data
        };
        let port = serve(move |path| if path.starts_with("/lookup") { (200, "application/json", lookup_body()) } else { (200, "image/jpeg", huge.clone()) });
        set_host(port);
        assert!(keep("bloodluxe", Size::Whole).await.is_err(), "a picture past the cap is refused");
        assert!(kept("bloodluxe", Size::Whole).is_err(), "nothing was kept");

        // Offline: a free port with nobody behind it.
        let offline = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        set_host(offline);
        assert!(keep("bloodluxe", Size::Whole).await.is_err(), "nobody is there to answer");
        assert!(kept("bloodluxe", Size::Whole).is_err(), "nothing was kept");

        // A second start that asks nobody: the file is already there, so an offline stand-in is never touched.
        tokio::fs::create_dir_all(&folder).await.unwrap();
        tokio::fs::write(folder.join("cover-bloodluxe.jpg"), b"already kept, made up").await.unwrap();
        keep("bloodluxe", Size::Whole).await.unwrap_or_else(|_| panic!("a cover already kept asks nobody"));
        assert_eq!(kept("bloodluxe", Size::Whole).unwrap_or_else(|_| panic!("the kept cover should read back")), b"already kept, made up");

        tokio::fs::remove_dir_all(&root).await.ok();
        unsafe { std::env::remove_var("KITTY_COVERS_URL") };
    }

    #[test]
    fn jpeg_size_reads_the_frame_header_and_nothing_else() {
        assert_eq!(jpeg_size(&jpeg(3000, 3000)), Some((3000, 3000)));
        assert_eq!(jpeg_size(&jpeg(1, 1)), Some((1, 1)));
        assert_eq!(jpeg_size(b"\x89PNG\r\n"), None, "a PNG is not a JPEG");
        assert_eq!(jpeg_size(b""), None);
    }
}
