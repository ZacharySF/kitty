//! What was read of the handwriting on a drawing page (web/src/lib/ink/reader.svelte.ts reads it, `kitty.core.rika.hand` asks
//! the model): kept by the ids of its strokes and a hash of their ink, so a reading holds for as long as its ink is what was
//! read. All of it exists only while Settings → Rika → Handwriting is on.
//!
//! ```text
//! GET  /api/notes/pages/<n>/hand         {on, done, lines: [{id, strokes, text, latex, unsure}], dates, signs}
//! POST /api/notes/pages/<n>/hand         {lines: [{strokes, text, latex, unsure}], revision}: keeps readings; `revision`, up to
//!                                        which nothing is left to read, or null
//! POST /api/notes/pages/<n>/hand/settle  {id, latex, text, unsure, sign: {shape, choices, chosen}}: he chose
//! POST /api/notes/pages/<n>/hand/date    {stroke, kind, item}: a line under a date made an entry; {stroke}: it is taken back
//! GET  /api/notes/hand/next              {page}: the newest page with something left to read, or null
//! GET  /api/notes/hand/spot?line=<id>    {strokes, text, latex, elements}: the ink around a line, for a small picture
//! GET  /api/notes/hand/letters           {lines: [{text, latex, elements}]}: what was read last and has no open sign, with its
//!                                        ink. The signs of his script are taken from it (web/src/lib/ink/letters.ts); they are
//!                                        kept nowhere, so what is erased or on a deleted page is gone from them, too
//! ```

use std::collections::{HashMap, HashSet};
use std::path::Path;

use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use super::formulas::{elements, sides, touch};
use super::library::{properties, root_block};
use super::{bad, body_keys, integer, within, MAX_INTEGER};
use crate::ported::{db, fail, internal, Done};
use crate::search::text::{casefold, words};

type Item = Map<String, Value>;
const MOST_LINES: usize = 64;
const MOST_STROKES: usize = 2000;
const MOST_TEXT: usize = 8000;
/// The lines his script is taken from, and the pages they may be on.
const MOST_LETTERED: i64 = 160;
const MOST_PAGES: usize = 12;
/// How many pages a search shows.
const SHOWN: usize = 4;

/// `kitty.core.rika.hand.allowed`.
pub(crate) fn allowed(root: &Path) -> bool {
    std::fs::read(root.join(".private/rika/hand.json")).ok().and_then(|data| serde_json::from_slice::<Value>(&data).ok())
        .is_some_and(|value| value == json!({"handwriting": true}))
}

/// The ink of a page's strokes by their id, as it is hashed.
type Ink<'a> = HashMap<&'a str, String>;
fn ink_of<'a>(items: impl Iterator<Item = &'a Item>) -> Ink<'a> {
    items.filter(|item| matches!(item.get("kind").and_then(Value::as_str), Some("pen" | "highlighter")))
        .filter_map(|item| Some((item.get("id")?.as_str()?, match item.get("ink") { Some(Value::String(ink)) => ink.clone(), _ => item.get("points")?.to_string() }))).collect()
}

/// The hash of these strokes' ink; None when one of them is not there.
fn hash(ink: &Ink, strokes: &[String]) -> Option<String> {
    let mut sum = Sha256::new();
    for id in strokes {
        sum.update(ink.get(id.as_str())?.as_bytes());
        sum.update([0]);
    }
    Some(hex::encode(&sum.finalize()[..12]))
}

fn strings(value: &Value) -> Option<Vec<String>> {
    value.as_array()?.iter().map(|item| item.as_str().map(str::to_owned)).collect()
}

fn parsed(value: &Value) -> Done<Value> {
    serde_json::from_str(value.as_str().unwrap_or("")).map_err(|_| internal())
}

/// Says of every reading of a page whether its ink is still what was read. One whose ink is gone waits a day for an Undo.
fn check(conn: &Connection, page: &str, ink: &Ink) -> Done<()> {
    for row in db::rows(conn, "SELECT id,strokes,ink,gone_at FROM hand_lines WHERE page_id=?", [page])? {
        let holds = hash(ink, &strings(&parsed(&row["strokes"])?).unwrap_or_default()).is_some_and(|now| row["ink"] == now);
        if holds == row["gone_at"].is_null() {
            continue;
        }
        conn.execute(if holds { "UPDATE hand_lines SET gone_at=NULL WHERE id=?" } else { "UPDATE hand_lines SET gone_at=datetime('now') WHERE id=?" }, [row["id"].as_i64()])?;
    }
    conn.execute("DELETE FROM hand_lines WHERE page_id=? AND gone_at<datetime('now','-1 day')", [page])?;
    Ok(())
}

/// After a page was saved with `document`: the readings whose ink went with it, or came back.
pub(crate) fn saved(conn: &Connection, page: &str, document: &Item) -> Done<()> {
    if !db::exists(conn, "SELECT 1 FROM hand_lines WHERE page_id=?", [page])? {
        return Ok(());
    }
    check(conn, page, &ink_of(document.get("elements").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object)))
}

/// A page's block, its revision and everything on its canvas.
fn page_of(conn: &Connection, number: i64) -> Done<(String, i64, Vec<Item>)> {
    let page = root_block(conn, "page", number, "Page not found")?;
    let id = page["id"].as_str().ok_or_else(internal)?.to_owned();
    let revision = properties(&page)?.get("revision").and_then(Value::as_i64).unwrap_or(1);
    let canvas = db::row(conn, "SELECT id FROM blocks WHERE parent_id=? AND type='canvas' AND deleted_at IS NULL", [&id])?;
    Ok((id, revision, canvas.map(|row| elements(conn, &row["id"])).transpose()?.unwrap_or_default()))
}

/// The readings of a page that hold for its ink as it is.
pub(super) fn still(conn: &Connection, page: &str, items: &[Item]) -> Done<Vec<Value>> {
    check(conn, page, &ink_of(items.iter()))?;
    lines(conn, page)
}

fn lines(conn: &Connection, page: &str) -> Done<Vec<Value>> {
    db::rows(conn, "SELECT id,strokes,text,latex,unsure FROM hand_lines WHERE page_id=? AND gone_at IS NULL ORDER BY id", [page])?.into_iter()
        .map(|row| Ok(json!({"id": row["id"], "strokes": parsed(&row["strokes"])?, "text": row["text"], "latex": row["latex"], "unsure": parsed(&row["unsure"])?}))).collect()
}

/// The entries made by lines under dates that still stand in the calendar, each with its time now: a day, or an instant.
fn dates(conn: &Connection, page: &str) -> Done<Vec<Value>> {
    db::rows(conn, "SELECT d.stroke,d.kind,d.item,COALESCE(e.start,json_extract(t.data,'$.due')) AS start FROM hand_dates d \
                    LEFT JOIN calendar_events e ON d.kind='event' AND e.id=d.item AND e.deleted=0 LEFT JOIN calendar_tasks t ON d.kind='task' AND t.id=d.item AND t.deleted=0 \
                    WHERE d.page_id=? AND (e.id IS NOT NULL OR t.id IS NOT NULL)", [page])
        .map(|rows| rows.into_iter().map(Value::Object).collect())
}

fn nothing() -> Value {
    json!({"on": false, "done": true, "lines": [], "dates": [], "signs": []})
}

/// `GET /api/notes/pages/<n>/hand`.
pub fn of_page(conn: &Connection, root: &Path, number: i64) -> Done<Value> {
    if !allowed(root) {
        return Ok(nothing());
    }
    within(conn, true, || {
        let (page, revision, items) = page_of(conn, number)?;
        check(conn, &page, &ink_of(items.iter()))?;
        let signs = db::rows(conn, "SELECT shape,choices,chosen FROM hand_signs ORDER BY id DESC LIMIT 400", [])?.into_iter()
            .map(|row| Ok(json!({"shape": row["shape"], "choices": parsed(&row["choices"])?, "chosen": row["chosen"]}))).collect::<Done<Vec<_>>>()?;
        Ok(json!({"on": true, "done": db::exists(conn, "SELECT 1 FROM hand_pages WHERE page_id=? AND revision=?", params![page, revision])?,
                  "lines": lines(conn, &page)?, "dates": dates(conn, &page)?, "signs": signs}))
    })
}

fn on(root: &Path) -> Done<()> {
    if allowed(root) { Ok(()) } else { Err(fail(403, "Settings → Rika → Handwriting is off")) }
}

fn short<'a>(value: &'a Value, what: &str) -> Done<&'a str> {
    value.as_str().filter(|text| text.len() <= MOST_TEXT && !text.contains('\0')).ok_or_else(|| bad(format!("Expected {what}")))
}

fn unsure_text(value: &Value) -> Done<String> {
    let fine = value.as_array().is_some_and(|all| all.len() <= MOST_LINES && all.iter().all(|one| one.is_object()));
    let text = value.to_string();
    if fine && text.len() <= 64 * 1024 { Ok(text) } else { Err(bad("Expected the signs that are open")) }
}

/// `POST /api/notes/pages/<n>/hand`: keeps what was read. A line whose ink changed meanwhile is not kept; one that shares a
/// stroke with an older reading takes its place.
pub fn keep(conn: &Connection, root: &Path, number: i64, body: &Item) -> Done<Value> {
    body_keys(body, &["lines", "revision"], &["lines", "revision"])?;
    on(root)?;
    let given = body["lines"].as_array().filter(|lines| lines.len() <= MOST_LINES).ok_or_else(|| bad("Expected the lines that were read"))?;
    within(conn, true, || {
        let (page, revision, items) = page_of(conn, number)?;
        let ink = ink_of(items.iter());
        for line in given {
            let line = super::keys(line, &["strokes", "text", "latex", "unsure"], &["strokes", "text", "latex", "unsure"])?;
            let strokes = strings(&line["strokes"]).filter(|ids| (1..=MOST_STROKES).contains(&ids.len())).ok_or_else(|| bad("Expected the strokes of a line"))?;
            let latex = if line["latex"].is_null() { None } else { Some(short(&line["latex"], "LaTeX or null")?) };
            let (text, unsure) = (short(&line["text"], "the text of a line")?, unsure_text(&line["unsure"])?);
            let Some(now) = hash(&ink, &strokes) else { continue };
            let own: HashSet<&String> = strokes.iter().collect();
            for row in db::rows(conn, "SELECT id,strokes FROM hand_lines WHERE page_id=?", [&page])? {
                if strings(&parsed(&row["strokes"])?).unwrap_or_default().iter().any(|id| own.contains(id)) {
                    conn.execute("DELETE FROM hand_lines WHERE id=?", [row["id"].as_i64()])?;
                }
            }
            conn.execute("INSERT INTO hand_lines(page_id,strokes,ink,text,latex,unsure,read_at) VALUES(?,?,?,?,?,?,datetime('now'))",
                         params![page, serde_json::to_string(&strokes).map_err(|_| internal())?, now, text, latex, unsure])?;
        }
        if !body["revision"].is_null() && integer(&body["revision"], 1, MAX_INTEGER)? == revision {
            conn.execute("INSERT INTO hand_pages(page_id,revision) VALUES(?,?) ON CONFLICT(page_id) DO UPDATE SET revision=excluded.revision", params![page, revision])?;
        }
        Ok(json!({"lines": lines(conn, &page)?}))
    })
}

/// `POST /api/notes/pages/<n>/hand/settle`: a sign he was asked about. Its shape is kept, so that the next one like it is known.
pub fn settle(conn: &Connection, root: &Path, number: i64, body: &Item) -> Done<Value> {
    let fields = ["id", "latex", "text", "unsure", "sign"];
    body_keys(body, &fields, &fields)?;
    on(root)?;
    let sign = super::keys(&body["sign"], &["shape", "choices", "chosen"], &["shape", "choices", "chosen"])?;
    let mut choices = strings(&sign["choices"]).filter(|all| all.len() == 2).ok_or_else(|| bad("Expected the two choices"))?;
    let (shape, chosen) = (short(&sign["shape"], "a shape")?, short(&sign["chosen"], "what was chosen")?);
    if !choices.iter().any(|one| one == chosen) {
        return Err(bad("Expected one of the choices"));
    }
    choices.sort();
    let (latex, text, unsure) = (short(&body["latex"], "LaTeX")?, short(&body["text"], "the text of a line")?, unsure_text(&body["unsure"])?);
    within(conn, true, || {
        let page = root_block(conn, "page", number, "Page not found")?;
        let page = page["id"].as_str().ok_or_else(internal)?;
        if conn.execute("UPDATE hand_lines SET latex=?,text=?,unsure=? WHERE id=? AND page_id=?", params![latex, text, unsure, integer(&body["id"], 1, MAX_INTEGER)?, page])? == 0 {
            return Err(fail(404, "This line was read anew"));
        }
        if !shape.is_empty() {
            conn.execute("INSERT INTO hand_signs(shape,choices,chosen) VALUES(?,?,?)", params![shape, serde_json::to_string(&choices).map_err(|_| internal())?, chosen])?;
        }
        Ok(json!({"ok": true}))
    })
}

/// `POST /api/notes/pages/<n>/hand/date`: the entry a line under a date made, or with the stroke alone that it was taken back.
pub fn date(conn: &Connection, root: &Path, number: i64, body: &Item) -> Done<Value> {
    body_keys(body, &["stroke", "kind", "item"], &["stroke"])?;
    on(root)?;
    let stroke = short(&body["stroke"], "a stroke")?;
    within(conn, true, || {
        let page = root_block(conn, "page", number, "Page not found")?;
        let page = page["id"].as_str().ok_or_else(internal)?;
        conn.execute("DELETE FROM hand_dates WHERE page_id=? AND stroke=?", [page, stroke])?;
        if let Some(item) = body.get("item") {
            let kind = body.get("kind").and_then(Value::as_str).filter(|kind| matches!(*kind, "event" | "task")).ok_or_else(|| bad("An entry is an event or a task"))?;
            conn.execute("INSERT INTO hand_dates(page_id,stroke,kind,item) VALUES(?,?,?,?)", [page, stroke, kind, short(item, "an entry")?])?;
        }
        Ok(json!({"dates": dates(conn, page)?}))
    })
}

/// `GET /api/notes/hand/next`: the page last written on that has strokes and is not read up to its revision.
pub fn next(conn: &Connection, root: &Path) -> Done<Value> {
    if !allowed(root) {
        return Ok(json!({"page": null}));
    }
    for table in ["hand_lines", "hand_pages", "hand_dates", "hand_answers", "hand_rewritten", "hand_problems"] {
        conn.execute(&format!("DELETE FROM {table} WHERE page_id NOT IN (SELECT id FROM blocks WHERE type='page')"), [])?;
    }
    let row = db::row(conn, "SELECT json_extract(r.properties,'$.number') AS page FROM blocks r WHERE r.type='page' AND r.parent_id IS NULL AND r.deleted_at IS NULL \
                             AND EXISTS(SELECT 1 FROM blocks c JOIN blocks i ON i.parent_id=c.id AND i.type='ink' AND i.deleted_at IS NULL WHERE c.parent_id=r.id AND c.type='canvas' AND c.deleted_at IS NULL) \
                             AND NOT EXISTS(SELECT 1 FROM hand_pages h WHERE h.page_id=r.id AND h.revision=json_extract(r.properties,'$.revision')) \
                             ORDER BY r.updated_at DESC, r.id LIMIT 1", [])?;
    Ok(json!({"page": row.map_or(Value::Null, |row| row["page"].clone())}))
}

/// `GET /api/notes/hand/letters`.
pub fn letters(conn: &Connection, root: &Path) -> Done<Value> {
    on(root)?;
    let mut found = Vec::new();
    let mut held: HashMap<String, HashMap<String, Item>> = HashMap::new();
    for row in db::rows(conn, "SELECT l.strokes,l.text,l.latex,r.id AS page,c.id AS canvas FROM hand_lines l JOIN blocks r ON r.id=l.page_id \
                               JOIN blocks c ON c.parent_id=r.id AND c.type='canvas' AND c.deleted_at IS NULL \
                               WHERE l.gone_at IS NULL AND l.text<>'' AND l.unsure='[]' AND r.deleted_at IS NULL ORDER BY l.id DESC LIMIT ?", [MOST_LETTERED])? {
        let page = row["page"].as_str().ok_or_else(internal)?;
        if !held.contains_key(page) {
            // The lines of a page come together; more pages than this say nothing new about a hand.
            if held.len() == MOST_PAGES {
                continue;
            }
            let items = elements(conn, &row["canvas"])?.into_iter().filter_map(|item| Some((item.get("id")?.as_str()?.to_owned(), item))).collect();
            held.insert(page.to_owned(), items);
        }
        let own: Vec<&Item> = strings(&parsed(&row["strokes"])?).unwrap_or_default().iter().filter_map(|id| held[page].get(id)).collect();
        found.push(json!({"text": row["text"], "latex": row["latex"], "elements": own}));
    }
    Ok(json!({"lines": found}))
}

/// `GET /api/notes/hand/spot?line=<id>`: a line with the ink around it.
pub fn spot(conn: &Connection, root: &Path, line: Option<&str>) -> Done<Value> {
    on(root)?;
    let gone = || fail(404, "This line is gone");
    let line: i64 = line.and_then(|text| text.parse().ok()).ok_or_else(|| bad("Name the line"))?;
    let row = db::row(conn, "SELECT l.strokes,l.text,l.latex,json_extract(r.properties,'$.number') AS page FROM hand_lines l JOIN blocks r ON r.id=l.page_id WHERE l.id=? AND l.gone_at IS NULL AND r.deleted_at IS NULL", [line])?.ok_or_else(gone)?;
    let strokes = strings(&parsed(&row["strokes"])?).unwrap_or_default();
    let (_, _, items) = page_of(conn, row["page"].as_i64().ok_or_else(internal)?)?;
    let own: HashSet<&str> = strokes.iter().map(String::as_str).collect();
    let room = items.iter().filter(|item| item.get("id").and_then(Value::as_str).is_some_and(|id| own.contains(id))).filter_map(sides)
        .reduce(|a, b| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])]).ok_or_else(gone)?;
    // What a small picture can show of the page around it.
    let (w, h) = (room[2] - room[0], room[3] - room[1]);
    let by = (w * 0.3).max(h);
    let seen = [room[0] - by, room[1] - by, room[2] + by, room[3] + by];
    let near: Vec<&Item> = items.iter().filter(|item| matches!(item.get("kind").and_then(Value::as_str), Some("pen" | "highlighter")) && sides(item).is_some_and(|own| touch(seen, own))).collect();
    Ok(json!({"strokes": strokes, "text": row["text"], "latex": row["latex"], "elements": near}))
}

/// Whether what was read has what is looked for: each word begins one of its words, or all of it stands somewhere in it.
fn finds(text: &str, asked: &[String], whole: &str) -> bool {
    let own = words(text);
    !asked.is_empty() && asked.iter().all(|word| own.iter().any(|one| one.starts_with(word.as_str()))) || (whole.chars().count() >= 3 && casefold(text).contains(whole))
}

/// The handwriting that has `text`, one line a page, the page last written on first: `[{line, page, title, text}]`. A few
/// thousand short lines are looked through faster than an index of them is kept.
pub(crate) fn search(conn: &Connection, text: &str) -> Done<Vec<Value>> {
    let (asked, whole) = (words(text), casefold(crate::search::text::strip(text)));
    let mut statement = conn.prepare("SELECT l.id,l.text,l.page_id,r.text,json_extract(r.properties,'$.number') FROM hand_lines l JOIN blocks r ON r.id=l.page_id \
                                             WHERE l.gone_at IS NULL AND l.text<>'' AND r.deleted_at IS NULL ORDER BY r.updated_at DESC, l.id")?;
    let mut rows = statement.query([])?;
    let (mut found, mut pages) = (Vec::new(), HashSet::new());
    while let Some(row) = rows.next()? {
        let own: String = row.get(1)?;
        if !finds(&own, &asked, &whole) || !pages.insert(row.get::<_, String>(2)?) {
            continue;
        }
        found.push(json!({"line": row.get::<_, i64>(0)?, "page": row.get::<_, i64>(4)?, "title": row.get::<_, String>(3)?, "text": own}));
        if found.len() == SHOWN {
            break;
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_word_is_found_by_its_beginning_and_a_part_of_it_from_three_letters_on() {
        let has = |text: &str, asked: &str| finds(text, &words(asked), &casefold(asked));
        assert!(has("Late credit 3 pm", "late"));
        assert!(has("Late credit 3 pm", "cred la"));
        assert!(has("Late credit 3 pm", "redit"));
        assert!(!has("Late credit 3 pm", "ed"));
        assert!(!has("Late credit 3 pm", "late fee"));
        assert!(!has("Late credit 3 pm", ""));
    }

    #[test]
    fn another_ink_is_another_hash_and_a_missing_stroke_has_none() {
        let items = [json!({"id": "a", "kind": "pen", "ink": "AAA"}), json!({"id": "b", "kind": "pen", "points": [[0, 0, 1]]}), json!({"id": "c", "kind": "text"})];
        let page = |items: &[Value]| -> Vec<Item> { items.iter().filter_map(|item| item.as_object().cloned()).collect() };
        let first = page(&items);
        let both = ["a".to_owned(), "b".to_owned()];
        let was = hash(&ink_of(first.iter()), &both);
        assert!(was.is_some());
        assert_eq!(hash(&ink_of(first.iter()), &["c".to_owned()]), None);
        let moved = page(&[json!({"id": "a", "kind": "pen", "x": 40, "ink": "AAA"}), items[1].clone()]);
        assert_eq!(hash(&ink_of(moved.iter()), &both), was);
        let other = page(&[json!({"id": "a", "kind": "pen", "ink": "AAB"}), items[1].clone()]);
        assert_ne!(hash(&ink_of(other.iter()), &both), was);
    }
}
