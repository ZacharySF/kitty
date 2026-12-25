//! `GET /api/resumes`: the registered PDFs an application can send (the deleted
//! `WebApplication._applyai_get` branch), with `web_server._pdf_bytes`' checks of each.
//! Registration stays on the worker.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::model::{self, Resume};
use super::reads::default_resume;
use super::Env;
use crate::ported::{fail, internal, Call, Done};

/// `web_server.MAX_FILE`.
const MAX_FILE: u64 = 32 * 1024 * 1024;

/// `PurePath.suffix`: the last dotted part of the name, unless the name only starts with it.
fn suffix(path: &Path) -> String {
    let name = path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    match name.rfind('.') {
        Some(at) if at > 0 && at < name.len() - 1 => name[at..].to_owned(),
        _ => String::new(),
    }
}

/// `filler.resume_file`: stored paths are relative to the project root.
fn resume_file(root: &Path, resume: &Resume) -> Done<PathBuf> {
    let stored = Path::new(resume.file_path.as_str().ok_or_else(internal)?);
    Ok(if stored.is_absolute() { stored.to_owned() } else { root.join(stored) })
}

/// `web_server._pdf_bytes`: the registered PDF, unchanged since registration.
pub fn pdf_bytes(root: &Path, resume: &Resume) -> Done<Vec<u8>> {
    let path = resume_file(root, resume)?;
    let missing = || fail(404, "Registered PDF is unavailable");
    let metadata = std::fs::metadata(&path).ok().filter(|metadata| metadata.is_file());
    if suffix(&path).to_lowercase() != ".pdf" || metadata.is_none_or(|metadata| metadata.len() > MAX_FILE) {
        return Err(missing());
    }
    let data = std::fs::read(&path).map_err(|_| missing())?;
    if !data.starts_with(b"%PDF-") || data.len() as u64 > MAX_FILE {
        return Err(missing());
    }
    if resume.file_hash.as_str() != Some(hex::encode(Sha256::digest(&data)).as_str()) {
        return Err(fail(409, "Registered PDF has changed; review it with the CLI"));
    }
    Ok(data)
}

/// `web_server._pdf_available`.
fn available(root: &Path, resume: &Resume) -> Done<bool> {
    match pdf_bytes(root, resume) {
        Ok(_) => Ok(true),
        Err(fault) if fault.status == 404 || fault.status == 409 => Ok(false),
        Err(fault) => Err(fault),
    }
}

/// `next(iter(value), None)` of a resume's stored default tracks.
fn first(value: &Value) -> Done<Value> {
    Ok(match value {
        Value::Array(items) => items.first().cloned().unwrap_or(Value::Null),
        Value::Object(map) => map.keys().next().map(|key| Value::String(key.clone())).unwrap_or(Value::Null),
        Value::String(text) => text.chars().next().map(|c| Value::String(c.to_string())).unwrap_or(Value::Null),
        _ => return Err(internal()),
    })
}

/// `GET /api/resumes`.
fn library(env: &Env, call: &Call) -> Done<Value> {
    call.no_query()?;
    let (conn, config) = (env.conn, env.config()?);
    let mut defaults: Vec<(i64, Vec<String>)> = Vec::new();
    for track in &config.tracks {
        if let Some(selected) = default_resume(conn, config, &track.name)? {
            match defaults.iter_mut().find(|(id, _)| *id == selected.id) {
                Some((_, names)) => names.push(track.name.clone()),
                None => defaults.push((selected.id, vec![track.name.clone()])),
            }
        }
    }
    let mut resumes = Vec::new();
    for resume in model::list_resumes(conn)? {
        let chosen = defaults.iter().find(|(id, _)| *id == resume.id);
        let track = match chosen {
            Some((_, names)) => names.first().map(|name| Value::String(name.clone())).unwrap_or(Value::Null),
            None => first(&resume.default_tracks)?,
        };
        resumes.push(json!({"id": resume.id, "label": resume.label, "track": track, "available": available(env.root, &resume)?,
                            "is_default": chosen.is_some()}));
    }
    Ok(json!({"resumes": resumes}))
}

pub fn answer(env: &Env, call: &Call) -> Done<Option<Value>> {
    Ok(if call.path == "/api/resumes" { Some(library(env, call)?) } else { None })
}
