//! `POST /api/notes/sheet {at, title, width, height, strokes, picture}`: what was written on the clear sheet over the screen
//! (desktop/src/sheet) as a page: the picture of the screen on a layer of its own that nothing touches, and over it his
//! strokes as he would have written them here. `at`, when the first was written, is what it is known by: a sheet that is
//! handed over again, because the answer got lost, is still one page.

use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

use super::canvas::normalize;
use super::library::{any_notebook, apply, new_page_ops, page};
use super::{bad, body_keys, files, integer, text, within, MAX_INTEGER};
use crate::ported::{db, internal, py, Done};

pub fn add(conn: &Connection, data_dir: &Path, body: &Map<String, Value>) -> Done<Value> {
    let fields = ["at", "title", "width", "height", "strokes", "picture"];
    body_keys(body, &fields, &fields)?;
    let at = integer(&body["at"], 1, MAX_INTEGER)?;
    let (width, height) = (integer(&body["width"], 1, 100_000)?, integer(&body["height"], 1, 100_000)?);
    let title = named(text(&body["title"], 100_000, "Text")?, &when(at)?);
    if body["strokes"].as_array().is_none_or(Vec::is_empty) {
        return Err(bad("An empty sheet is no page"));
    }
    let picture = match &body["picture"] {
        Value::Null => None,
        Value::String(text) => Some(STANDARD.decode(text).map_err(|_| bad("Attachment must be base64"))?),
        _ => return Err(bad("Attachment must be base64")),
    };
    let mut written = None;
    let made = within(conn, true, || {
        if let Some(there) = db::row(conn, "SELECT json_extract(properties,'$.number') AS id FROM blocks WHERE type='page' AND parent_id IS NULL AND json_extract(properties,'$.sheet')=?", [at])? {
            return Ok(there["id"].clone());
        }
        // One that is too large, or for which there is no more room, is left out: the strokes are what counts.
        if let Some(png) = &picture { written = files::register(conn, data_dir, png, &title)?; }
        let mut elements: Vec<Value> = written.iter().map(|(id, _)| json!({"id": "screen", "kind": "image", "layer": "screen", "x": 0, "y": 0, "w": width, "h": height,
                                                                           "color": "#ffffff", "width": 1, "attachment": id})).collect();
        elements.extend(body["strokes"].as_array().into_iter().flatten().cloned());
        let document = normalize(&json!({"version": 1, "background": "blank", "elements": elements,
            "layers": [{"id": "screen", "name": "Screen", "visible": true, "locked": true}, {"id": "default", "name": "Drawing", "visible": true, "locked": false}]}), Some(conn))?;
        let notebook = any_notebook(conn)?.as_i64().ok_or_else(internal)?;
        let Value::Object(known) = json!({"sheet": at}) else { unreachable!() };
        let (number, ops) = new_page_ops(conn, notebook, &title, Some(&document), None, Some(known))?;
        apply(conn, ops, None)?;
        Ok(number)
    });
    if let (Err(_), Some((_, path))) = (&made, &written) { let _ = std::fs::remove_file(path); }
    page(conn, made?.as_i64().ok_or_else(internal)?)
}

/// `Dec 29, 2:05 PM`, where this computer is, as the small sheet inside rika! is named (web/src/lib/ink/slip.svelte.ts).
fn when(at: i64) -> Done<String> {
    let stamp = jiff::Timestamp::from_millisecond(at).map_err(|_| bad("Expected a valid integer"))?;
    Ok(stamp.to_zoned(jiff::tz::TimeZone::system()).strftime("%b %-d, %-I:%M %p").to_string())
}

/// The program's title and the time, as long as a title may be.
fn named(program: &str, when: &str) -> String {
    let program = program.split_whitespace().collect::<Vec<_>>().join(" ");
    let room = (0..=200 - when.len() - 5).rev().find(|&end| program.is_char_boundary(end.min(program.len()))).unwrap_or(0);
    let short = if program.len() > room { format!("{}…", py::strip(&program[..room])) } else { program };
    if short.is_empty() { when.to_owned() } else { format!("{short}, {when}") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sheet_is_named_after_the_program_and_the_time() {
        let when = "Dec 29, 2:05 PM";
        assert_eq!(named("  Lecture 4.pdf\n— Okular ", when), "Lecture 4.pdf — Okular, Dec 29, 2:05 PM");
        assert_eq!(named("", when), when);
        for long in ["wörter ".repeat(60), "x".repeat(500), "語".repeat(200)] {
            let title = named(&long, when);
            assert!(title.len() <= 200 && title.len() > 190 && title.ends_with(&format!("…, {when}")), "{title}");
        }
    }
}
