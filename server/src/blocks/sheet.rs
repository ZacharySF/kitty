//! Sheets (`kitty.core.sheets`): typed spreadsheets as block trees, read and written through
//! the shared block engine. A sheet is a `sheet` root addressed by its integer `number`; its
//! properties hold the ordered `columns`, the `revision`, an optional `subject_id` and the
//! `template` it came from. Each row is a `sheet_row` child whose `cells` map column IDs to
//! values and whose text is its cells joined in column order. Every write is one block
//! transaction checked against the sheet's revision (409 when stale).

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;
use rusqlite::Connection;
use serde_json::{json, Map, Number, Value};

use crate::ported::{db, fail, internal, py, time, Done};
use super::{actor::Actor, api::transaction, doc::refuse, store};

type Row = Map<String, Value>;

const TYPES: [&str; 3] = ["text", "number", "date"];
const MAX_TITLE: usize = 200;
const MAX_NAME: usize = 100;
const MAX_CELL: usize = 4000;
const MAX_COLUMNS: usize = 50;
const MAX_ROWS: i64 = 5000;
const MAX_INT: i64 = 1 << 53;
/// Joins a row's cells into its block text (what search and links read).
const SEPARATOR: &str = " \u{b7} ";
const DEFAULT_COLUMNS: [(&str, &str, Option<&str>); 2] = [("Name", "text", None), ("Notes", "text", None)];
/// A built-in template: id, name, description and columns (name, type, default).
struct Template {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    columns: &'static [(&'static str, &'static str, Option<&'static str>)],
}
const TEMPLATES: [Template; 1] = [Template {
    id: "tricks",
    name: "Tricks & patterns log",
    description: "One row per problem: where it came from, when you logged it and the trick that cracked it.",
    columns: &[("Problem number", "text", None), ("Problem set", "text", None), ("Date logged", "date", Some("today")),
               ("Trick", "text", None), ("Other notes", "text", None)],
}];
const QUANT_SUBJECT: &str = "Quant";
const QUANT_SHEET: &str = "Tricks & patterns";
const QUANT_TEMPLATE: &str = "tricks";
const CONFLICT: &str = "This sheet changed in another window; reload it before saving.";
const SELECT: &str = "SELECT * FROM blocks WHERE type='sheet' AND parent_id IS NULL AND deleted_at IS NULL";
static DATE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$").expect("valid"));
static NUMBER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$").expect("valid"));
static THOUSANDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[+-]?[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]*)?$").expect("valid"));

// ------------------------------------------------------------------------------ values

/// `value.strip(" \t\r\n")`.
fn space_strip(text: &str) -> &str {
    text.trim_matches([' ', '\t', '\r', '\n'])
}

/// `number_text` of a float: `format(Decimal(repr(value)), "f")` without a trailing `.0`.
fn float_text(value: f64) -> String {
    let exp_form = format!("{value:e}");
    let (mantissa, exponent) = exp_form.split_once('e').expect("{:e} has an exponent");
    let exponent: i64 = exponent.parse().expect("an integer exponent");
    let sign = if mantissa.starts_with('-') { "-" } else { "" };
    let digits: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let point = exponent + 1;
    let body = if point <= 0 {
        format!("0.{}{digits}", "0".repeat(point.unsigned_abs() as usize))
    } else if point as usize >= digits.len() {
        format!("{digits}{}", "0".repeat(point as usize - digits.len()))
    } else {
        format!("{}.{}", &digits[..point as usize], &digits[point as usize..])
    };
    format!("{sign}{body}")
}

/// `number_text`: a number as a cell shows it, integers plainly, other numbers in shortest positional form.
pub fn number_text(value: &Number) -> String {
    match (value.as_i64(), value.as_u64()) {
        (Some(whole), _) => whole.to_string(),
        (_, Some(whole)) => whole.to_string(),
        _ => float_text(value.as_f64().unwrap_or(0.0)),
    }
}

/// `_whole`: an integral float within 2**53 as an integer.
fn whole(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() <= MAX_INT as f64 {
        Value::from(value as i64)
    } else {
        Number::from_f64(value).map_or(Value::Null, Value::Number)
    }
}

/// `parse_number`: a JSON number or numeric text (`1,234.5`, `-3e2`) as a cell number, or None.
pub fn parse_number(value: &Value) -> Option<Value> {
    match value {
        Value::Number(number) => {
            if let Some(integer) = number.as_i64() {
                return Some(if integer.unsigned_abs() <= MAX_INT as u64 { Value::from(integer) } else { whole(integer as f64) });
            }
            if let Some(integer) = number.as_u64() {
                return Some(whole(integer as f64));
            }
            number.as_f64().filter(|float| float.is_finite()).map(whole)
        }
        Value::String(text) => {
            let text = space_strip(text);
            let joined;
            let text = if THOUSANDS.is_match(text) {
                joined = text.replace(',', "");
                joined.as_str()
            } else {
                text
            };
            if !NUMBER.is_match(text) {
                return None;
            }
            let unsigned = text.trim_start_matches(['+', '-']);
            if !unsigned.is_empty() && unsigned.bytes().all(|b| b.is_ascii_digit()) {
                if let Ok(integer) = text.parse::<i128>() {
                    if integer.unsigned_abs() <= MAX_INT as u128 {
                        return Some(Value::from(integer as i64));
                    }
                }
                // `float(int(text))`: the correctly rounded float of the digits.
                return text.parse::<f64>().ok().filter(|float| float.is_finite()).map(whole);
            }
            text.parse::<f64>().ok().filter(|float| float.is_finite()).map(whole)
        }
        _ => None,
    }
}

/// `parse_date`: `YYYY-MM-DD` text naming a real day (surrounding spaces allowed), or None.
pub fn parse_date(value: &Value) -> Option<String> {
    let text = space_strip(value.as_str()?);
    if !DATE.is_match(text) {
        return None;
    }
    time::Date::parse_dashed(text).map(time::Date::iso)
}

fn text_of<'a>(column: &'a Value, key: &str) -> Done<&'a str> {
    column.get(key).and_then(Value::as_str).ok_or_else(internal)
}

/// `_cell`: one validated cell value for `column`, or None to clear the cell.
fn cell(column: &Value, value: &Value) -> Done<Option<Value>> {
    if value.is_null() {
        return Ok(None);
    }
    let (kind, name) = (text_of(column, "type")?, text_of(column, "name")?);
    if kind == "text" {
        if let Value::Number(_) = value {
            let number = parse_number(value).ok_or_else(|| refuse(format!("{name} must be text")))?;
            return Ok(Some(Value::String(display(&number)?)));
        }
        let text = value.as_str().filter(|text| !text.contains('\0')).ok_or_else(|| refuse(format!("{name} must be text")))?;
        if py::len(text) > MAX_CELL {
            return Err(refuse(format!("Cells are limited to {MAX_CELL} characters")));
        }
        return Ok((!text.is_empty()).then(|| value.clone()));
    }
    if value.as_str().is_some_and(|text| space_strip(text).is_empty()) {
        return Ok(None);
    }
    if kind == "number" {
        return parse_number(value).map(Some).ok_or_else(|| refuse(format!("{name} must be a number")));
    }
    parse_date(value).map(|day| Some(Value::String(day))).ok_or_else(|| refuse(format!("{name} must be a date (YYYY-MM-DD)")))
}

/// `_display`: a cell as its row text shows it.
fn display(value: &Value) -> Done<String> {
    match value {
        Value::String(text) => Ok(text.clone()),
        Value::Number(number) => Ok(number_text(number)),
        Value::Bool(flag) => Ok(if *flag { "True" } else { "False" }.into()),
        _ => Err(internal()),
    }
}

/// `row_text`: a row's block text, its cells in column order.
fn row_text(columns: &[Value], cells: &Row) -> Done<String> {
    let mut parts = Vec::new();
    for column in columns {
        if let Some(value) = cells.get(text_of(column, "id")?) {
            parts.push(display(value)?);
        }
    }
    Ok(parts.join(SEPARATOR))
}

// -------------------------------------------------------------------------- validation

fn id(value: &Value) -> Done<i64> {
    py::int(value).filter(|n| (1..MAX_INT).contains(n)).ok_or_else(|| refuse("Expected a sheet ID"))
}

fn title(value: &Value) -> Done<String> {
    value.as_str().filter(|s| !s.contains('\0') && !py::strip(s).is_empty() && py::len(s) <= MAX_TITLE)
        .map(|s| py::strip(s).to_owned())
        .ok_or_else(|| refuse(format!("Sheet title must be text of 1\u{2013}{MAX_TITLE} characters")))
}

fn name(value: &Value) -> Done<String> {
    value.as_str().filter(|s| !s.contains('\0') && !py::strip(s).is_empty() && py::len(s) <= MAX_NAME)
        .map(|s| py::strip(s).to_owned())
        .ok_or_else(|| refuse(format!("Column name must be text of 1\u{2013}{MAX_NAME} characters")))
}

fn kind(value: &Value) -> Done<&'static str> {
    TYPES.into_iter().find(|kind| value.as_str() == Some(*kind))
        .ok_or_else(|| refuse(format!("Column type must be one of {}", TYPES.join(", "))))
}

fn default(value: &Value, kind: &str) -> Done<Value> {
    if value.is_null() {
        return Ok(Value::Null);
    }
    if value.as_str() != Some("today") {
        return Err(refuse("A column default is today or null"));
    }
    if kind != "date" {
        return Err(refuse("Only date columns default to today"));
    }
    Ok(value.clone())
}

fn subject(conn: &Connection, value: &Value) -> Done<Value> {
    if value.is_null() {
        return Ok(Value::Null);
    }
    let found = py::int(value).filter(|n| (1..MAX_INT).contains(n)).ok_or_else(|| refuse("Expected a study subject ID"))?;
    if !db::exists(conn, "SELECT 1 FROM study_subjects WHERE id=?", [found])? {
        return Err(fail(404, "Study subject not found"));
    }
    Ok(Value::from(found))
}

fn unique(columns: &[Value], name: &str, skip: Option<&Value>) -> Done<()> {
    let wanted = name.to_lowercase();
    for column in columns {
        if text_of(column, "name")?.to_lowercase() == wanted && skip.is_none_or(|skip| !py::eq(&column["id"], skip)) {
            return Err(refuse(format!("A column is already called {name}")));
        }
    }
    Ok(())
}

fn column_id() -> Done<String> {
    Ok(format!("c{}", &store::uuid4()?[..8]))
}

/// `_columns`: new columns from `[{name, type, default?}]`.
fn new_columns(value: &Value) -> Done<Vec<Value>> {
    const BAD: &str = "Columns must be a list of {name, type}";
    let specs = value.as_array().filter(|list| !list.is_empty()).ok_or_else(|| refuse(BAD))?;
    if specs.len() > MAX_COLUMNS {
        return Err(refuse(format!("A sheet has at most {MAX_COLUMNS} columns")));
    }
    let mut made = Vec::new();
    for spec in specs {
        let spec = spec.as_object()
            .filter(|m| m.keys().all(|k| ["name", "type", "default"].contains(&k.as_str())) && m.contains_key("name") && m.contains_key("type"))
            .ok_or_else(|| refuse(BAD))?;
        let (name, kind) = (name(&spec["name"])?, kind(&spec["type"])?);
        unique(&made, &name, None)?;
        let column = column_id()?;
        let default = default(spec.get("default").unwrap_or(&Value::Null), kind)?;
        made.push(json!({"id": column, "name": name, "type": kind, "default": default}));
    }
    Ok(made)
}

/// `_cells`.
fn cells_of(value: Option<&Value>) -> Done<Row> {
    match value {
        None | Some(Value::Null) => Ok(Map::new()),
        Some(Value::Object(map)) => Ok(map.clone()),
        Some(_) => Err(refuse("Cells must be an object of column IDs")),
    }
}

/// `_typed`: validated cells (column ID -> value; null clears) against `columns`.
fn typed(columns: &[Value], cells: &Row) -> Done<Row> {
    let mut result = Map::new();
    for (key, value) in cells {
        let column = columns.iter().find(|column| column["id"] == *key).ok_or_else(|| refuse(format!("Unknown column {key}")))?;
        result.insert(key.clone(), cell(column, value)?.unwrap_or(Value::Null));
    }
    Ok(result)
}

// ------------------------------------------------------------------------------- reads

fn props(row: &Row) -> Done<Row> {
    serde_json::from_str(row.get("properties").and_then(Value::as_str).ok_or_else(internal)?).map_err(|_| internal())
}

fn columns_of(props: &Row) -> Done<Vec<Value>> {
    props.get("columns").and_then(Value::as_array).cloned().ok_or_else(internal)
}

fn row_cells(row: &Row) -> Done<Row> {
    Ok(match props(row)?.remove("cells") {
        Some(Value::Object(cells)) => cells,
        Some(value) if !py::truthy(&value) => Map::new(),
        None => Map::new(),
        Some(_) => return Err(internal()),
    })
}

fn subject_names(conn: &Connection) -> Done<Vec<(i64, Value)>> {
    db::rows(conn, "SELECT id, name FROM study_subjects", [])?.into_iter()
        .map(|row| Ok((row["id"].as_i64().ok_or_else(internal)?, row["name"].clone()))).collect()
}

fn head(row: &Row, names: &[(i64, Value)]) -> Done<Row> {
    let props = props(row)?;
    let stored = props.get("subject_id").cloned().unwrap_or(Value::Null);
    let found = names.iter().find(|(key, _)| py::eq_int(&stored, *key));
    let field = |name: &str| props.get(name).cloned().ok_or_else(internal);
    let Value::Object(head) = json!({
        "id": field("number")?, "title": row["text"], "subject_id": if found.is_some() { stored } else { Value::Null },
        "subject": found.map_or(Value::Null, |(_, name)| name.clone()), "template": props.get("template").cloned().unwrap_or(Value::Null),
        "revision": field("revision")?, "created_at": row["created_at"], "updated_at": row["updated_at"],
    }) else { unreachable!() };
    Ok(head)
}

fn column_out(column: &Value) -> Value {
    json!({"id": column["id"], "name": column["name"], "type": column["type"], "default": column.get("default").cloned().unwrap_or(Value::Null)})
}

fn rows(conn: &Connection, root: &Value) -> Done<Vec<Row>> {
    db::rows(conn, "SELECT * FROM blocks WHERE parent_id=? AND type='sheet_row' AND deleted_at IS NULL ORDER BY order_key, id", [db::bind(root)?])
}

/// `list_sheets`: live sheets, most recently edited first; `subject_id` keeps one class's.
pub fn list(conn: &Connection, subject_id: Option<i64>) -> Done<Vec<Value>> {
    let (names, counts, found) = transaction(conn, false, || {
        let names = subject_names(conn)?;
        let mut counts = HashMap::new();
        for row in db::rows(conn, "SELECT parent_id, COUNT(*) AS count FROM blocks WHERE type='sheet_row' AND deleted_at IS NULL \
                                   AND parent_id IN (SELECT id FROM blocks WHERE type='sheet' AND parent_id IS NULL) GROUP BY parent_id", [])? {
            counts.insert(row["parent_id"].as_str().ok_or_else(internal)?.to_owned(), row["count"].clone());
        }
        let found = db::rows(conn, &format!("{SELECT} ORDER BY updated_at DESC, json_extract(properties,'$.number') DESC"), [])?;
        Ok((names, counts, found))
    })?;
    let mut listed = Vec::new();
    for row in found {
        let mut summary = head(&row, &names)?;
        if subject_id.is_some_and(|wanted| !py::eq_int(&summary["subject_id"], wanted)) {
            continue;
        }
        summary.insert("column_count".into(), columns_of(&props(&row)?)?.len().into());
        let id = row["id"].as_str().ok_or_else(internal)?;
        summary.insert("row_count".into(), counts.get(id).cloned().unwrap_or(Value::from(0)));
        listed.push(Value::Object(summary));
    }
    Ok(listed)
}

fn block(conn: &Connection, number: &Value) -> Done<Row> {
    db::row(conn, &format!("{SELECT} AND json_extract(properties,'$.number')=?"), [id(number)?])?
        .ok_or_else(|| fail(404, "Sheet not found"))
}

fn full(conn: &Connection, row: &Row) -> Done<Value> {
    let columns = columns_of(&props(row)?)?;
    let known: HashSet<&str> = columns.iter().map(|column| text_of(column, "id")).collect::<Done<_>>()?;
    let mut listed = Vec::new();
    for item in rows(conn, &row["id"])? {
        let cells: Row = row_cells(&item)?.into_iter().filter(|(key, _)| known.contains(key.as_str())).collect();
        listed.push(json!({"id": item["id"], "cells": cells, "created_at": item["created_at"], "updated_at": item["updated_at"]}));
    }
    let mut out = head(row, &subject_names(conn)?)?;
    out.insert("columns".into(), columns.iter().map(column_out).collect::<Vec<_>>().into());
    out.insert("rows".into(), listed.into());
    Ok(Value::Object(out))
}

/// `get`: one sheet, its head, `columns` and `rows` in order.
pub fn get(conn: &Connection, number: &Value) -> Done<Value> {
    transaction(conn, false, || full(conn, &block(conn, number)?))
}

/// `templates`: the built-in templates.
pub fn templates() -> Value {
    TEMPLATES.iter().map(|item| json!({"id": item.id, "name": item.name, "description": item.description,
        "columns": item.columns.iter().map(|(name, kind, default)| json!({"name": name, "type": kind, "default": default})).collect::<Vec<_>>()}))
        .collect::<Vec<_>>().into()
}

// ------------------------------------------------------------------------------ writes

fn apply(conn: &Connection, ops: Vec<Value>) -> Done<()> {
    store::transact(conn, &Value::Array(ops), None, None, false, &Actor::user())?;
    Ok(())
}

/// `_current`: the sheet at the revision the caller read, and that revision.
fn current(conn: &Connection, number: &Value, revision: &Value) -> Done<(Row, i64)> {
    let row = block(conn, number)?;
    let stored = props(&row)?.get("revision").cloned().ok_or_else(internal)?;
    match py::int(revision) {
        Some(read) if py::eq_int(&stored, read) => Ok((row, read)),
        _ => Err(fail(409, CONFLICT)),
    }
}

/// `date.today()`: this computer's date (the test clock's reading in tests).
fn today() -> Done<String> {
    let micros = time::Dt::now_utc().utc();
    let stamp = jiff::Timestamp::from_microsecond(micros).map_err(|_| internal())?;
    let date = stamp.to_zoned(jiff::tz::TimeZone::system()).date();
    Ok(format!("{:04}-{:02}-{:02}", date.year(), date.month(), date.day()))
}

/// `_filled`: new-row cells plus each `today` date default the cells do not name.
fn filled(columns: &[Value], cells: &Row) -> Done<Row> {
    let mut out: Row = cells.iter().filter(|(_, value)| !value.is_null()).map(|(key, value)| (key.clone(), value.clone())).collect();
    for column in columns {
        let key = text_of(column, "id")?;
        if column.get("default").and_then(Value::as_str) == Some("today") && !cells.contains_key(key) {
            out.insert(key.to_owned(), today()?.into());
        }
    }
    Ok(out)
}

/// `_row_op`: insert one row (`after`: None at the end, Some(null) first, Some(id) after that row).
fn row_op(root: &Value, columns: &[Value], cells: Row, after: Option<Value>) -> Done<Value> {
    let bid = store::uuid4()?;
    let Value::Object(mut op) = json!({"op": "insert", "id": bid, "type": "sheet_row", "parent": root,
                                       "text": row_text(columns, &cells)?, "props": {"cells": cells}}) else { unreachable!() };
    if let Some(after) = after {
        op.insert("after".into(), after);
    }
    Ok(Value::Object(op))
}

/// `_converted`: a cell as a column of `kind` holds it, or None when it cannot become one.
fn converted(value: &Value, kind: &str) -> Done<Option<Value>> {
    Ok(match kind {
        "text" => Some(Value::String(display(value)?)),
        "number" => if value.is_string() { parse_number(value) } else { Some(value.clone()) },
        _ => if value.is_string() { parse_date(value).map(Value::String) } else { None },
    })
}

/// `_retext`: ops rewriting every row whose cells or text no longer match `columns`.
fn retext(conn: &Connection, root: &Value, columns: &[Value], convert: Option<(&str, &str)>) -> Done<Vec<Value>> {
    let known: HashSet<&str> = columns.iter().map(|column| text_of(column, "id")).collect::<Done<_>>()?;
    let mut ops = Vec::new();
    for item in rows(conn, root)? {
        let old = row_cells(&item)?;
        let mut cells: Row = old.iter().filter(|(key, _)| known.contains(key.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect();
        if let Some((key, kind)) = convert {
            if let Some(value) = cells.get(key) {
                let value = converted(value, kind)?.unwrap_or(Value::Null);
                cells.insert(key.to_owned(), value);
            }
        }
        if !py::eq(&Value::Object(cells.clone()), &Value::Object(old)) {
            ops.push(json!({"op": "set", "id": item["id"], "props": {"cells": cells}}));
        }
        let text = row_text(columns, &cells)?;
        if item["text"] != text {
            ops.push(json!({"op": "text", "id": item["id"], "text": text}));
        }
    }
    Ok(ops)
}

fn next_number(conn: &Connection) -> Done<Value> {
    db::row(conn, "SELECT COALESCE(MAX(json_extract(properties,'$.number')),0)+1 AS number FROM blocks WHERE type='sheet' AND parent_id IS NULL", [])?
        .and_then(|mut row| row.remove("number")).ok_or_else(internal)
}

/// Python's `str()` of a JSON scalar, as an f-string shows it.
fn py_str(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Bool(flag) => if *flag { "True" } else { "False" }.into(),
        Value::Number(number) if number.is_f64() => py::float_repr(number.as_f64().unwrap_or(0.0)),
        Value::Null => "None".into(),
        other => other.to_string(),
    }
}

fn spec_list(columns: &[(&str, &str, Option<&str>)]) -> Value {
    columns.iter().map(|(name, kind, default)| {
        let mut spec = json!({"name": name, "type": kind});
        if let Some(default) = default {
            spec["default"] = json!(default);
        }
        spec
    }).collect::<Vec<_>>().into()
}

/// `create`: a new sheet from `columns`, a `template`, or two text columns (null arguments are absent).
pub fn create(conn: &Connection, title_value: Option<&Value>, subject_id: Option<&Value>, columns: Option<&Value>, template: Option<&Value>) -> Done<Value> {
    let present = |value: Option<&Value>| value.filter(|value| !value.is_null()).cloned();
    let (title_value, subject_id, columns, template) = (present(title_value), present(subject_id), present(columns), present(template));
    let (heading, specs) = if let Some(template) = &template {
        let found = match template {
            // `template not in TEMPLATES`: a list or a dict is unhashable, a TypeError.
            Value::Array(_) | Value::Object(_) => return Err(internal()),
            Value::String(key) => TEMPLATES.iter().find(|item| item.id == key),
            _ => None,
        };
        let found = found.ok_or_else(|| refuse(format!("Unknown template {}", py_str(template))))?;
        if columns.is_some() {
            return Err(refuse("Give columns or a template, not both"));
        }
        (title(&title_value.unwrap_or_else(|| json!(found.name)))?, spec_list(found.columns))
    } else {
        (title(&title_value.unwrap_or_else(|| json!("Untitled sheet")))?, columns.unwrap_or_else(|| spec_list(&DEFAULT_COLUMNS)))
    };
    let made = new_columns(&specs)?;
    transaction(conn, true, || {
        let subject = subject(conn, subject_id.as_ref().unwrap_or(&Value::Null))?;
        let number = next_number(conn)?;
        let root = store::uuid4()?;
        let mut props = json!({"number": number, "revision": 1, "columns": made});
        if !subject.is_null() {
            props["subject_id"] = subject;
        }
        if let Some(template) = &template {
            props["template"] = template.clone();
        }
        apply(conn, vec![json!({"op": "insert", "id": root, "type": "sheet", "parent": null, "text": heading, "props": props})])?;
        full(conn, &block(conn, &number)?)
    })
}

/// `save`: rename a sheet or change its class (`subject_id` null detaches it). An argument is
/// given when it is Some, even null.
pub fn save(conn: &Connection, number: &Value, revision: &Value, title_value: Option<&Value>, subject_id: Option<&Value>) -> Done<Value> {
    let heading = title_value.map(title).transpose()?;
    db::transaction(conn, true, || {
        let (row, read) = current(conn, number, revision)?;
        let mut props = Map::new();
        props.insert("revision".into(), Value::from(read + 1));
        if let Some(value) = subject_id {
            props.insert("subject_id".into(), subject(conn, value)?);
        }
        let mut ops = Vec::new();
        if let Some(heading) = heading {
            if row["text"] != heading {
                ops.push(json!({"op": "text", "id": row["id"], "text": heading}));
            }
        }
        ops.push(json!({"op": "set", "id": row["id"], "props": props}));
        apply(conn, ops)?;
        full(conn, &block(conn, number)?)
    })
}

/// `delete`: move a sheet (with its rows) to Trash.
pub fn delete(conn: &Connection, number: &Value, revision: &Value) -> Done<()> {
    db::transaction(conn, true, || {
        let (row, _) = current(conn, number, revision)?;
        apply(conn, vec![json!({"op": "delete", "id": row["id"]})])
    })
}

/// `_edit`: run `change(row, columns)` -> ops on the current sheet; one transaction, one revision.
fn edit(conn: &Connection, number: &Value, revision: &Value, change: impl FnOnce(&Row, Vec<Value>) -> Done<Vec<Value>>) -> Done<Value> {
    db::transaction(conn, true, || {
        let (row, read) = current(conn, number, revision)?;
        let mut ops = change(&row, columns_of(&props(&row)?)?)?;
        ops.push(json!({"op": "set", "id": row["id"], "props": {"revision": read + 1}}));
        apply(conn, ops)?;
        full(conn, &block(conn, number)?)
    })
}

fn find_column(columns: &[Value], column: &Value) -> Done<usize> {
    columns.iter().position(|item| py::eq(&item["id"], column)).ok_or_else(|| fail(404, "Column not found"))
}

/// `_after_column`: the index a column placed after `after` (null: first) takes.
fn after_column(columns: &[Value], after: &Value) -> Done<usize> {
    if after.is_null() { Ok(0) } else { Ok(find_column(columns, after)? + 1) }
}

fn set_columns(row: &Row, columns: &[Value]) -> Value {
    json!({"op": "set", "id": row["id"], "props": {"columns": columns}})
}

/// `add_column`: at the end, or after the column `after` (null: first).
pub fn add_column(conn: &Connection, number: &Value, revision: &Value, name_value: &Value, type_value: &Value,
                  default_value: Option<&Value>, after: Option<&Value>) -> Done<Value> {
    let (heading, kind) = (name(name_value)?, kind(type_value)?);
    let default = default(default_value.unwrap_or(&Value::Null), kind)?;
    edit(conn, number, revision, |row, mut columns| {
        if columns.len() >= MAX_COLUMNS {
            return Err(refuse(format!("A sheet has at most {MAX_COLUMNS} columns")));
        }
        unique(&columns, &heading, None)?;
        let index = match after { None => columns.len(), Some(after) => after_column(&columns, after)? };
        columns.insert(index, json!({"id": column_id()?, "name": heading, "type": kind, "default": default}));
        let mut ops = vec![set_columns(row, &columns)];
        ops.extend(retext(conn, &row["id"], &columns, None)?);
        Ok(ops)
    })
}

/// `save_column`: rename a column, change its type (every filled cell must convert) or its default.
pub fn save_column(conn: &Connection, number: &Value, revision: &Value, column: &Value, name_value: Option<&Value>,
                   type_value: Option<&Value>, default_value: Option<&Value>) -> Done<Value> {
    let heading = name_value.filter(|value| !value.is_null()).map(name).transpose()?;
    let wanted = type_value.filter(|value| !value.is_null()).map(kind).transpose()?;
    edit(conn, number, revision, |row, mut columns| {
        let index = find_column(&columns, column)?;
        let mut current = columns[index].as_object().cloned().ok_or_else(internal)?;
        let key = current.get("id").and_then(Value::as_str).ok_or_else(internal)?.to_owned();
        if let Some(heading) = heading {
            unique(&columns, &heading, Some(&current["id"]))?;
            current.insert("name".into(), heading.into());
        }
        let mut convert = None;
        if let Some(kind) = wanted.filter(|kind| current.get("type").and_then(Value::as_str) != Some(*kind)) {
            let mut failed = 0;
            for item in rows(conn, &row["id"])? {
                if let Some(value) = row_cells(&item)?.get(&key) {
                    if converted(value, kind)?.is_none() {
                        failed += 1;
                    }
                }
            }
            if failed > 0 {
                let label = current.get("name").and_then(Value::as_str).ok_or_else(internal)?;
                return Err(refuse(format!("{label} has {failed} {} that cannot become {kind}", if failed == 1 { "cell" } else { "cells" })));
            }
            current.insert("type".into(), kind.into());
            convert = Some(kind);
            if kind != "date" {
                current.insert("default".into(), Value::Null);
            }
        }
        if let Some(value) = default_value {
            let kind = current.get("type").and_then(Value::as_str).ok_or_else(internal)?;
            let checked = default(value, kind)?;
            current.insert("default".into(), checked);
        }
        columns[index] = Value::Object(current);
        let mut ops = vec![set_columns(row, &columns)];
        ops.extend(retext(conn, &row["id"], &columns, convert.map(|kind| (key.as_str(), kind)))?);
        Ok(ops)
    })
}

/// `delete_column`: remove a column and its cells (a sheet keeps at least one column).
pub fn delete_column(conn: &Connection, number: &Value, revision: &Value, column: &Value) -> Done<Value> {
    edit(conn, number, revision, |row, mut columns| {
        let index = find_column(&columns, column)?;
        if columns.len() == 1 {
            return Err(refuse("A sheet keeps at least one column"));
        }
        columns.remove(index);
        let mut ops = vec![set_columns(row, &columns)];
        ops.extend(retext(conn, &row["id"], &columns, None)?);
        Ok(ops)
    })
}

/// `move_column`: place a column after the column `after` (null: first).
pub fn move_column(conn: &Connection, number: &Value, revision: &Value, column: &Value, after: &Value) -> Done<Value> {
    edit(conn, number, revision, |row, columns| {
        let moving = columns[find_column(&columns, column)?].clone();
        let mut rest: Vec<Value> = columns.into_iter().filter(|item| item["id"] != moving["id"]).collect();
        if py::eq(after, &moving["id"]) {
            return Err(refuse("A column cannot move after itself"));
        }
        let index = after_column(&rest, after)?;
        rest.insert(index, moving);
        let mut ops = vec![set_columns(row, &rest)];
        ops.extend(retext(conn, &row["id"], &rest, None)?);
        Ok(ops)
    })
}

fn find_row(conn: &Connection, root: &Value, row_id: &Value) -> Done<Row> {
    let found = match row_id {
        Value::String(bid) => db::row(conn, "SELECT * FROM blocks WHERE id=? AND parent_id=? AND type='sheet_row' AND deleted_at IS NULL",
                                      [bid.as_str(), root.as_str().ok_or_else(internal)?])?,
        _ => None,
    };
    found.ok_or_else(|| fail(404, "Row not found"))
}

/// `add_row`: at the end, or after the row `after` (null: first); unset `today` dates get today.
pub fn add_row(conn: &Connection, number: &Value, revision: &Value, cells: Option<&Value>, after: Option<&Value>) -> Done<Value> {
    let given = cells_of(cells)?;
    edit(conn, number, revision, |row, columns| {
        let checked = typed(&columns, &given)?;
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM blocks WHERE parent_id=? AND type='sheet_row' AND deleted_at IS NULL",
                                        [db::bind(&row["id"])?], |found| found.get(0))?;
        if count >= MAX_ROWS {
            return Err(refuse(format!("A sheet has at most {MAX_ROWS} rows")));
        }
        let place = match after {
            None => None,
            Some(Value::Null) => Some(Value::Null),
            Some(after) => Some(find_row(conn, &row["id"], after)?["id"].clone()),
        };
        Ok(vec![row_op(&row["id"], &columns, filled(&columns, &checked)?, place)?])
    })
}

/// `save_row`: change some cells of a row (a null value clears that cell).
pub fn save_row(conn: &Connection, number: &Value, revision: &Value, row_id: &Value, cells: &Value) -> Done<Value> {
    let given = cells_of(Some(cells))?;
    edit(conn, number, revision, |row, columns| {
        let item = find_row(conn, &row["id"], row_id)?;
        let checked = typed(&columns, &given)?;
        let mut merged = row_cells(&item)?;
        for (key, value) in checked {
            merged.insert(key, value);
        }
        merged.retain(|_, value| !value.is_null());
        let text = row_text(&columns, &merged)?;
        let mut ops = vec![json!({"op": "set", "id": item["id"], "props": {"cells": merged}})];
        if item["text"] != text {
            ops.push(json!({"op": "text", "id": item["id"], "text": text}));
        }
        Ok(ops)
    })
}

pub fn delete_row(conn: &Connection, number: &Value, revision: &Value, row_id: &Value) -> Done<Value> {
    edit(conn, number, revision, |row, _| Ok(vec![json!({"op": "delete", "id": find_row(conn, &row["id"], row_id)?["id"]})]))
}

/// `move_row`: place a row after the row `after` (null: first).
pub fn move_row(conn: &Connection, number: &Value, revision: &Value, row_id: &Value, after: &Value) -> Done<Value> {
    edit(conn, number, revision, |row, _| {
        let item = find_row(conn, &row["id"], row_id)?;
        if py::eq(after, &item["id"]) {
            return Err(refuse("A row cannot move after itself"));
        }
        let target = if after.is_null() { Value::Null } else { find_row(conn, &row["id"], after)?["id"].clone() };
        Ok(vec![json!({"op": "move", "id": item["id"], "parent": row["id"], "after": target})])
    })
}

/// `setup_quant`: make sure the Quant class and its tricks log exist; running it again changes nothing.
pub fn setup_quant(conn: &Connection) -> Done<Value> {
    transaction(conn, true, || {
        let found = db::row(conn, "SELECT id FROM study_subjects WHERE name=? COLLATE NOCASE ORDER BY id LIMIT 1", [QUANT_SUBJECT])?;
        let subject = match &found {
            Some(row) => row["id"].as_i64().ok_or_else(internal)?,
            None => {
                conn.execute("INSERT INTO study_subjects(name) VALUES (?)", [QUANT_SUBJECT])?;
                conn.last_insert_rowid()
            }
        };
        let existing = list(conn, Some(subject))?.into_iter().find(|item| item["template"] == QUANT_TEMPLATE);
        let sheet = match &existing {
            Some(item) => get(conn, &item["id"])?,
            None => create(conn, Some(&json!(QUANT_SHEET)), Some(&json!(subject)), None, Some(&json!(QUANT_TEMPLATE)))?,
        };
        Ok(json!({"subject_id": subject, "created_subject": found.is_none(), "created_sheet": existing.is_none(), "sheet": sheet}))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn number(value: Value) -> String {
        match value {
            Value::Number(number) => number_text(&number),
            other => panic!("not a number: {other}"),
        }
    }

    #[test]
    fn numbers_show_plainly_in_shortest_positional_form() {
        assert_eq!(number(json!(42)), "42");
        assert_eq!(number(json!(-7)), "-7");
        assert_eq!(number(json!(1e-7)), "0.0000001");
        assert_eq!(number(json!(2.5)), "2.5");
        assert_eq!(number(json!(1e16)), "10000000000000000");
        assert_eq!(number(json!(-1.25e-5)), "-0.0000125");
        assert_eq!(number(json!(123456.789)), "123456.789");
        assert_eq!(number(json!(9007199254740994.0)), "9007199254740994");
        assert_eq!(number(json!(0.1)), "0.1");
    }

    #[test]
    fn numeric_text_parses_as_python_parses_it() {
        assert_eq!(parse_number(&json!("1,234.5")), Some(json!(1234.5)));
        assert_eq!(parse_number(&json!("1,234")), Some(json!(1234)));
        assert_eq!(parse_number(&json!(" -3e2 \n")), Some(json!(-300)));
        assert_eq!(parse_number(&json!("+12e-1")), Some(json!(1.2)));
        assert_eq!(parse_number(&json!(".5")), Some(json!(0.5)));
        assert_eq!(parse_number(&json!("5.")), Some(json!(5)));
        assert_eq!(parse_number(&json!("-0")), Some(json!(0)));
        assert_eq!(parse_number(&json!(2.0)), Some(json!(2)));
        assert_eq!(parse_number(&json!("9007199254740993")), Some(json!(9007199254740992_i64)));
        assert_eq!(parse_number(&json!("9007199254740995")), Some(json!(9007199254740996.0)));
        assert_eq!(parse_number(&json!(1u64 << 60)), Some(json!(1152921504606846976.0)));
        assert_eq!(parse_number(&json!("1e999")), None);
        assert_eq!(parse_number(&json!(true)), None);
        assert_eq!(parse_number(&json!("12,34")), None);
        assert_eq!(parse_number(&json!("1 000")), None);
        assert_eq!(parse_number(&json!("abc")), None);
        assert_eq!(parse_number(&json!("\u{a0}5")), None);
        assert_eq!(parse_number(&json!("")), None);
        assert_eq!(parse_number(&Value::Null), None);
    }

    #[test]
    fn dates_name_real_days() {
        assert_eq!(parse_date(&json!(" 2026-02-28\t")), Some("2026-02-28".into()));
        assert_eq!(parse_date(&json!("2024-02-29")), Some("2024-02-29".into()));
        assert_eq!(parse_date(&json!("2026-02-30")), None);
        assert_eq!(parse_date(&json!("0000-01-01")), None);
        assert_eq!(parse_date(&json!("2026-1-01")), None);
        assert_eq!(parse_date(&json!("2026-01-01T00:00")), None);
        assert_eq!(parse_date(&json!(20260101)), None);
    }

    #[test]
    fn cells_are_typed_by_their_column() {
        let text = json!({"id": "c1", "name": "Note", "type": "text"});
        let score = json!({"id": "c2", "name": "Score", "type": "number"});
        let due = json!({"id": "c3", "name": "Due", "type": "date"});
        assert_eq!(cell(&text, &json!(1e-7)).unwrap(), Some(json!("0.0000001")));
        assert_eq!(cell(&text, &json!("")).unwrap(), None);
        assert_eq!(cell(&text, &json!(true)).unwrap_err().message, "Note must be text");
        assert_eq!(cell(&text, &json!("x".repeat(4001))).unwrap_err().message, "Cells are limited to 4000 characters");
        assert_eq!(cell(&score, &json!(" ")).unwrap(), None);
        assert_eq!(cell(&score, &json!("x")).unwrap_err().message, "Score must be a number");
        assert_eq!(cell(&due, &json!(1)).unwrap_err().message, "Due must be a date (YYYY-MM-DD)");
        let cells = Map::from_iter([("c3".to_owned(), json!("2026-01-01")), ("c1".to_owned(), json!("a")), ("c2".to_owned(), json!(2.5))]);
        assert_eq!(row_text(&[text, score, due], &cells).unwrap(), "a \u{b7} 2.5 \u{b7} 2026-01-01");
    }
}
