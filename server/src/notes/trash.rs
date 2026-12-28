//! Things of Notes to Trash and back, any number at once and whatever their kinds, each time as one change:
//! `POST /api/notes/trash` and `/api/notes/trash/restore`, both `{items: [{kind, id}]}`. Deleting answers with the items
//! as Trash knows them, which is what restoring takes.

use std::collections::{HashMap, HashSet};

use rusqlite::Connection;
use serde_json::{json, Map, Value};

use super::{bad, body_keys, integer, keys, library, within, MAX_INTEGER};
use crate::ported::{fail, Done};

/// Everything the list of notes can hold: 500 pages, 500 documents, the quick notes, sheets and maps.
const MAX_ITEMS: usize = 5000;
/// The root blocks that are things of Notes; a map is a row of its own (crate::schema).
const ROOTS: [&str; 4] = ["page", "quick_note", "sheet", "document"];
const MAP: &str = "map";

fn items(body: &Map<String, Value>) -> Done<Vec<(&str, i64)>> {
    body_keys(body, &["items"], &["items"])?;
    let items = body["items"].as_array().filter(|items| (1..=MAX_ITEMS).contains(&items.len()))
        .ok_or_else(|| bad(format!("Expected 1 to {MAX_ITEMS} items")))?;
    let mut seen = HashSet::new();
    let mut found = Vec::with_capacity(items.len());
    for item in items {
        let item = keys(item, &["kind", "id"], &["kind", "id"])?;
        let kind = item["kind"].as_str().filter(|kind| *kind == MAP || ROOTS.contains(kind)).ok_or_else(|| bad("Unknown kind of note"))?;
        let one = (kind, integer(&item["id"], 1, MAX_INTEGER)?);
        if seen.insert(one) {
            found.push(one);
        }
    }
    Ok(found)
}

/// Every item that is not a map, to Trash (`gone` false) or back. Nobody wrote anything: each counts one revision on, as
/// after any change, and keeps the time it was last written, and with it its place in the list.
fn move_roots(conn: &Connection, items: &[(&str, i64)], gone: bool) -> Done<()> {
    // One look at all the roots: nothing indexes their numbers.
    let mut found = HashMap::new();
    let mut roots = conn.prepare(&format!("SELECT type,json_extract(properties,'$.number'),id,updated_at,COALESCE(json_extract(properties,'$.revision'),1) \
                                           FROM blocks WHERE parent_id IS NULL AND deleted_at IS {} NULL AND type IN ('page','quick_note','sheet','document')",
                                          if gone { "NOT" } else { "" }))?;
    let mut rows = roots.query([])?;
    while let Some(row) = rows.next()? {
        found.insert((row.get::<_, String>(0)?, row.get::<_, Option<i64>>(1)?), (row.get::<_, String>(2)?, row.get::<_, String>(3)?, row.get::<_, i64>(4)?));
    }
    let mut ops = Vec::with_capacity(items.len() * 2);
    for (kind, number) in items.iter().filter(|(kind, _)| *kind != MAP) {
        let (id, updated, revision) = found.remove(&((*kind).to_owned(), Some(*number)))
            .ok_or_else(|| fail(404, if gone { "It is no longer in Trash" } else { "It was deleted already" }))?;
        ops.push(json!({"op": if gone { "restore" } else { "delete" }, "id": id}));
        ops.push(json!({"op": "set", "id": id, "props": {"revision": revision + 1}, "updated": updated}));
    }
    if !ops.is_empty() {
        library::apply(conn, ops, None)?;
    }
    Ok(())
}

pub fn delete(conn: &Connection, body: &Map<String, Value>) -> Done<Value> {
    let items = items(body)?;
    within(conn, true, || {
        move_roots(conn, &items, false)?;
        let mut trashed = Vec::with_capacity(items.len());
        for (kind, id) in &items {
            trashed.push(json!({"kind": kind, "id": if *kind == MAP { crate::schema::to_trash(conn, *id)? } else { *id }}));
        }
        Ok(json!({"items": trashed}))
    })
}

pub fn restore(conn: &Connection, body: &Map<String, Value>) -> Done<Value> {
    let items = items(body)?;
    within(conn, true, || {
        move_roots(conn, &items, true)?;
        let mut back = Vec::with_capacity(items.len());
        for (kind, id) in &items {
            back.push(json!({"kind": kind, "id": if *kind == MAP { crate::schema::from_trash(conn, *id)? } else { *id }}));
        }
        Ok(json!({"items": back}))
    })
}
