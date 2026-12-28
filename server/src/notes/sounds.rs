//! What was said while a page was written (web/src/lib/ink/hearing.svelte.ts): `data/notes-sounds/<page block>/<started>.ogg`,
//! an Ogg Opus file that grows by whole pages every few seconds and can be played wherever it breaks off, and beside it
//! `.bars`, how loud each quarter of a second was, a byte each. `started` is when it began, in ms since 1970, which is what
//! ties it to the strokes. The folder goes when the page is purged from Trash (`kitty.core.notes.sweep_sounds`); nothing
//! here leaves the computer.

use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use hyper::body::Incoming;
use hyper::{Method, Request, Response, StatusCode};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

use super::library::root_block;
use super::{bad, body_keys, integer, MAX_INTEGER};
use crate::front::{refuse, send, Body, Front, Refusal};
use crate::ported::{db, disabled, fail, internal, Done};
use crate::target::{parse_target, Target};

const FOLDER: &str = "notes-sounds";
const PATH: &str = "/api/notes/sounds/";
/// How long one bar is, in ms (`ink/hearing.svelte.ts`, `BAR`).
const BAR: i64 = 250;
/// A few seconds, and the longest a recording gets: a day of it.
const MAX_CHUNK: usize = 2 * 1024 * 1024;
const MAX_SOUND: u64 = 512 * 1024 * 1024;
/// How many bars a line at the foot of the page has.
const SHOWN: usize = 120;

/// The folder of a page's sounds; `make`: also when there is none yet. A link is none.
fn folder(data_dir: &Path, page: &str, make: bool) -> Done<Option<PathBuf>> {
    let mut path = data_dir.to_path_buf();
    for name in [FOLDER, page] {
        path.push(name);
        match std::fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_dir() => {}
            Ok(_) => return Err(fail(409, "The folder of the sounds is not a folder")),
            Err(_) if !make => return Ok(None),
            Err(_) => std::fs::DirBuilder::new().mode(0o700).create(&path).map_err(|_| internal())?,
        }
    }
    Ok(Some(path))
}

fn is_block(text: &str) -> bool {
    text.len() == 36 && text.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

/// Adds `data` at `offset` of a file. What is there already, because its answer got lost, is not written twice.
fn append(path: &Path, offset: u64, data: &[u8]) -> Done<u64> {
    let mut file = std::fs::OpenOptions::new().append(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW).open(path).map_err(|_| internal())?;
    let size = file.metadata().map_err(|_| internal())?.len();
    if size == offset + data.len() as u64 {
        return Ok(size);
    }
    if size != offset || size + data.len() as u64 > MAX_SOUND {
        return Err(fail(409, "This recording was written elsewhere"));
    }
    file.write_all(data).and_then(|()| file.sync_data()).map_err(|_| fail(507, "The sound could not be written; is the disk full?"))?;
    Ok(size + data.len() as u64)
}

/// `POST /api/notes/pages/<n>/sound {started, offset, data, at, bars}`: the next few seconds of a recording. `offset` counts
/// the bytes there are, `at` the bars.
pub fn add(conn: &Connection, data_dir: &Path, number: i64, body: &Map<String, Value>) -> Done<Value> {
    let fields = ["started", "offset", "data", "at", "bars"];
    body_keys(body, &fields, &fields)?;
    let started = integer(&body["started"], 1, MAX_INTEGER)?;
    let (offset, at) = (integer(&body["offset"], 0, MAX_INTEGER)? as u64, integer(&body["at"], 0, MAX_INTEGER)? as u64);
    let data = body["data"].as_str().filter(|text| text.len() <= MAX_CHUNK).and_then(|text| STANDARD.decode(text).ok()).filter(|data| data.starts_with(b"OggS"))
        .ok_or_else(|| bad("A sound comes in whole Ogg pages"))?;
    let bars = body["bars"].as_array().filter(|bars| bars.len() <= 4096).ok_or_else(|| bad("Expected the bars of the sound"))?
        .iter().map(|bar| integer(bar, 0, 255).map(|bar| bar as u8)).collect::<Done<Vec<u8>>>()?;
    let page = root_block(conn, "page", number, "Page not found")?;
    let folder = folder(data_dir, page["id"].as_str().ok_or_else(internal)?, true)?.ok_or_else(internal)?;
    let size = append(&folder.join(format!("{started}.ogg")), offset, &data)?;
    append(&folder.join(format!("{started}.bars")), at, &bars)?;
    Ok(json!({"size": size}))
}

/// As many bars as the foot shows, each as loud as the loudest it stands for.
fn shown(bars: &[u8]) -> Vec<u8> {
    let count = SHOWN.min(bars.len());
    (0..count).map(|i| bars[i * bars.len() / count..(i + 1) * bars.len() / count].iter().copied().max().unwrap_or(0)).collect()
}

/// `GET /api/notes/sounds?page=<n>&from=<ms>&to=<ms>`: the page's own sounds, and those of other pages that ran between
/// `from` and `to`, when something was written on this one.
pub fn listing(conn: &Connection, data_dir: &Path, number: i64, from: i64, to: i64) -> Done<Value> {
    let own = root_block(conn, "page", number, "Page not found")?["id"].as_str().ok_or_else(internal)?.to_owned();
    let mut found = Vec::new();
    for entry in std::fs::read_dir(data_dir.join(FOLDER)).into_iter().flatten().flatten() {
        let Some(page) = entry.file_name().to_str().filter(|name| is_block(name)).map(str::to_owned) else { continue };
        let Some(folder) = folder(data_dir, &page, false)? else { continue };
        let mut live = None;
        for sound in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let path = sound.path();
            if path.extension().is_none_or(|end| end != "bars") {
                continue;
            }
            let Some(started) = path.file_stem().and_then(|stem| stem.to_str()).and_then(|stem| stem.parse::<i64>().ok()) else { continue };
            let bars = std::fs::read(&path).map_err(|_| internal())?;
            let long = bars.len() as i64 * BAR;
            if bars.is_empty() || (page != own && (started > to || started + long < from)) {
                continue;
            }
            // Another page's is heard here as long as that page is there.
            if page != own && live.is_none() {
                live = Some(db::exists(conn, "SELECT 1 FROM blocks WHERE id=? AND deleted_at IS NULL", [&page])?);
            }
            if live == Some(false) {
                break;
            }
            found.push((started, json!({"id": format!("{page}/{started}"), "started": started, "long": long, "bars": shown(&bars)})));
        }
    }
    found.sort_by_key(|(started, _)| *started);
    Ok(json!({"sounds": found.into_iter().map(|(_, sound)| sound).collect::<Vec<_>>()}))
}

/// `<page block>/<started>` of a sound's own path.
fn named(path: &str) -> Option<(&str, &str)> {
    let (page, started) = path.strip_prefix(PATH)?.split_once('/')?;
    (is_block(page) && (1..=16).contains(&started.len()) && started.bytes().all(|b| b.is_ascii_digit())).then_some((page, started))
}

pub fn is_download(path: &str, mutation: bool) -> bool {
    !mutation && named(path).is_some()
}

/// `GET /api/notes/sounds/<page block>/<started>`: the sound itself.
pub async fn route(front: &Front, target: &Target, forward_target: &str, request: &Request<Incoming>, mutation: bool, upgrade: bool)
                   -> Option<Result<Response<Body>, Refusal>> {
    let (page, started) = named(&target.path).filter(|_| !mutation && !upgrade)?;
    let head = request.method() == Method::HEAD;
    let outcome = tokio::task::block_in_place(|| -> Done<Vec<u8>> {
        if !front.workspace.active.iter().any(|module| module == "workspace") {
            return Err(disabled("workspace"));
        }
        if !parse_target(forward_target).map_err(|invalid| fail(invalid.0, invalid.1))?.query.is_empty() {
            return Err(bad("Unexpected or missing canvas fields"));
        }
        let gone = || fail(404, "This sound is gone");
        let folder = folder(&front.bootstrap.root().join("data"), page, false)?.ok_or_else(gone)?;
        let mut file = std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW).open(folder.join(format!("{started}.ogg"))).map_err(|_| gone())?;
        let mut data = Vec::new();
        std::io::Read::read_to_end(&mut file, &mut data).map_err(|_| gone())?;
        Ok(data)
    });
    Some(outcome.map(|data| send(StatusCode::OK, data, "audio/ogg", head)).map_err(|fault| refuse(fault.status, fault.message)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sounds_path_names_a_block_and_a_moment() {
        let block = "5d2b9c1e-4a7f-4e4b-9b39-0c7f0c3b6a11";
        assert_eq!(named(&format!("/api/notes/sounds/{block}/1798400000000")), Some((block, "1798400000000")));
        for bad in [format!("/api/notes/sounds/{block}"), format!("/api/notes/sounds/{block}/../x"), "/api/notes/sounds/../../etc/passwd".into(), format!("/api/notes/sounds/{block}/")] {
            assert_eq!(named(&bad), None, "{bad}");
        }
    }

    #[test]
    fn the_foot_shows_the_loudest_of_each_stretch() {
        assert_eq!(shown(&[1, 2, 3]), [1, 2, 3]);
        let long: Vec<u8> = (0..1200).map(|i| (i % 10) as u8).collect();
        assert_eq!(shown(&long), vec![9; SHOWN]);
        assert!(shown(&[]).is_empty());
    }
}
