//! Classes and the focus timer (`kitty.core.study` in Python): the study subjects that notes,
//! sheets and calendars are filed under, and the observed Pomodoro timer, whose finished
//! focuses become study sessions. What to study is Cram's (`crate::cram`).
//! Same values, stored rows, order of checks and refusals as Python.
//! `POST /api/study/settings` stays with the Python worker: it edits the build file.
//! `kitty.core.study` stays for Rika's tools and the build projection.

pub mod classes;

use std::sync::LazyLock;

use regex::Regex;
use rusqlite::{params, params_from_iter, Connection};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use crate::ported::time::{self, Dt, Zone, SECOND};
use crate::ported::{db, fail, internal, py, Call, Ctx, Done, Fault, Group};

pub static GROUP: Group = Group { owns, module: Some("workspace"), answer };

type Obj = Map<String, Value>;

const MAX_ID: i64 = i64::MAX;

static COLOR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#[0-9a-fA-F]{6}$").expect("valid"));

fn owns(path: &str, _mutation: bool) -> bool {
    matches!(path, "/api/study/subjects" | "/api/study/timer")
}

/// `ValueError`.
fn bad(message: impl Into<String>) -> Fault {
    fail(400, message)
}

/// `StudyConflict`: the caller must reload rather than overwrite another window's change.
fn conflict(message: &str) -> Fault {
    fail(409, message)
}

// Values -----------------------------------------------------------------------

fn absent() -> &'static Value {
    &Value::Null
}

fn field<'a>(body: &'a Obj, name: &str) -> &'a Value {
    body.get(name).unwrap_or(absent())
}

fn st<'a>(row: &'a Obj, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn num(row: &Obj, key: &str) -> Done<i64> {
    row.get(key).and_then(Value::as_i64).ok_or_else(internal)
}

fn text(value: &Value, name: &str, limit: usize, required: bool) -> Done<String> {
    let Some(value) = value.as_str().filter(|text| py::len(text) <= limit && !text.contains('\0')) else {
        return Err(bad(format!("{name} must be text of at most {limit} characters")));
    };
    let value = py::strip(value);
    if required && value.is_empty() {
        return Err(bad(format!("{name} is required")));
    }
    Ok(value.to_owned())
}

fn integer(value: &Value, name: &str, low: i64, high: i64) -> Done<i64> {
    py::int(value).filter(|number| (low..=high).contains(number)).ok_or_else(|| bad(format!("{name} must be an integer between {low} and {high}")))
}

fn zone(value: &Value) -> Done<String> {
    let name = text(value, "Timezone", 100, true)?;
    if Zone::named(&name).is_none() {
        return Err(bad("Use an IANA timezone such as Europe/London or UTC"));
    }
    Ok(name)
}

/// An instant: microseconds since the epoch, in UTC.
fn at(micros: i64) -> Dt {
    Dt { wall: micros, zone: Some(Zone::Utc), fold: false }
}

fn iso(micros: i64) -> String {
    at(micros).isoformat()
}

fn timestamp(value: &Value, name: &str) -> Done<i64> {
    let value = text(value, name, 100, true)?;
    let Some(parsed) = time::fromisoformat(&value.replace('Z', "+00:00")) else {
        return Err(bad(format!("{name} must be an ISO8601 timestamp with an explicit offset")));
    };
    if parsed.utcoffset().is_none() {
        return Err(bad(format!("{name} needs an explicit timezone offset")));
    }
    Ok(parsed.astimezone(&Zone::Utc).map_err(|_| internal())?.wall)
}

/// A stored timestamp (always written by `iso`).
fn stored(row: &Obj, key: &str) -> Done<i64> {
    timestamp(field(row, key), "Timestamp")
}

/// `timedelta.total_seconds()`.
fn seconds(micros: i64) -> f64 {
    micros as f64 / 1e6
}

/// `timedelta(seconds=value)` for a float: whole seconds plus the fraction rounded half to even.
fn micros_of(value: f64) -> i64 {
    let whole = value.trunc();
    whole as i64 * SECOND + ((value - whole) * 1e6).round_ties_even() as i64
}

fn only(body: &Obj, allowed: &[&str]) -> Done<()> {
    if body.keys().all(|key| allowed.contains(&key.as_str())) { Ok(()) } else { Err(bad("Unknown study field")) }
}

/// An existing class, or none for JSON null.
fn class(conn: &Connection, value: &Value) -> Done<Value> {
    if value.is_null() {
        return Ok(Value::Null);
    }
    let ident = integer(value, "Class", 1, MAX_ID)?;
    if !db::exists(conn, "SELECT id FROM study_subjects WHERE id=?", [ident])? {
        return Err(bad("That class no longer exists"));
    }
    Ok(json!(ident))
}

fn revision(row: &Obj, value: &Value) -> Done<()> {
    if py::int(value).is_none() || py::int(value) != row.get("revision").and_then(Value::as_i64) {
        return Err(conflict("Study state changed in another window. Reload before editing."));
    }
    Ok(())
}

fn binds(values: &[&Value]) -> Done<Vec<rusqlite::types::Value>> {
    values.iter().map(|value| db::bind(value)).collect()
}

/// `str(uuid.uuid4())`.
fn uuid() -> Done<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| internal())?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex = hex::encode(bytes);
    Ok(format!("{}-{}-{}-{}-{}", &hex[..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..]))
}

// The timer ----------------------------------------------------------------------

fn settings(conn: &Connection) -> Done<Obj> {
    let mut result = db::row(conn, "SELECT * FROM study_settings WHERE id=1", [])?.ok_or_else(internal)?;
    result.remove("id");
    for key in ["sound", "notifications"] {
        let on = result.get(key).is_some_and(py::truthy);
        result.insert(key.into(), json!(on));
    }
    Ok(result)
}

/// The one timer; idle, it stands at the start of a focus of the length in use now.
fn timer_row(conn: &Connection) -> Done<Obj> {
    let mut timer = db::row(conn, "SELECT * FROM study_timer WHERE id=1", [])?.ok_or_else(internal)?;
    if st(&timer, "status") == "idle" {
        timer.insert("phase".into(), json!("focus"));
        timer.insert("duration_seconds".into(), settings(conn)?["focus_seconds"].clone());
    }
    Ok(timer)
}

fn save_timer(conn: &Connection, timer: &mut Obj) -> Done<()> {
    let next = num(timer, "revision")? + 1;
    timer.insert("revision".into(), json!(next));
    let columns: Vec<&String> = timer.keys().filter(|key| key.as_str() != "id").collect();
    let sql = format!("UPDATE study_timer SET {} WHERE id=1", columns.iter().map(|key| format!("{key}=?")).collect::<Vec<_>>().join(","));
    conn.execute(&sql, params_from_iter(binds(&columns.iter().map(|key| &timer[key.as_str()]).collect::<Vec<_>>())?))?;
    Ok(())
}

fn remaining(timer: &Obj, now: i64) -> Done<f64> {
    let mut elapsed = timer.get("elapsed_seconds").and_then(Value::as_f64).ok_or_else(internal)?;
    if st(timer, "status") == "running" {
        elapsed += seconds(now - stored(timer, "running_since")?).max(0.0);
    }
    Ok((num(timer, "duration_seconds")? as f64 - elapsed).max(0.0))
}

fn public_timer(timer: &Obj, now: i64) -> Done<Value> {
    let mut result = timer.clone();
    result.remove("segments_json");
    result.insert("remaining_seconds".into(), json!(remaining(timer, now)?));
    Ok(Value::Object(result))
}

fn begin_phase(timer: &mut Obj, now: i64, running: bool) -> Done<()> {
    let duration = num(timer, "duration_seconds")?;
    timer.insert("status".into(), json!(if running { "running" } else { "paused" }));
    timer.insert("phase_id".into(), json!(uuid()?));
    timer.insert("started_at".into(), json!(iso(now)));
    timer.insert("running_since".into(), if running { json!(iso(now)) } else { Value::Null });
    timer.insert("deadline_at".into(), if running { json!(iso(now + duration * SECOND)) } else { Value::Null });
    timer.insert("elapsed_seconds".into(), json!(0));
    timer.insert("segments_json".into(), json!("[]"));
    timer.insert("notes".into(), json!(""));
    Ok(())
}

fn segments(timer: &Obj) -> Done<Vec<Value>> {
    serde_json::from_str(st(timer, "segments_json")).map_err(|_| internal())
}

/// One finished phase is logged and the next begins when it is observed: a sleeping or
/// offline window must not invent hours of study.
fn reconcile(conn: &Connection, now: i64) -> Done<Obj> {
    let mut timer = timer_row(conn)?;
    if st(&timer, "status") != "running" {
        return Ok(timer);
    }
    let ended = stored(&timer, "deadline_at")?;
    if now < ended {
        return Ok(timer);
    }
    let mut parts = segments(&timer)?;
    parts.push(json!([timer["running_since"], iso(ended)]));
    let completed_phase = timer["phase"].clone();
    let config = settings(conn)?;
    if st(&timer, "phase") == "focus" {
        conn.execute(
            "INSERT OR IGNORE INTO study_sessions (source,source_key,subject_id,started_at,ended_at,timezone,duration_seconds,segments_json,notes,created_at) VALUES('focus',?,?,?,?,?,?,?,?,?)",
            params_from_iter(binds(&[&timer["phase_id"], &timer["subject_id"], &timer["started_at"], &json!(iso(ended)), &timer["timezone"],
                &timer["duration_seconds"], &json!(py::dumps(&json!(parts))), &timer["notes"], &json!(iso(now))])?),
        )?;
        let cycle = num(&timer, "cycle")? + 1;
        timer.insert("cycle".into(), json!(cycle));
        timer.insert("phase".into(), json!("short_break"));
        timer.insert("duration_seconds".into(), config["short_break_seconds"].clone());
    } else {
        timer.insert("phase".into(), json!("focus"));
        timer.insert("duration_seconds".into(), config["focus_seconds"].clone());
    }
    timer.insert("completed_at".into(), json!(iso(ended)));
    let phase_id = timer["phase_id"].clone();
    timer.insert("completed_phase_id".into(), phase_id);
    timer.insert("completed_phase".into(), completed_phase);
    begin_phase(&mut timer, now, true)?;
    save_timer(conn, &mut timer)?;
    Ok(timer)
}

fn timer_state(conn: &Connection, now: i64) -> Done<Value> {
    let timer = db::transaction(conn, true, || reconcile(conn, now))?;
    Ok(json!({"timer": public_timer(&timer, now)?, "server_now": iso(now), "settings": settings(conn)?}))
}

/// A retried command answers what it answered the first time; its ID never carries another change.
fn request(conn: &Connection, body: &Obj) -> Done<(String, String, Option<Value>)> {
    let request_id = text(field(body, "request_id"), "Request ID", 100, true)?;
    let fingerprint = hex::encode(Sha256::digest(py::dumps_compact_sorted(&Value::Object(body.clone())).as_bytes()));
    if let Some(row) = db::row(conn, "SELECT * FROM study_requests WHERE request_id=?", [&request_id])? {
        if st(&row, "fingerprint") != fingerprint {
            return Err(conflict("A request ID cannot be reused for different changes"));
        }
        let replay = serde_json::from_str(st(&row, "response_json")).map_err(|_| internal())?;
        return Ok((request_id, fingerprint, Some(replay)));
    }
    Ok((request_id, fingerprint, None))
}

fn timer_command(conn: &Connection, body: &Obj, now: i64) -> Done<Value> {
    only(body, &["action", "revision", "request_id", "subject_id", "timezone", "notes"])?;
    db::transaction(conn, true, || {
        let (request_id, fingerprint, replay) = request(conn, body)?;
        if let Some(replay) = replay {
            return Ok(replay);
        }
        let mut timer = reconcile(conn, now)?;
        revision(&timer, field(body, "revision"))?;
        match field(body, "action").as_str().unwrap_or("") {
            "start" => {
                if st(&timer, "status") != "idle" {
                    return Err(conflict("Pause or stop the active timer before starting another"));
                }
                let config = settings(conn)?;
                if let Some(value) = body.get("subject_id") {
                    timer.insert("subject_id".into(), class(conn, value)?);
                }
                let session_id = uuid()?;
                let zone_name = zone(body.get("timezone").unwrap_or(&config["timezone"]))?;
                timer.insert("phase".into(), json!("focus"));
                timer.insert("duration_seconds".into(), config["focus_seconds"].clone());
                timer.insert("cycle".into(), json!(0));
                timer.insert("session_id".into(), json!(session_id));
                for key in ["completed_at", "completed_phase_id", "completed_phase"] {
                    timer.insert(key.into(), Value::Null);
                }
                timer.insert("timezone".into(), json!(zone_name));
                begin_phase(&mut timer, now, true)?;
                timer.insert("notes".into(), json!(text(body.get("notes").unwrap_or(&json!("")), "Notes", 20000, false)?));
            }
            "pause" => {
                if st(&timer, "status") != "running" {
                    return Err(conflict("Only a running timer can be paused"));
                }
                let mut parts = segments(&timer)?;
                parts.push(json!([timer["running_since"], iso(now)]));
                let elapsed = timer["elapsed_seconds"].as_f64().ok_or_else(internal)? + seconds(now - stored(&timer, "running_since")?).max(0.0);
                timer.insert("elapsed_seconds".into(), json!(elapsed));
                timer.insert("status".into(), json!("paused"));
                timer.insert("running_since".into(), Value::Null);
                timer.insert("deadline_at".into(), Value::Null);
                timer.insert("segments_json".into(), json!(py::dumps(&json!(parts))));
            }
            "resume" => {
                if st(&timer, "status") != "paused" {
                    return Err(conflict("Only a paused timer can be resumed"));
                }
                let deadline = now + micros_of(remaining(&timer, now)?);
                timer.insert("status".into(), json!("running"));
                timer.insert("running_since".into(), json!(iso(now)));
                timer.insert("deadline_at".into(), json!(iso(deadline)));
            }
            "stop" => {
                for (key, value) in [("status", json!("idle")), ("phase", json!("focus")), ("phase_id", Value::Null), ("cycle", json!(0)), ("started_at", Value::Null),
                    ("running_since", Value::Null), ("deadline_at", Value::Null), ("elapsed_seconds", json!(0)), ("segments_json", json!("[]")), ("notes", json!("")),
                    ("duration_seconds", settings(conn)?["focus_seconds"].clone())] {
                    timer.insert(key.into(), value);
                }
            }
            "skip_break" => {
                if st(&timer, "phase") != "short_break" || st(&timer, "status") == "idle" {
                    return Err(conflict("There is no break to skip"));
                }
                let running = st(&timer, "status") == "running";
                timer.insert("phase".into(), json!("focus"));
                timer.insert("duration_seconds".into(), settings(conn)?["focus_seconds"].clone());
                begin_phase(&mut timer, now, running)?;
            }
            _ => return Err(bad("Unknown timer action")),
        }
        save_timer(conn, &mut timer)?;
        let response = json!({"timer": public_timer(&timer, now)?, "server_now": iso(now)});
        conn.execute("INSERT INTO study_requests VALUES(?,?,?,?,?)", params![request_id, "timer", fingerprint, py::dumps(&response), iso(now)])?;
        Ok(response)
    })
}

// Classes ------------------------------------------------------------------------

fn subjects(conn: &Connection) -> Done<Value> {
    Ok(json!({"subjects": db::rows(conn, "SELECT * FROM study_subjects ORDER BY name,id", [])?}))
}

/// Adds, changes or deletes a class; what is filed under a deleted one stays, without a class.
fn save_subject(conn: &Connection, body: &Obj) -> Done<Value> {
    only(body, &["action", "id", "revision", "name", "color"])?;
    let stored = |ident: i64| db::row(conn, "SELECT * FROM study_subjects WHERE id=?", [ident]);
    let action = body.get("action").map_or("save", |action| action.as_str().unwrap_or(""));
    db::transaction(conn, true, || {
        let existing = match field(body, "id") {
            Value::Null => None,
            ident => {
                let ident = integer(ident, "Class", 1, MAX_ID)?;
                let row = stored(ident)?.ok_or_else(|| bad("That class no longer exists"))?;
                revision(&row, field(body, "revision"))?;
                Some((ident, row))
            }
        };
        if let ("delete", Some((ident, _))) = (action, &existing) {
            conn.execute("DELETE FROM study_subjects WHERE id=?", [ident])?;
            return Ok(json!({"deleted": ident}));
        }
        if action != "save" {
            return Err(bad("A class is saved or deleted"));
        }
        let of = |key: &str| body.get(key).or_else(|| existing.as_ref().and_then(|(_, row)| row.get(key)));
        let name = text(of("name").unwrap_or(absent()), "Name", 250, true)?;
        let color = text(of("color").unwrap_or(&json!("#7c6fdb")), "Color", 7, false)?;
        if !COLOR.is_match(&color) {
            return Err(bad("Color must use #RRGGBB"));
        }
        let ident = match &existing {
            Some((ident, _)) => {
                conn.execute("UPDATE study_subjects SET name=?,color=?,revision=revision+1 WHERE id=?", params![name, color, ident])?;
                *ident
            }
            None => {
                conn.execute("INSERT INTO study_subjects(name,color) VALUES(?,?)", params![name, color])?;
                conn.last_insert_rowid()
            }
        };
        Ok(json!({"item": stored(ident)?}))
    })
}

// Routes -------------------------------------------------------------------------

fn answer(ctx: &Ctx, call: &Call) -> Done<Option<Value>> {
    let (conn, now) = (ctx.conn, Dt::now_utc().wall);
    if !call.mutation() {
        call.no_query()?;
    }
    Ok(Some(match (call.path, call.mutation()) {
        ("/api/study/timer", false) => timer_state(conn, now)?,
        ("/api/study/timer", true) => timer_command(conn, call.body(), now)?,
        ("/api/study/subjects", false) => subjects(conn)?,
        ("/api/study/subjects", true) => save_subject(conn, call.body())?,
        _ => return Ok(None),
    }))
}
