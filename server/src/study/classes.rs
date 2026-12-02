//! A note's or quick note's class: an optional study subject ID kept in the root block's
//! `subject_id` property (`notes.subject`, `quick_notes.subject`). Readers join
//! `study_subjects`, so a deleted class reads as no class.

use rusqlite::Connection;
use serde_json::Value;

use crate::ported::{db, fail, Done};

const MAX: i64 = (1 << 53) - 1;

/// `?subject_id=`: one class, or the notes without a live class.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Filter {
    Class(i64),
    Unclassed,
}

/// An existing class ID, or `None` for JSON null.
pub fn class_id(conn: &Connection, value: &Value) -> Done<Option<i64>> {
    if value.is_null() {
        return Ok(None);
    }
    let id = value.as_i64().filter(|n| (1..=MAX).contains(n)).ok_or_else(|| fail(400, "Expected a class ID"))?;
    if !db::exists(conn, "SELECT 1 FROM study_subjects WHERE id=?", [id])? {
        return Err(fail(404, "Class not found"));
    }
    Ok(Some(id))
}

/// `subject_filter` of a query value: a positive decimal ID without leading zeros, or `none`.
pub fn filter(value: Option<&str>) -> Done<Option<Filter>> {
    let Some(text) = value else { return Ok(None) };
    if text == "none" {
        return Ok(Some(Filter::Unclassed));
    }
    let digits = !text.is_empty() && text.len() <= 16 && text.bytes().all(|b| b.is_ascii_digit()) && !text.starts_with('0');
    match text.parse::<i64>() {
        Ok(id) if digits && id <= MAX => Ok(Some(Filter::Class(id))),
        _ => Err(fail(400, "Class filter must be a class ID or none")),
    }
}

/// The SQL condition (on the joined `study_subjects` alias `s`) and its parameter.
pub fn condition(filter: Filter) -> (&'static str, Option<i64>) {
    match filter {
        Filter::Class(id) => ("s.id=?", Some(id)),
        Filter::Unclassed => ("s.id IS NULL", None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_accept_ids_and_none_only() {
        assert_eq!(filter(None).unwrap(), None);
        assert_eq!(filter(Some("none")).unwrap(), Some(Filter::Unclassed));
        assert_eq!(filter(Some("12")).unwrap(), Some(Filter::Class(12)));
        for bad in ["", "0", "01", "-1", "x", "9007199254740992", "１"] {
            assert_eq!(filter(Some(bad)).unwrap_err().status, 400, "{bad}");
        }
    }

    #[test]
    fn class_ids_must_be_existing_subjects() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE study_subjects(id INTEGER PRIMARY KEY, name TEXT); INSERT INTO study_subjects VALUES (3,'Optics');").unwrap();
        assert_eq!(class_id(&conn, &Value::Null).unwrap(), None);
        assert_eq!(class_id(&conn, &serde_json::json!(3)).unwrap(), Some(3));
        assert_eq!(class_id(&conn, &serde_json::json!(4)).unwrap_err().status, 404);
        for bad in [serde_json::json!(true), serde_json::json!("3"), serde_json::json!(0), serde_json::json!(1.0)] {
            assert_eq!(class_id(&conn, &bad).unwrap_err().status, 400);
        }
    }
}
