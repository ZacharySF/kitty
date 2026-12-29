//! The prompts the user typed to omp, from its own history: newest first, or the ones that fit some words.

use std::cmp::Reverse;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use super::typos::{best, Fit, Typos};
use super::Words;

/// Times are milliseconds since 1970.
#[derive(Deserialize)]
pub struct Request {
    /// The history of each of omp's profiles.
    histories: Vec<PathBuf>,
    #[serde(default)]
    words: Vec<String>,
    /// A part of the folder the prompt was typed in.
    #[serde(default)]
    project: String,
    #[serde(default)]
    from: Option<i64>,
    #[serde(default)]
    to: Option<i64>,
    limit: usize,
}

pub fn answer(request: Request) -> Result<Value, String> {
    let (words, typos, project) = (Words::new(&request.words)?, Typos::new(&request.words), request.project.to_lowercase());
    let mut found = Vec::new();
    for history in &request.histories {
        read(history, &request, |at, text, folder, session| {
            if !folder.to_lowercase().contains(&project) {
                return;
            }
            let exact = words.found(text.as_bytes());
            let typed: Map<String, Value> = typos.found(&text, exact).into_iter().map(|typo| (request.words[typo.word].clone(), json!(typo.typed))).collect();
            let missing: Vec<&String> = request.words.iter().enumerate().filter(|(word, asked)| exact & 1u32 << word == 0 && !typed.contains_key(*asked)).map(|(_, asked)| asked).collect();
            if !request.words.is_empty() && missing.len() == request.words.len() {
                return;
            }
            let fit = Fit { missing: missing.len() as u32, mistyped: !typed.is_empty(), place: 0, newest: Reverse(at) };
            found.push((fit, json!({ "at": at, "text": text, "folder": folder, "session": session, "missing": missing, "typed": typed })));
        }).map_err(|_| "omp's prompt history cannot be read")?;
    }
    let (shown, matched) = best(found, request.limit);
    Ok(json!({ "prompts": shown.into_iter().map(|(_, prompt)| prompt).collect::<Vec<_>>(), "matched": matched }))
}

fn read(path: &Path, request: &Request, mut each: impl FnMut(i64, String, String, Option<String>)) -> rusqlite::Result<()> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    conn.busy_timeout(Duration::from_secs(2))?;
    let mut statement = conn.prepare("SELECT created_at, prompt, coalesce(cwd, ''), session_id FROM history WHERE created_at >= ? AND created_at < ?")?;
    let seconds = |at: Option<i64>, open: i64| at.map_or(open, |at| at.div_euclid(1000));
    let mut rows = statement.query([seconds(request.from, i64::MIN), seconds(request.to, i64::MAX)])?;
    while let Some(row) = rows.next()? {
        each(row.get::<_, i64>(0)? * 1000, row.get(1)?, row.get(2)?, row.get(3)?);
    }
    Ok(())
}
