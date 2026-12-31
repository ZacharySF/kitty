//! Files by name or by what is in them, newest first.

use std::collections::HashSet;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use ignore::{WalkBuilder, WalkState};
use memchr::{memchr, memchr_iter, memrchr};
use regex::{Regex, RegexBuilder};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{cut, threads, Deadline, Words};

/// Folders of programs, never of a person's work.
const SKIP: &[&str] = &[
    ".git", ".hg", ".svn", "node_modules", "bower_components", "__pycache__", ".cache", ".venv", "venv", "site-packages", ".tox", ".nox",
    ".mypy_cache", ".pytest_cache", ".ruff_cache", ".svelte-kit", ".next", ".nuxt", ".turbo", ".parcel-cache", ".gradle", ".m2", ".cargo",
    ".rustup", ".npm", ".pnpm-store", ".yarn", ".bun", ".deno", ".nix-profile", ".nix-defexpr", ".direnv", "Trash", ".Trash", ".steam", "Steam",
];
/// Names that are build output only beside a project's own files.
const BUILT: &[&str] = &["target", "dist", "build", "out"];
const PROJECT: &[&str] = &[".git", "Cargo.toml", "package.json", "pyproject.toml", "setup.py", "CMakeLists.txt", "Makefile", "build.gradle", "pom.xml", "go.mod"];
/// What is read of one file when looking inside it.
const INSIDE: u64 = 4 * 1024 * 1024;
const LINES: usize = 3;

#[derive(Deserialize)]
pub struct Request {
    roots: Vec<PathBuf>,
    words: Vec<String>,
    #[serde(default)]
    inside: bool,
    /// Endings to keep (`.py`); empty keeps all.
    #[serde(default)]
    endings: Vec<String>,
    /// Folders to stay out of.
    #[serde(default)]
    closed: Vec<PathBuf>,
    limit: usize,
    deadline_ms: u64,
}

struct Found {
    path: PathBuf,
    changed: u64,
    size: u64,
    folder: bool,
}

/// A word of a file name; `*` stands for anything, and `*.pdf` for how the name ends.
fn name_pattern(word: &str) -> Result<Regex, String> {
    let body = word.split('*').map(regex::escape).collect::<Vec<_>>().join(".*");
    let end = if word.contains('*') && !word.ends_with('*') { "$" } else { "" };
    RegexBuilder::new(&format!("{}{end}", body.trim_start_matches(".*"))).case_insensitive(true).build().map_err(|error| error.to_string())
}

/// Which folders a walk stays out of: programs' own, builds beside a project's files, and those in `closed`.
#[derive(Clone)]
pub struct Rules {
    skip: HashSet<OsString>,
    built: HashSet<OsString>,
    closed: HashSet<PathBuf>,
}

impl Rules {
    pub fn new(closed: HashSet<PathBuf>) -> Self {
        let set = |list: &[&str]| list.iter().map(OsString::from).collect();
        Self { skip: set(SKIP), built: set(BUILT), closed }
    }

    pub fn skip(&self, entry: &ignore::DirEntry) -> bool {
        if entry.depth() == 0 || !entry.file_type().is_some_and(|kind| kind.is_dir()) {
            return false;
        }
        let (name, path) = (entry.file_name(), entry.path());
        self.skip.contains(name) || self.closed.contains(path) || path.join("CACHEDIR.TAG").exists()
            || (self.built.contains(name) && path.parent().is_some_and(|parent| PROJECT.iter().any(|mark| parent.join(mark).exists())))
    }
}

pub fn answer(request: Request) -> Result<Value, String> {
    let deadline = Deadline::new(request.deadline_ms);
    // Looking inside needs time after the walk.
    let walk = Deadline::new(if request.inside { request.deadline_ms * 3 / 5 } else { request.deadline_ms });
    let names = request.words.iter().map(|word| name_pattern(word)).collect::<Result<Vec<_>, _>>()?;
    let rules = Rules::new(request.closed.iter().cloned().collect());
    let endings: Vec<String> = request.endings.iter().map(|ending| ending.to_lowercase()).collect();
    let mut found: Vec<Found> = Vec::new();
    let mut walked = 0;
    for root in &request.roots {
        let (all, count) = (Mutex::new(Vec::new()), AtomicUsize::new(0));
        let rules = rules.clone();
        WalkBuilder::new(root)
            .hidden(false).follow_links(false).same_file_system(true).threads(threads())
            .filter_entry(move |entry| !rules.skip(entry))
            .build_parallel()
            .run(|| {
                let mut mine = Collected { items: Vec::new(), seen: 0, into: &all, count: &count };
                let (walk, names, endings, inside) = (&walk, &names, &endings, request.inside);
                Box::new(move |entry| {
                    if walk.over() {
                        return WalkState::Quit;
                    }
                    let Ok(entry) = entry else { return WalkState::Continue };
                    let Some(kind) = entry.file_type() else { return WalkState::Continue };
                    if entry.depth() == 0 || !(kind.is_file() || (kind.is_dir() && !inside && endings.is_empty())) {
                        return WalkState::Continue;
                    }
                    mine.seen += 1;
                    let name = entry.file_name().to_string_lossy();
                    if !endings.is_empty() && !endings.iter().any(|ending| name.to_lowercase().ends_with(ending.as_str())) {
                        return WalkState::Continue;
                    }
                    if !inside && !named(names, &name, entry.path(), root) {
                        return WalkState::Continue;
                    }
                    if let Ok(meta) = entry.metadata() {
                        let changed = meta.modified().ok().and_then(|at| at.duration_since(UNIX_EPOCH).ok()).map_or(0, |at| at.as_secs());
                        mine.items.push(Found { folder: kind.is_dir(), changed, size: meta.len(), path: entry.into_path() });
                    }
                    WalkState::Continue
                })
            });
        walked += count.into_inner();
        found.append(&mut all.into_inner().expect("no walker panics"));
    }
    found.sort_unstable_by(|a, b| b.changed.cmp(&a.changed).then_with(|| a.path.cmp(&b.path)));
    let shown = |file: &Found, lines: Value| json!({ "path": file.path.to_string_lossy(), "changed": file.changed, "size": file.size, "folder": file.folder, "lines": lines });
    if !request.inside {
        let hits: Vec<Value> = found.iter().take(request.limit).map(|file| shown(file, json!([]))).collect();
        return Ok(json!({ "hits": hits, "matched": found.len(), "walked": walked, "stopped": walk.cut() }));
    }
    let words = Words::new(&request.words)?;
    let (next, matched, read) = (AtomicUsize::new(0), AtomicUsize::new(0), AtomicUsize::new(0));
    let hits = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..threads() {
            scope.spawn(|| {
                let mut buffer = Vec::new();
                while matched.load(Ordering::Relaxed) < request.limit && !deadline.over() {
                    let at = next.fetch_add(1, Ordering::Relaxed);
                    let Some(file) = found.get(at) else { break };
                    read.fetch_add(1, Ordering::Relaxed);
                    if let Some(lines) = look_inside(&file.path, &words, &mut buffer) {
                        matched.fetch_add(1, Ordering::Relaxed);
                        hits.lock().expect("no reader panics").push((at, shown(file, lines)));
                    }
                }
            });
        }
    });
    let mut hits = hits.into_inner().expect("no reader panics");
    hits.sort_unstable_by_key(|(at, _)| *at);
    hits.truncate(request.limit);
    let read = read.into_inner();
    Ok(json!({ "hits": hits.into_iter().map(|(_, hit)| hit).collect::<Vec<_>>(), "matched": matched.into_inner(), "walked": walked,
               "read": read, "stopped": walk.cut() || read < found.len() }))
}

/// Every word stands in the path below the searched folder, and one of them in the name itself.
fn named(names: &[Regex], name: &str, path: &Path, root: &Path) -> bool {
    if names.is_empty() {
        return true;
    }
    if !names.iter().any(|word| word.is_match(name)) {
        return false;
    }
    names.len() == 1 || {
        let below = path.strip_prefix(root).unwrap_or(path).to_string_lossy();
        names.iter().all(|word| word.is_match(name) || word.is_match(&below))
    }
}

/// One walker thread's finds, handed over when it ends.
struct Collected<'a> {
    items: Vec<Found>,
    seen: usize,
    into: &'a Mutex<Vec<Found>>,
    count: &'a AtomicUsize,
}

impl Drop for Collected<'_> {
    fn drop(&mut self) {
        self.count.fetch_add(self.seen, Ordering::Relaxed);
        if let Ok(mut all) = self.into.lock() {
            all.append(&mut self.items);
        }
    }
}

/// The best lines of a text file that holds every word, or None.
fn look_inside(path: &Path, words: &Words, buffer: &mut Vec<u8>) -> Option<Value> {
    buffer.clear();
    let mut file = std::fs::File::open(path).ok()?;
    (&mut file).take(8192).read_to_end(buffer).ok()?;
    if buffer.contains(&0) {
        return None; // not text
    }
    file.take(INSIDE - 8192).read_to_end(buffer).ok()?;
    if words.found(buffer) != words.all() {
        return None;
    }
    let (mut lines, mut at, mut number, mut counted) = (Vec::new(), 0, 1, 0);
    while let Some(hit) = words.any.find_at(buffer, at) {
        let start = memrchr(b'\n', &buffer[..hit.start()]).map_or(0, |index| index + 1);
        let end = memchr(b'\n', &buffer[hit.start()..]).map_or(buffer.len(), |index| hit.start() + index);
        number += memchr_iter(b'\n', &buffer[counted..start]).count();
        counted = start;
        let line = String::from_utf8_lossy(&buffer[start..end]);
        lines.push((words.found(line.as_bytes()).count_ones(), number, cut(&line, hit.start() - start, 240)));
        at = end + 1;
        if at >= buffer.len() || lines.len() >= 200 {
            break;
        }
    }
    lines.sort_by_key(|(count, number, _)| (std::cmp::Reverse(*count), *number));
    lines.truncate(LINES);
    lines.sort_by_key(|(_, number, _)| *number);
    Some(lines.into_iter().map(|(_, number, text)| json!({ "line": number, "text": text })).collect())
}
