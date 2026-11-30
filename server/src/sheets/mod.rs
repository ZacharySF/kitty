//! Sheets (`kitty.core.sheets` `read` and `write` in Python): the list, the templates, one
//! sheet, and `POST /api/sheets/<op>` for every op of `sheets.WRITES`. Every write is a block
//! transaction (crate::blocks::sheet). Importing (`POST /api/sheets/import[/preview]`) and
//! exporting (`GET /api/sheets/<n>/export.{csv,xlsx}`) stay with the Python worker.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{json, Map, Value};

use crate::blocks::sheet;
use crate::ported::{fail, internal, Call, Ctx, Done, Group};

pub static GROUP: Group = Group { owns, module: Some("workspace"), answer };

static ONE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/sheets/([1-9][0-9]{0,15})$").expect("valid"));
static SUBJECT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[1-9][0-9]{0,15}$").expect("valid"));
/// `WRITES`: each op's allowed and required body fields.
const WRITES: [(&str, &[&str], &[&str]); 12] = [
    ("create", &["title", "subject_id", "columns", "template"], &[]),
    ("save", &["id", "revision", "title", "subject_id"], &["id", "revision"]),
    ("delete", &["id", "revision"], &["id", "revision"]),
    ("quant", &[], &[]),
    ("columns/add", &["id", "revision", "name", "type", "default", "after"], &["id", "revision", "name", "type"]),
    ("columns/save", &["id", "revision", "column", "name", "type", "default"], &["id", "revision", "column"]),
    ("columns/delete", &["id", "revision", "column"], &["id", "revision", "column"]),
    ("columns/move", &["id", "revision", "column", "after"], &["id", "revision", "column", "after"]),
    ("rows/add", &["id", "revision", "cells", "after"], &["id", "revision"]),
    ("rows/save", &["id", "revision", "row", "cells"], &["id", "revision", "row", "cells"]),
    ("rows/delete", &["id", "revision", "row"], &["id", "revision", "row"]),
    ("rows/move", &["id", "revision", "row", "after"], &["id", "revision", "row", "after"]),
];

type Write = (&'static str, &'static [&'static str], &'static [&'static str]);

fn write_of(path: &str) -> Option<&'static Write> {
    let operation = path.strip_prefix("/api/sheets/")?;
    WRITES.iter().find(|(name, _, _)| *name == operation)
}

fn owns(path: &str, mutation: bool) -> bool {
    if mutation {
        return write_of(path).is_some();
    }
    path == "/api/sheets" || path == "/api/sheets/templates" || ONE.is_match(path)
}

/// `sheets.read`.
fn answer(ctx: &Ctx, call: &Call) -> Done<Option<Value>> {
    if let Some(body) = call.body {
        return write(ctx, call.path, body);
    }
    if call.path == "/api/sheets" {
        if !call.only(&["subject_id"]) {
            return Err(fail(400, "Sheets are filtered only by subject_id"));
        }
        let subject = match call.get("subject_id") {
            None => None,
            Some(text) if SUBJECT.is_match(text) => Some(text.parse::<i64>().map_err(|_| internal())?),
            Some(_) => return Err(fail(400, "Expected a study subject ID")),
        };
        return Ok(Some(json!({"sheets": sheet::list(ctx.conn, subject)?})));
    }
    if call.path == "/api/sheets/templates" {
        call.no_query()?;
        return Ok(Some(json!({"templates": sheet::templates()})));
    }
    let Some(found) = ONE.captures(call.path) else { return Ok(None) };
    call.no_query()?;
    // Sixteen digits at most, so it fits; `sheets.get` refuses a number past 2**53 - 1.
    let number: i64 = found[1].parse().map_err(|_| internal())?;
    Ok(Some(sheet::get(ctx.conn, &Value::from(number))?))
}

/// `sheets.write`.
fn write(ctx: &Ctx, path: &str, body: &Map<String, Value>) -> Done<Option<Value>> {
    let Some((operation, allowed, required)) = write_of(path) else { return Ok(None) };
    if body.keys().any(|key| !allowed.contains(&key.as_str())) || required.iter().any(|key| !body.contains_key(*key)) {
        return Err(fail(400, "Unexpected or missing sheet fields"));
    }
    let conn = ctx.conn;
    let given = |key: &str| body.get(key);
    if *operation == "create" {
        return Ok(Some(sheet::create(conn, given("title"), given("subject_id"), given("columns"), given("template"))?));
    }
    if *operation == "quant" {
        return Ok(Some(sheet::setup_quant(conn)?));
    }
    let (number, revision) = (&body["id"], &body["revision"]);
    Ok(Some(match *operation {
        "save" => sheet::save(conn, number, revision, given("title"), given("subject_id"))?,
        "delete" => {
            sheet::delete(conn, number, revision)?;
            json!({"ok": true})
        }
        "columns/add" => sheet::add_column(conn, number, revision, &body["name"], &body["type"], given("default"), given("after"))?,
        "columns/save" => sheet::save_column(conn, number, revision, &body["column"], given("name"), given("type"), given("default"))?,
        "columns/delete" => sheet::delete_column(conn, number, revision, &body["column"])?,
        "columns/move" => sheet::move_column(conn, number, revision, &body["column"], &body["after"])?,
        "rows/add" => sheet::add_row(conn, number, revision, given("cells"), given("after"))?,
        "rows/save" => sheet::save_row(conn, number, revision, &body["row"], &body["cells"])?,
        "rows/delete" => sheet::delete_row(conn, number, revision, &body["row"])?,
        _ => sheet::move_row(conn, number, revision, &body["row"], &body["after"])?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_front_owns_reads_and_writes_but_not_import_or_export() {
        assert!(owns("/api/sheets", false) && owns("/api/sheets/templates", false) && owns("/api/sheets/12", false));
        assert!(owns("/api/sheets/create", true) && owns("/api/sheets/rows/move", true) && owns("/api/sheets/quant", true));
        assert!(!owns("/api/sheets/12/export.csv", false) && !owns("/api/sheets/12/export.xlsx", false));
        assert!(!owns("/api/sheets/import", true) && !owns("/api/sheets/import/preview", true));
        assert!(!owns("/api/sheets/0", false) && !owns("/api/sheets/abc", false) && !owns("/api/sheets/create", false));
        assert!(!owns("/api/sheets", true) && !owns("/api/sheets/12", true));
    }
}
