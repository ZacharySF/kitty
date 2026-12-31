//! The formula sheet of a class (web/src/lib/ink/FormulaSheet.svelte): every box on its pages (`box` elements,
//! web/src/lib/ink/boxes.ts) with what lies at it. It is read off the pages each time, so nothing of it is kept twice; which
//! strokes a box holds is the page's to say, and it gets all that touch it.

use rusqlite::{params_from_iter, Connection};
use serde_json::{json, Map, Value};

use super::canvas::element_block_id;
use super::library::{apply, properties, root_block};
use super::{bad, body_keys, canvas, within};
use crate::ported::{db, fail, internal, py, Done};
use crate::study::classes;

type Item = Map<String, Value>;

/// Left, top, right and bottom of an element.
pub(super) fn sides(item: &Item) -> Option<[f64; 4]> {
    let side = |name: &str| item.get(name).and_then(Value::as_f64);
    let (x, y) = (side("x")?, side("y")?);
    Some([x, y, x + side("w")?, y + side("h")?])
}

pub(super) fn touch(a: [f64; 4], b: [f64; 4]) -> bool {
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
}

/// Everything on a canvas in paint order, as its page has it.
pub(super) fn elements(conn: &Connection, canvas: &Value) -> Done<Vec<Item>> {
    let mut found = Vec::new();
    for row in db::rows(conn, "SELECT type,text,properties FROM blocks WHERE parent_id=? AND deleted_at IS NULL ORDER BY order_key,id", [db::bind(canvas)?])? {
        let mut props = properties(&row)?;
        if row["type"] == "ink" {
            let Some(Value::Array(strokes)) = props.shift_remove("strokes") else { return Err(internal()) };
            found.extend(strokes.into_iter().filter_map(|stroke| if let Value::Object(stroke) = stroke { Some(stroke) } else { None }));
            continue;
        }
        let Some(id) = props.shift_remove("element_id") else { continue };
        props.insert("id".into(), id);
        if matches!(props.get("kind").and_then(Value::as_str), Some("text" | "sticky")) {
            props.insert("text".into(), row["text"].clone());
        }
        found.push(props);
    }
    Ok(found)
}

/// Those of them that can be seen.
pub(super) fn visible(conn: &Connection, canvas: &Value, settings: &Item) -> Done<Vec<Item>> {
    let hidden: Vec<&str> = settings.get("layers").and_then(Value::as_array).into_iter().flatten()
        .filter(|layer| layer["visible"] == false).filter_map(|layer| layer["id"].as_str()).collect();
    let mut found = elements(conn, canvas)?;
    found.retain(|item| item.get("layer").and_then(Value::as_str).is_none_or(|layer| !hidden.contains(&layer)));
    Ok(found)
}

/// `GET /api/notes/formulas?subject_id=<n>|none`: the boxes of a class's pages in the order they were drawn.
pub fn sheet(conn: &Connection, subject: Option<&str>) -> Done<Value> {
    let (condition, param) = classes::filter(subject)?.map(classes::condition).ok_or_else(|| bad("Name the class, or none"))?;
    let bound = param.map(Value::from).iter().map(db::bind).collect::<Done<Vec<_>>>()?;
    let rows = db::rows(conn, &format!("SELECT json_extract(r.properties,'$.number') AS page, r.text AS title, c.id AS canvas, c.properties AS properties FROM blocks r \
                                        LEFT JOIN study_subjects s ON s.id=json_extract(r.properties,'$.subject_id') \
                                        JOIN blocks c ON c.parent_id=r.id AND c.type='canvas' AND c.deleted_at IS NULL \
                                        WHERE r.type='page' AND r.parent_id IS NULL AND r.deleted_at IS NULL AND {condition} \
                                        AND EXISTS(SELECT 1 FROM blocks b WHERE b.parent_id=c.id AND b.type='shape' AND b.deleted_at IS NULL AND json_extract(b.properties,'$.kind')='box')"),
                        params_from_iter(bound))?;
    let mut boxes = Vec::new();
    for row in rows {
        let elements = visible(conn, &row["canvas"], &properties(&row)?)?;
        for item in elements.iter().filter(|item| item["kind"] == "box") {
            let Some(frame) = sides(item) else { continue };
            let held: Vec<&Item> = elements.iter().filter(|other| other["kind"] != "box" && sides(other).is_some_and(|own| touch(frame, own))).collect();
            boxes.push((item.get("at").and_then(Value::as_i64).unwrap_or(0), json!({"page": row["page"], "title": row["title"], "box": item, "elements": held})));
        }
    }
    boxes.sort_by_key(|(at, _)| *at);
    Ok(json!({"boxes": boxes.into_iter().map(|(_, item)| item).collect::<Vec<_>>()}))
}

/// `POST /api/notes/pages/<n>/box {id, kept}`: takes a box off its page from the sheet, or puts it back.
pub fn keep(conn: &Connection, number: i64, body: &Item) -> Done<Value> {
    body_keys(body, &["id", "kept"], &["id", "kept"])?;
    let id = canvas::identifier(body.get("id"))?;
    let Some(Value::Bool(kept)) = body.get("kept") else { return Err(bad("A box is kept or not")) };
    within(conn, true, || {
        let page = root_block(conn, "page", number, "Page not found")?;
        let page_id = page["id"].as_str().ok_or_else(internal)?;
        let block = element_block_id(page_id, id);
        let row = db::row(conn, "SELECT properties,deleted_at FROM blocks WHERE id=?", [&block])?.ok_or_else(|| fail(404, "This box is gone"))?;
        if properties(&row)?.get("kind").and_then(Value::as_str) != Some("box") {
            return Err(fail(404, "This box is gone"));
        }
        if row["deleted_at"].is_null() == *kept {
            return Ok(());
        }
        let revision = properties(&page)?.get("revision").and_then(py::int).unwrap_or(1);
        apply(conn, vec![json!({"op": if *kept { "restore" } else { "delete" }, "id": block}), json!({"op": "set", "id": page_id, "props": {"revision": revision + 1}})], None)?;
        Ok(())
    })?;
    Ok(json!({"ok": true}))
}
