//! Finding a page along the edge (web/src/lib/notes/Edge.svelte): every page with ink, how much of it there is, and a small
//! picture of each, which the page itself makes when it is left. The pictures lie in `data/notes-pictures/`, one a page, named
//! `<page block>.<revision>.<paper>.png`; one whose page is gone or in Trash goes with the next listing. Nothing here leaves
//! the computer, and all of it can be made again.
//!
//! And once a class: which meeting's page has come by itself already (web/src/lib/classes), also for an app that is closed and
//! opened again meanwhile. That is view state, a file like `pen-check.json`.

use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use hyper::body::Incoming;
use hyper::{Method, Request, Response, StatusCode};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

use super::library::root_block;
use super::{bad, body_keys, integer, path_number, text, MAX_INTEGER, PAGE};
use crate::front::{refuse, send, Body, Front, Refusal};
use crate::ported::{db, disabled, fail, internal, Done};
use crate::private::{no_follow, Mode};
use crate::target::{parse_target, Target};

const FOLDER: &str = "notes-pictures";
const MAX_PICTURE: usize = 4 * 1024 * 1024;
const BEGUN: &str = "class-begun.json";
/// So many meetings are remembered: more than a day has.
const DAY: usize = 24;

/// The folder of the pictures; `make`: also when there is none yet. A link is none.
fn folder(data_dir: &Path, make: bool) -> Done<Option<PathBuf>> {
    let path = data_dir.join(FOLDER);
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_dir() => {}
        Ok(_) => return Err(fail(409, "The folder of the pictures is not a folder")),
        Err(_) if !make => return Ok(None),
        Err(_) => std::fs::DirBuilder::new().mode(0o700).create(&path).map_err(|_| internal())?,
    }
    Ok(Some(path))
}

fn is_look(look: &str) -> bool {
    look.len() == 6 && look.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Page block, revision and paper of a picture's name.
fn named(name: &str) -> Option<(&str, i64, &str)> {
    let mut parts = name.strip_suffix(".png")?.split('.');
    let found = (parts.next()?, parts.next()?.parse().ok()?, parts.next().filter(|look| is_look(look))?);
    parts.next().is_none().then_some(found)
}

/// The pictures there are, by page block.
fn pictures(folder: &Path) -> impl Iterator<Item = (String, i64, String, PathBuf)> {
    std::fs::read_dir(folder).into_iter().flatten().flatten().filter_map(|entry| {
        let name = entry.file_name();
        let (page, revision, look) = named(name.to_str()?)?;
        Some((page.to_owned(), revision, look.to_owned(), entry.path()))
    })
}

/// `GET /api/notes/drawn`: every live page with ink, and those of a class's meeting without any. `ink` is how much room the
/// strokes take, which grows with each sample.
pub fn listing(conn: &Connection, data_dir: &Path) -> Done<Value> {
    let mut rows = db::rows(conn, "SELECT r.id AS block, json_extract(r.properties,'$.number') AS id, r.text AS title, s.id AS subject_id, json_extract(r.properties,'$.meeting') AS meeting, \
                                   json_extract(r.properties,'$.revision') AS revision, r.created_at AS created_at, COALESCE(SUM(octet_length(i.properties)),0) AS ink \
                                   FROM blocks r JOIN blocks c ON c.parent_id=r.id AND c.type='canvas' AND c.deleted_at IS NULL \
                                   LEFT JOIN blocks i ON i.parent_id=c.id AND i.type='ink' AND i.deleted_at IS NULL \
                                   LEFT JOIN study_subjects s ON s.id=json_extract(r.properties,'$.subject_id') \
                                   WHERE r.type='page' AND r.parent_id IS NULL AND r.deleted_at IS NULL GROUP BY r.id \
                                   HAVING ink>0 OR json_extract(r.properties,'$.meeting') IS NOT NULL ORDER BY r.created_at, r.id", [])?;
    let mut kept: HashMap<String, Value> = HashMap::new();
    if let Some(folder) = folder(data_dir, false)? {
        for (page, revision, look, path) in pictures(&folder) {
            if rows.iter().any(|row| row["block"] == page.as_str()) {
                kept.insert(page, json!({"revision": revision, "look": look}));
            } else {
                let _ = std::fs::remove_file(path);
            }
        }
    }
    for row in &mut rows {
        let block = row.shift_remove("block").ok_or_else(internal)?;
        row.insert("picture".into(), block.as_str().and_then(|block| kept.remove(block)).unwrap_or(Value::Null));
    }
    Ok(json!({"pages": rows}))
}

/// `POST /api/notes/pages/<n>/picture {revision, look, data}`: how the page looked at that revision, on paper of that colour,
/// in place of the picture before.
pub fn keep(conn: &Connection, data_dir: &Path, number: i64, body: &Map<String, Value>) -> Done<Value> {
    body_keys(body, &["revision", "look", "data"], &["revision", "look", "data"])?;
    let revision = integer(&body["revision"], 1, MAX_INTEGER)?;
    let look = body["look"].as_str().filter(|look| is_look(look)).ok_or_else(|| bad("Name the paper by its colour"))?;
    let png = body["data"].as_str().filter(|text| text.len() <= MAX_PICTURE).and_then(|text| STANDARD.decode(text).ok()).filter(|data| data.starts_with(b"\x89PNG\r\n\x1a\n"))
        .ok_or_else(|| bad("A page's picture is a PNG"))?;
    let page = root_block(conn, "page", number, "Page not found")?;
    let block = page["id"].as_str().ok_or_else(internal)?;
    let folder = folder(data_dir, true)?.ok_or_else(internal)?;
    let before: Vec<_> = pictures(&folder).filter(|(page, ..)| page == block).map(|(.., path)| path).collect();
    let path = folder.join(format!("{block}.{revision}.{look}.png"));
    let part = folder.join(format!(".{block}.{}", crate::auth::token_hex(6)));
    let written = no_follow(std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600)).open(&part)
        .and_then(|mut file| file.write_all(&png)).and_then(|()| std::fs::rename(&part, &path));
    if written.is_err() {
        let _ = std::fs::remove_file(&part);
        return Err(fail(507, "The picture could not be written; is the disk full?"));
    }
    for old in before.iter().filter(|old| **old != path) {
        let _ = std::fs::remove_file(old);
    }
    Ok(json!({"ok": true}))
}

/// The page of `/api/notes/pages/<n>/picture`.
fn pictured(path: &str) -> Option<i64> {
    PAGE.captures(path).filter(|found| found.get(2).is_some_and(|suffix| suffix.as_str() == "/picture")).map(|found| path_number(&found[1]))
}

pub fn is_download(path: &str, mutation: bool) -> bool {
    !mutation && pictured(path).is_some()
}

/// `GET /api/notes/pages/<n>/picture`: the picture itself.
pub async fn route(front: &Front, target: &Target, forward_target: &str, request: &Request<Incoming>, mutation: bool, upgrade: bool)
                   -> Option<Result<Response<Body>, Refusal>> {
    let number = pictured(&target.path).filter(|_| !mutation && !upgrade)?;
    let head = request.method() == Method::HEAD;
    let outcome = tokio::task::block_in_place(|| -> Done<Vec<u8>> {
        if !front.workspace.active.iter().any(|module| module == "workspace") {
            return Err(disabled("workspace"));
        }
        if !parse_target(forward_target).map_err(|invalid| fail(invalid.0, invalid.1))?.query.is_empty() {
            return Err(bad("Unexpected or missing canvas fields"));
        }
        let gone = || fail(404, "There is no picture of this page yet");
        let block = db::with(front.bootstrap.db_path(), |conn| Ok(root_block(conn, "page", number, "Page not found")?["id"].clone()))?;
        let folder = folder(&front.bootstrap.root().join("data"), false)?.ok_or_else(gone)?;
        let (.., path) = pictures(&folder).find(|(page, ..)| block == page.as_str()).ok_or_else(gone)?;
        let mut data = Vec::new();
        std::io::Read::read_to_end(&mut no_follow(std::fs::OpenOptions::new().read(true)).open(path).map_err(|_| gone())?, &mut data).map_err(|_| gone())?;
        Ok(data)
    });
    Some(outcome.map(|data| send(StatusCode::OK, data, "image/png", head)).map_err(|fault| refuse(fault.status, fault.message)))
}

/// `POST /api/notes/begun {meeting}`: whether this is the first time this meeting's page comes.
pub fn begun(data_dir: &Path, body: &Map<String, Value>) -> Done<Value> {
    body_keys(body, &["meeting"], &["meeting"])?;
    let meeting = text(&body["meeting"], 400, "Meeting")?;
    let mut known: Vec<String> = std::fs::read(data_dir.join(BEGUN)).ok().and_then(|data| serde_json::from_slice(&data).ok()).unwrap_or_default();
    if known.iter().any(|one| one == meeting) {
        return Ok(json!({"first": false}));
    }
    known.push(meeting.to_owned());
    let kept = &known[known.len().saturating_sub(DAY)..];
    crate::packs::write_atomic(data_dir, BEGUN, &serde_json::to_vec(kept).map_err(|_| internal())?).map_err(|_| internal())?;
    Ok(json!({"first": true}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pictures_name_says_the_page_its_revision_and_its_paper() {
        let block = "5d2b9c1e-4a7f-4e4b-9b39-0c7f0c3b6a11";
        assert_eq!(named(&format!("{block}.12.000000.png")), Some((block, 12, "000000")));
        for bad in [format!("{block}.png"), format!("{block}.x.000000.png"), format!("{block}.12.zzzzzz.png"), format!("{block}.12.000000.7.png"), format!(".{block}.12")] {
            assert_eq!(named(&bad), None, "{bad}");
        }
    }
}
