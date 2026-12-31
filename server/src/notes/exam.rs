//! What his drawing pages have for the night before an exam (web/src/lib/exam): the pages of a course that were written in a
//! stretch of time, whole, and what he erased there and wrote again. Which event is an exam and since when its pages count is
//! the calendar's to say (web/src/lib/exam/exam.ts).

use rusqlite::{params, params_from_iter, Connection};
use serde_json::{json, Map, Value};

use super::formulas::visible;
use super::library::{properties, root_block};
use super::{bad, body_keys, canvas, hand, integer, within, MAX_INTEGER};
use crate::ported::{db, fail, internal, Done};
use crate::study::classes::{self, Filter};

type Item = Map<String, Value>;
/// The classes of one course, and what one page keeps of what was erased on it.
const MOST_CLASSES: usize = 8;
const MOST_STROKES: usize = 400;
const KEPT: i64 = 200;

/// Whether he wrote it: Rika's own strokes are none of his.
fn his(item: &Item) -> bool {
    !item.contains_key("by")
}

/// When most of a page was written: the middle one of its strokes, else when the page was made. None without a stroke.
fn written(items: &[Item], made: i64) -> Option<i64> {
    let strokes = items.iter().filter(|item| item["kind"] == "pen" && his(item));
    let mut times: Vec<Option<i64>> = strokes.map(|item| item.get("at").and_then(Value::as_i64)).collect();
    if times.is_empty() {
        return None;
    }
    times.retain(Option::is_some);
    times.sort_unstable();
    Some(times.get(times.len() / 2).copied().flatten().unwrap_or(made))
}

/// `GET /api/notes/exam?subjects=<n>,<n>&from=<ms>&to=<ms>`: the drawing pages of these classes that were written then, the
/// first one first: `{hand, pages: [{id, title, at, elements, slides, lines, rewritten: [{at, strokes}], asked: {<spot>: <how
/// many problems>}}]}`. Lines and problems only while Handwriting is on (`hand`).
pub fn pages(conn: &Connection, root: &std::path::Path, subjects: &str, from: i64, to: i64) -> Done<Value> {
    let classes = subjects.split(',').map(|id| match classes::filter(Some(id))? {
        Some(Filter::Class(id)) => Ok(id),
        _ => Err(bad("Name the classes")),
    }).collect::<Done<Vec<i64>>>()?;
    if classes.len() > MOST_CLASSES {
        return Err(bad("Too many classes"));
    }
    within(conn, true, || {
        let on = hand::allowed(root);
        let marks = vec!["?"; classes.len()].join(",");
        let rows = db::rows(conn, &format!("SELECT r.id AS id, json_extract(r.properties,'$.number') AS number, r.text AS title, unixepoch(r.created_at)*1000 AS made, \
                                            c.id AS canvas, c.properties AS properties FROM blocks r \
                                            JOIN blocks c ON c.parent_id=r.id AND c.type='canvas' AND c.deleted_at IS NULL \
                                            WHERE r.type='page' AND r.parent_id IS NULL AND r.deleted_at IS NULL AND json_extract(r.properties,'$.subject_id') IN ({marks})"),
                            params_from_iter(&classes))?;
        let mut found = Vec::new();
        for row in rows {
            let settings = properties(&row)?;
            let mut items = visible(conn, &row["canvas"], &settings)?;
            let Some(at) = written(&items, row["made"].as_i64().unwrap_or(0)).filter(|at| (from..=to).contains(at)) else { continue };
            let page = row["id"].as_str().ok_or_else(internal)?;
            let (lines, asked) = if on { (hand::still(conn, page, &items)?, asked(conn, page)?) } else { (Vec::new(), json!({})) };
            items.retain(his);
            found.push((at, json!({"id": row["number"], "title": row["title"], "at": at, "elements": items, "slides": settings.get("slides").cloned().unwrap_or(json!([])),
                                   "lines": lines, "rewritten": rewritten(conn, page)?, "asked": asked})));
        }
        found.sort_by_key(|(at, _)| *at);
        Ok(json!({"hand": on, "pages": found.into_iter().map(|(_, page)| page).collect::<Vec<_>>()}))
    })
}

fn rewritten(conn: &Connection, page: &str) -> Done<Vec<Value>> {
    db::rows(conn, "SELECT at,strokes FROM hand_rewritten WHERE page_id=? ORDER BY at", [page])?.into_iter()
        .map(|row| Ok(json!({"at": row["at"], "strokes": serde_json::from_str::<Value>(row["strokes"].as_str().unwrap_or("")).map_err(|_| internal())?}))).collect()
}

/// The parts of a page whose problems were asked about, each with how many there are.
fn asked(conn: &Connection, page: &str) -> Done<Value> {
    let rows = db::rows(conn, "SELECT spot,json_array_length(problems) AS n FROM hand_problems WHERE page_id=?", [page])?;
    Ok(Value::Object(rows.into_iter().map(|row| (row["spot"].as_str().unwrap_or("").to_owned(), row["n"].clone())).collect()))
}

/// `POST /api/notes/pages/<n>/rewritten {at, strokes}`: what he erased `at` a moment and wrote again there.
pub fn keep(conn: &Connection, number: i64, body: &Item) -> Done<Value> {
    body_keys(body, &["at", "strokes"], &["at", "strokes"])?;
    let at = integer(&body["at"], 1, MAX_INTEGER)?;
    let strokes = body["strokes"].as_array().filter(|all| (1..=MOST_STROKES).contains(&all.len()) && all.iter().all(|one| one["kind"] == "pen"))
        .ok_or_else(|| bad("Expected the strokes that were erased"))?;
    // They are checked as those of a page are.
    let mut layers: Vec<&str> = strokes.iter().filter_map(|one| one["layer"].as_str()).collect();
    layers.sort_unstable();
    layers.dedup();
    let layers: Vec<Value> = layers.into_iter().map(|id| json!({"id": id, "name": id, "visible": true, "locked": false})).collect();
    let clean = canvas::normalize(&json!({"version": 1, "layers": layers, "elements": strokes}), None)?;
    within(conn, true, || {
        let page = root_block(conn, "page", number, "Page not found")?;
        let page = page["id"].as_str().ok_or_else(internal)?;
        conn.execute("INSERT INTO hand_rewritten(page_id,at,strokes) VALUES(?,?,?)", params![page, at, clean["elements"].to_string()])?;
        conn.execute("DELETE FROM hand_rewritten WHERE page_id=? AND id NOT IN (SELECT id FROM hand_rewritten WHERE page_id=? ORDER BY id DESC LIMIT ?)", params![page, page, KEPT])?;
        Ok(json!({"ok": true}))
    })
}

/// The moments of the query, in ms.
pub fn moment(text: Option<&str>) -> Done<i64> {
    text.and_then(|text| text.parse().ok()).filter(|at| (0..=MAX_INTEGER).contains(at)).ok_or_else(|| fail(400, "Expected a time in ms"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_was_written_when_most_of_it_was() {
        let stroke = |at: Option<i64>| -> Item {
            let mut item = Map::from_iter([("kind".to_owned(), json!("pen"))]);
            if let Some(at) = at { item.insert("at".into(), at.into()); }
            item
        };
        assert_eq!(written(&[stroke(Some(30)), stroke(Some(10)), stroke(Some(20))], 5), Some(20));
        assert_eq!(written(&[stroke(None), stroke(Some(900))], 5), Some(900));
        assert_eq!(written(&[stroke(None)], 5), Some(5));
        let mut hers = stroke(Some(10));
        hers.insert("by".into(), json!("rika"));
        assert_eq!(written(&[hers], 5), None);
    }
}
