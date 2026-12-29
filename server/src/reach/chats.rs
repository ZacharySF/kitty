//! The coding agents' chats: which there are, which speak of something, and one of them to read.

use std::collections::{BTreeMap, HashMap};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use memchr::{memchr, memchr_iter, memrchr};
use regex::bytes::Regex;
use serde::Deserialize;
use serde_json::{json, Map, Value};

use super::logs::{self, Agent, Event, Who};
use super::typos::{best, Fit, Typos};
use super::{passage, threads, Deadline, Words};

const CHUNK: usize = 1024 * 1024;
/// Lines shown of one chat that a search found.
const HITS: usize = 3;
const PROMPTS: usize = 6;
/// More of one turn than is ever shown of it (kitty.core.rika.chat_tools).
const TURN: usize = 8000;
const CHANGED: usize = 60;
/// The folders omp keeps beside a session that hold no chat.
const NO_CHATS: &[&str] = &["local", "blobs", "changes", "mcp", "url-search", "btw-history", "annotation-drafts"];

#[derive(Clone, Deserialize)]
struct Source {
    agent: Agent,
    root: PathBuf,
}

/// Times are milliseconds since 1970.
#[derive(Deserialize)]
pub struct Request {
    sources: Vec<Source>,
    #[serde(default)]
    words: Vec<String>,
    /// A part of the folder the chat ran in.
    #[serde(default)]
    project: String,
    #[serde(default)]
    from: Option<i64>,
    #[serde(default)]
    to: Option<i64>,
    limit: usize,
    deadline_ms: u64,
}

#[derive(Deserialize)]
pub struct One {
    sources: Vec<Source>,
    id: String,
    /// The subagent whose own chat to read.
    #[serde(default)]
    subagent: String,
    /// The line of the log to begin at.
    #[serde(default)]
    line: usize,
    turns: usize,
    characters: usize,
}

struct Log {
    agent: Agent,
    path: PathBuf,
    /// The chat's own id, as the agent resumes it by.
    id: String,
    /// The subagent's name; empty for the chat itself.
    sub: String,
    folder: String,
    changed: i64,
}

#[derive(Default)]
struct Head {
    cwd: String,
    title: String,
    /// What was asked first, for a chat that has no title.
    asked: String,
    parent: String,
    replaced: bool,
}

impl Head {
    fn learn(&mut self, event: &Event) {
        match event {
            Event::Said { who: Who::You, text, .. } if self.asked.is_empty() => self.asked = passage(text.trim(), 0, 0, 600).to_owned(),
            Event::Title(title) if !title.is_empty() => self.title = title.clone(),
            Event::Head { cwd, title, parent, replaced } => {
                if self.cwd.is_empty() {
                    self.cwd = cwd.clone();
                }
                if self.title.is_empty() {
                    self.title = title.clone();
                }
                if !parent.is_empty() {
                    (self.parent, self.replaced) = (parent.clone(), *replaced);
                }
            }
            _ => {}
        }
    }
}

fn entries(folder: &Path) -> impl Iterator<Item = (std::fs::DirEntry, std::fs::FileType)> {
    std::fs::read_dir(folder).into_iter().flatten().flatten().filter_map(|entry| entry.file_type().ok().map(|kind| (entry, kind)))
}

fn log(agent: Agent, entry: &std::fs::DirEntry, folder: &str, chat: Option<&str>, sub: &str) -> Option<Log> {
    let path = entry.path();
    let stem = path.file_stem()?.to_str()?;
    if path.extension()? != "jsonl" || stem.starts_with("__") {
        return None;
    }
    let own = match agent {
        Agent::Omp => stem.split_once('_').map_or(stem, |(_, id)| id),
        Agent::Claude => stem,
        Agent::Codex => stem.get(stem.len().saturating_sub(36)..).unwrap_or(stem),
    };
    let changed = entry.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as i64;
    Some(Log { agent, id: chat.unwrap_or(own).to_owned(), sub: sub.to_owned(), folder: folder.to_owned(), changed, path })
}

/// The logs of the subagents under a chat's own folder, theirs included.
fn subagents(agent: Agent, folder: &Path, bucket: &str, chat: &str, above: &str, logs: &mut Vec<Log>) {
    for (entry, kind) in entries(folder) {
        let name = entry.file_name().to_string_lossy().into_owned();
        if kind.is_dir() && !NO_CHATS.contains(&name.as_str()) {
            let above = if agent == Agent::Omp { format!("{above}{name}.") } else { String::new() };
            subagents(agent, &entry.path(), bucket, chat, &above, logs);
        } else if kind.is_file() {
            let sub = format!("{above}{}", name.trim_end_matches(".jsonl"));
            logs.extend(log(agent, &entry, bucket, Some(chat), &sub));
        }
    }
}

/// Every chat's log of the sources and, with `subs`, their subagents'. Links are not followed.
fn find(sources: &[Source], subs: bool) -> Vec<Log> {
    let mut folders = Vec::new();
    for source in sources {
        let mut level = vec![source.root.clone()];
        for _ in 0..if source.agent == Agent::Codex { 3 } else { 1 } {
            level = level.iter().flat_map(|folder| entries(folder)).filter(|(_, kind)| kind.is_dir()).map(|(entry, _)| entry.path()).collect();
        }
        folders.extend(level.into_iter().map(|folder| (source.agent, folder)));
    }
    let (next, all) = (AtomicUsize::new(0), Mutex::new(Vec::new()));
    std::thread::scope(|scope| {
        for _ in 0..threads() {
            scope.spawn(|| {
                let mut mine = Vec::new();
                while let Some((agent, folder)) = folders.get(next.fetch_add(1, Ordering::Relaxed)) {
                    let bucket = folder.file_name().unwrap_or_default().to_string_lossy().into_owned();
                    for (entry, kind) in entries(folder) {
                        if kind.is_file() {
                            let Some(chat) = log(*agent, &entry, &bucket, None, "") else { continue };
                            if subs {
                                subagents(*agent, &chat.path.with_extension(""), &bucket, &chat.id, "", &mut mine);
                            }
                            mine.push(chat);
                        }
                    }
                }
                all.lock().expect("no reader panics").append(&mut mine);
            });
        }
    });
    let mut all = all.into_inner().expect("no reader panics");
    // The chats themselves before their subagents, newest first.
    all.sort_unstable_by(|a, b| (!a.sub.is_empty()).cmp(&!b.sub.is_empty()).then(b.changed.cmp(&a.changed)).then_with(|| a.path.cmp(&b.path)));
    all
}

/// Call `line(number, bytes)` for the lines of a log, all or only those `only` is in, until it says stop.
fn read(path: &Path, only: Option<&Regex>, deadline: &Deadline, mut line: impl FnMut(usize, &[u8]) -> bool) {
    let Ok(mut file) = File::open(path) else { return };
    let (mut buffer, mut held, mut number, mut ended) = (vec![0; CHUNK], 0, 1, false);
    while !ended && !deadline.over() {
        if held == buffer.len() {
            buffer.resize(buffer.len() * 2, 0);
        }
        match file.read(&mut buffer[held..]) {
            Ok(0) | Err(_) => ended = true,
            Ok(count) => held += count,
        }
        let whole = if ended { held } else { memrchr(b'\n', &buffer[..held]).map_or(0, |index| index + 1) };
        if whole == 0 || (!ended && held < buffer.len()) {
            continue; // fill the buffer first: a read may be short
        }
        let text = &buffer[..whole];
        let mut at = 0;
        while at < whole {
            let (start, end);
            if let Some(only) = only {
                let Some(hit) = only.find_at(text, at) else { break };
                start = memrchr(b'\n', &text[at..hit.start()]).map_or(at, |index| at + index + 1);
                end = memchr(b'\n', &text[hit.start()..]).map_or(whole, |index| hit.start() + index);
                number += memchr_iter(b'\n', &text[at..start]).count();
            } else {
                start = at;
                end = memchr(b'\n', &text[at..]).map_or(whole, |index| at + index);
            }
            if !line(number, &text[start..end]) {
                return;
            }
            number += 1;
            at = end + 1;
        }
        number += memchr_iter(b'\n', &text[at.min(whole)..]).count();
        buffer.copy_within(whole..held, 0);
        held -= whole;
    }
}

/// The folder, title and origin a log begins with. omp's fixed title line and header come first.
fn head_of(log: &Log) -> Head {
    let (mut head, mut left) = (Head::default(), 30);
    read(&log.path, None, &Deadline::new(1000), |_, line| {
        logs::events(log.agent, line, !log.sub.is_empty()).iter().for_each(|event| head.learn(event));
        left -= 1;
        left > 0 && (head.cwd.is_empty() || (head.title.is_empty() && head.asked.is_empty()))
    });
    head
}

#[derive(Default)]
struct Told {
    head: Head,
    first: i64,
    last: i64,
    prompts: Vec<Value>,
    asked: usize,
    tools: usize,
    changed: Vec<String>,
}

impl Told {
    fn change(&mut self, path: &str) {
        let path = if path.starts_with('/') || path.starts_with('~') { path.to_owned() } else { format!("{}/{path}", self.head.cwd) };
        if !path.contains("://") && !self.changed.contains(&path) {
            self.changed.push(path);
        }
    }
}

struct Span(Option<i64>, Option<i64>);

impl Span {
    fn holds(&self, at: i64) -> bool {
        self.0.is_none_or(|from| at >= from) && self.1.is_none_or(|to| at < to)
    }
}

/// What a whole log says within a span of time.
fn tell(log: &Log, span: &Span, deadline: &Deadline) -> Told {
    let mut told = Told::default();
    read(&log.path, None, deadline, |number, line| {
        if !logs::speaks(log.agent, line) || logs::is_output(line) {
            return true;
        }
        for event in logs::events(log.agent, line, !log.sub.is_empty()) {
            told.head.learn(&event);
            let (Event::Said { at, .. } | Event::Tool { at, .. } | Event::Changed { at, .. }) = event else { continue };
            if !span.holds(at) {
                continue;
            }
            told.first = if told.first == 0 { at } else { told.first.min(at) };
            told.last = told.last.max(at);
            match event {
                Event::Said { who: Who::You | Who::Task, at, text } => {
                    told.asked += 1;
                    if told.prompts.len() < PROMPTS {
                        told.prompts.push(json!({ "line": number, "at": at, "text": passage(text.trim(), 0, 0, 2000) }));
                    }
                }
                Event::Tool { .. } => told.tools += 1,
                Event::Changed { path, .. } => told.change(&path),
                _ => {}
            }
        }
        true
    });
    told
}

fn base(log: &Log, head: &Head) -> Map<String, Value> {
    let Value::Object(map) = json!({
        "agent": match log.agent { Agent::Omp => "omp", Agent::Claude => "claude", Agent::Codex => "codex" },
        "id": log.id, "title": if head.title.is_empty() { &head.asked } else { &head.title }, "folder": head.cwd,
    }) else { unreachable!() };
    map
}

/// The project a chat belongs to holds the words given for it.
fn of_project(log: &Log, head: &Head, project: &str) -> bool {
    let folder = project.trim_matches('/').replace('/', "-");
    project.is_empty() || log.folder.to_lowercase().contains(&folder) || head.cwd.to_lowercase().contains(project)
}

pub fn answer(mut request: Request) -> Result<Value, String> {
    request.project = request.project.to_lowercase();
    if request.words.is_empty() { list(&request) } else { search(&request) }
}

fn list(request: &Request) -> Result<Value, String> {
    let deadline = Deadline::new(request.deadline_ms);
    let span = Span(request.from, request.to);
    let (chats, subs): (Vec<Log>, Vec<Log>) = find(&request.sources, true).into_iter().partition(|log| log.sub.is_empty());
    let mut under: HashMap<&str, Vec<&Log>> = HashMap::new();
    for sub in &subs {
        under.entry(&sub.id).or_default().push(sub);
    }
    let touched = |log: &Log| request.from.is_none_or(|from| log.changed >= from);
    let of_project: Vec<&Log> = chats.iter().filter(|log| touched(log) && (request.project.is_empty() || of_project(log, &head_of(log), &request.project))).collect();
    let (next, kept, shown) = (AtomicUsize::new(0), AtomicUsize::new(0), Mutex::new(Vec::new()));
    std::thread::scope(|scope| {
        for _ in 0..threads() {
            scope.spawn(|| {
                while kept.load(Ordering::Relaxed) < request.limit && !deadline.over() {
                    let at = next.fetch_add(1, Ordering::Relaxed);
                    let Some(chat) = of_project.get(at) else { break };
                    let mut told = tell(chat, &span, &deadline);
                    let helpers = under.get(chat.id.as_str()).map_or(&[][..], Vec::as_slice);
                    let mut agents = 0;
                    for helper in helpers.iter().filter(|log| touched(log)) {
                        let theirs = tell(helper, &span, &deadline);
                        if theirs.last > 0 {
                            agents += 1;
                            told.tools += theirs.tools;
                            theirs.changed.iter().for_each(|path| told.change(path));
                        }
                    }
                    if told.last == 0 && agents == 0 {
                        continue; // nothing was said in that time
                    }
                    kept.fetch_add(1, Ordering::Relaxed);
                    let mut chat = base(chat, &told.head);
                    chat.extend([
                        ("from".into(), json!(told.first)), ("to".into(), json!(told.last)), ("asked".into(), json!(told.asked)),
                        ("prompts".into(), json!(told.prompts)), ("tool_calls".into(), json!(told.tools)), ("subagents".into(), json!(agents)),
                        ("changed_count".into(), json!(told.changed.len())), ("changed".into(), json!(told.changed.iter().take(CHANGED).collect::<Vec<_>>())),
                        ("continues".into(), if told.head.replaced { json!(told.head.parent) } else { Value::Null }),
                    ]);
                    shown.lock().expect("no reader panics").push((at, chat));
                }
            });
        }
    });
    let mut shown = shown.into_inner().expect("no reader panics");
    shown.sort_by_key(|(at, _)| *at);
    let more = next.into_inner() < of_project.len() || shown.len() > request.limit;
    shown.truncate(request.limit);
    Ok(json!({ "chats": shown.into_iter().map(|(_, chat)| chat).collect::<Vec<_>>(), "all": chats.len(), "more": more, "stopped": deadline.cut() }))
}

/// A line of a chat with some of the words in it.
struct Hit {
    who: Who,
    bits: u32,
    /// The words that are there only mistyped, as they were typed.
    typed: Vec<(usize, String)>,
    at: i64,
    line: usize,
    sub: String,
    text: String,
}

/// What a search found in one chat: the words by who said them, and the lines to show.
#[derive(Default)]
struct Match {
    title: u32,
    you: u32,
    talk: u32,
    output: u32,
    /// The words mistyped in a title, and by the user.
    title_typos: Vec<(usize, String)>,
    you_typos: u32,
    hits: Vec<Hit>,
}

fn bits(typos: &[(usize, String)]) -> u32 {
    typos.iter().fold(0, |bits, (word, _)| bits | 1u32 << word)
}

impl Match {
    fn join(&mut self, mut other: Match) {
        self.title |= other.title;
        self.you |= other.you;
        self.talk |= other.talk;
        self.output |= other.output;
        self.title_typos.append(&mut other.title_typos);
        self.you_typos |= other.you_typos;
        self.hits.append(&mut other.hits);
    }

    fn exact(&self) -> u32 {
        self.title | self.you | self.talk | self.output
    }

    /// The words that are in this chat only mistyped.
    fn mistyped(&self) -> u32 {
        (bits(&self.title_typos) | self.you_typos) & !self.exact()
    }

    /// Whether the words it has are in 0 its title, 1 what was asked too, 2 what was said, or 3 only a tool's output.
    fn place(&self) -> u8 {
        let mistyped = self.mistyped();
        let title = self.title | (bits(&self.title_typos) & mistyped);
        let you = title | self.you | (self.you_typos & mistyped);
        let has = self.exact() | mistyped;
        [title, you, you | self.talk].iter().position(|part| *part == has).unwrap_or(3) as u8
    }

    /// The lines to show of it. A mistyped word is shown only where the chat has it no other way, and then first.
    fn lines(&mut self) -> Vec<Hit> {
        let mistyped = self.mistyped();
        self.hits.iter_mut().for_each(|hit| hit.typed.retain(|(word, _)| mistyped & 1u32 << word != 0));
        self.hits.retain(|hit| hit.bits != 0 || !hit.typed.is_empty());
        self.hits.sort_by_key(|hit| (hit.typed.is_empty(), hit.who, std::cmp::Reverse(hit.bits.count_ones()), hit.at));
        self.hits.truncate(HITS);
        self.hits.sort_by_key(|hit| hit.at);
        std::mem::take(&mut self.hits)
    }
}

fn look(log: &Log, words: &Words, typos: &Typos, request: &Request, deadline: &Deadline) -> Option<Match> {
    let (mut found, sub, span) = (Match::default(), !log.sub.is_empty(), Span(request.from, request.to));
    if !request.project.is_empty() && !of_project(log, &head_of(log), &request.project) {
        return None;
    }
    // A subagent's log has nothing the user typed.
    let forgiving = !sub && !typos.is_empty();
    let slips = |text: &str, exact: u32| typos.found(text, exact).into_iter().map(|typo| (typo.at, (typo.word, typo.typed.to_owned()))).unzip::<_, _, Vec<_>, Vec<_>>();
    read(&log.path, Some(if forgiving { &words.any_or_typed } else { &words.any }), deadline, |number, line| {
        let output = logs::is_output(line);
        if !logs::speaks(log.agent, line) || (output && (found.talk == words.all() || found.output == words.all())) {
            return true;
        }
        if forgiving && !words.any.is_match(line) && (output || !logs::is_typed(log.agent, line)) {
            return true;
        }
        for event in logs::events(log.agent, line, sub) {
            let (who, at, text) = match event {
                Event::Title(title) | Event::Head { title, .. } => {
                    if !sub {
                        let exact = words.found(title.as_bytes());
                        found.title |= exact;
                        found.title_typos.extend(slips(&title, exact).1);
                    }
                    continue;
                }
                Event::Said { who, at, text } => (who, at, text),
                Event::Tool { at, name, target, note } => (Who::Agent, at, format!("{name} {target} {note}")),
                Event::Changed { .. } => continue,
            };
            if !span.holds(at) {
                continue;
            }
            let exact = words.found(text.as_bytes());
            let (places, typed) = if who == Who::You { slips(&text, exact) } else { Default::default() };
            if exact == 0 && typed.is_empty() {
                continue;
            }
            match who {
                Who::You => found.you |= exact,
                Who::Output => found.output |= exact,
                _ => found.talk |= exact,
            }
            let new = bits(&typed) & !found.you_typos;
            found.you_typos |= new;
            // The first line with a word mistyped is kept beside the exact ones: the chat may have the word no other way.
            if new != 0 || found.hits.iter().filter(|hit| hit.who == who && (hit.bits == 0) == (exact == 0)).count() < HITS {
                let start = words.any.find(text.as_bytes()).map(|hit| hit.start()).into_iter().chain(places).min().unwrap_or(0);
                found.hits.push(Hit { who, bits: exact, typed, at, line: number, sub: log.sub.clone(), text: passage(&text, start, 8000, 2000).to_owned() });
            }
        }
        // Asked about it, with enough lines to show: the rest of this log adds nothing.
        !(found.you == words.all() && found.hits.len() >= HITS)
    });
    (found.exact() | found.mistyped() != 0).then_some(found)
}

/// Calls `each` with the logs in their order, on every thread, while `go` says so.
fn every<'l>(logs: &[&'l Log], go: impl Fn() -> bool + Sync, each: impl Fn(&'l Log) + Sync) {
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        for _ in 0..threads() {
            scope.spawn(|| {
                while go() {
                    let Some(log) = logs.get(next.fetch_add(1, Ordering::Relaxed)) else { break };
                    each(log);
                }
            });
        }
    });
}

fn search(request: &Request) -> Result<Value, String> {
    let (deadline, words, typos) = (Deadline::new(request.deadline_ms), Words::new(&request.words)?, Typos::new(&request.words));
    let logs = find(&request.sources, true);
    let (matches, titles, read) = (Mutex::new(HashMap::<(u8, &str), Match>::new()), AtomicUsize::new(0), AtomicUsize::new(0));
    let go = || titles.load(Ordering::Relaxed) < request.limit && !deadline.over();
    let look_at = |log| {
        read.fetch_add(1, Ordering::Relaxed);
        if let Some(found) = look(log, &words, &typos, request, &deadline) {
            titles.fetch_add(usize::from(found.title == words.all()), Ordering::Relaxed);
            matches.lock().expect("no reader panics").entry((log.agent as u8, log.id.as_str())).or_default().join(found);
        }
    };
    let (chats, mut subs): (Vec<&Log>, Vec<&Log>) = logs.iter().filter(|log| request.from.is_none_or(|from| log.changed >= from)).partition(|log| log.sub.is_empty());
    let wanted = chats.len() + subs.len();
    // Newest first, until the list is full of titles with every word: nothing older comes before those.
    every(&chats, go, look_at);
    // Most of the bytes are subagents' logs, and those say nothing that puts a chat among the first: they are read only
    // while the list is not full, and not for a chat where every word was said already.
    {
        let matches = matches.lock().expect("no reader panics");
        let whole = |found: &Match| found.exact() | found.mistyped() == words.all();
        if matches.values().filter(|found| whole(found)).count() >= request.limit {
            subs.clear();
        }
        subs.retain(|log| matches.get(&(log.agent as u8, log.id.as_str())).is_none_or(|found| !whole(found) || found.place() > 2));
    }
    every(&subs, go, look_at);
    let read = read.into_inner();
    let mut matches = matches.into_inner().expect("no reader panics");
    let ranked = logs.iter().filter(|log| log.sub.is_empty()).filter_map(|log| {
        let found = matches.remove(&(log.agent as u8, log.id.as_str()))?;
        let (mistyped, newest) = (found.mistyped(), std::cmp::Reverse(log.changed));
        let missing = (words.all() & !(found.exact() | mistyped)).count_ones();
        Some((Fit { missing, mistyped: mistyped != 0, place: found.place(), newest }, (log, found)))
    }).collect();
    let (ranked, matched) = best(ranked, request.limit);
    let as_typed = |typed: &[(usize, String)]| typed.iter().map(|(word, typed)| (request.words[*word].clone(), json!(typed))).collect::<Map<_, _>>();
    let shown: Vec<Value> = ranked.into_iter().map(|(fit, (log, mut found))| {
        let head = head_of(log);
        let mut chat = base(log, &head);
        let (exact, mistyped) = (found.exact(), found.mistyped());
        found.title_typos.retain(|(word, _)| mistyped & 1u32 << word != 0);
        let missing: Vec<&String> = request.words.iter().enumerate().filter(|(word, _)| (exact | mistyped) & 1u32 << word == 0).map(|(_, word)| word).collect();
        chat.extend([
            ("to".into(), json!(log.changed)),
            ("found_in".into(), json!(["title", "prompts", "conversation", "tool output"][fit.place as usize])),
            ("missing".into(), json!(missing)),
            ("title_typed".into(), json!(as_typed(&found.title_typos))),
            ("hits".into(), found.lines().iter().map(|hit| json!({ "line": hit.line, "at": hit.at, "who": hit.who.name(), "subagent": hit.sub, "text": hit.text,
                "typed": as_typed(&hit.typed) })).collect()),
            ("continues".into(), if head.replaced { json!(head.parent) } else { Value::Null }),
        ]);
        Value::Object(chat)
    }).collect();
    let chats = logs.iter().filter(|log| log.sub.is_empty()).count();
    Ok(json!({ "chats": shown, "matched": matched, "all": chats, "logs": logs.len(), "read": read, "full": read < wanted && !deadline.cut(), "stopped": deadline.cut() }))
}

/// One chat as a conversation: what was said, a line per tool call, its subagents and the files they changed.
pub fn one(request: One) -> Result<Value, String> {
    let wanted = request.id.to_lowercase();
    let (chats, subs): (Vec<Log>, Vec<Log>) = find(&request.sources, true).into_iter().partition(|log| log.sub.is_empty());
    let chat = chats.iter().find(|log| log.id.to_lowercase() == wanted)
        .or_else(|| (wanted.len() >= 8).then(|| chats.iter().find(|log| log.id.to_lowercase().starts_with(&wanted))).flatten())
        .ok_or("no chat has that id")?;
    let mut helpers: Vec<&Log> = subs.iter().filter(|log| log.agent == chat.agent && log.id == chat.id).collect();
    helpers.sort_by_key(|log| &log.sub);
    let log = if request.subagent.is_empty() { chat } else {
        helpers.iter().find(|log| log.sub.eq_ignore_ascii_case(&request.subagent)).copied().ok_or("that chat has no such subagent")?
    };
    let (deadline, everything) = (Deadline::new(10_000), Span(None, None));
    let mut told = tell(log, &everything, &deadline);
    let (mut turns, mut size, mut next, sub) = (Vec::<Value>::new(), 0, None, !log.sub.is_empty());
    read(&log.path, None, &deadline, |number, line| {
        if number < request.line || !logs::speaks(log.agent, line) || logs::is_output(line) {
            return true;
        }
        let said: Vec<Value> = logs::events(log.agent, line, sub).into_iter().filter_map(|event| match event {
            Event::Said { who, at, text } if who != Who::Output => Some(json!({ "line": number, "at": at, "who": who.name(), "text": text })),
            Event::Tool { at, name, target, note } => {
                let what = [target, note].into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join(": ");
                Some(json!({ "line": number, "at": at, "who": "tool", "text": format!("{name} {what}").trim_end() }))
            }
            _ => None,
        }).collect();
        if said.is_empty() {
            return true;
        }
        if turns.len() >= request.turns || size >= request.characters {
            next = Some(number);
            return false;
        }
        for mut turn in said {
            let text = turn["text"].as_str().unwrap_or_default();
            if text.len() > TURN {
                turn["text"] = json!(passage(text, 0, 0, TURN));
            }
            size += turn["text"].as_str().map_or(0, str::len);
            turns.push(turn);
        }
        true
    });
    let mut listed = Vec::new();
    if log.sub.is_empty() && request.line == 0 {
        for helper in helpers {
            let theirs = tell(helper, &everything, &deadline);
            theirs.changed.iter().for_each(|path| told.change(path));
            let task = theirs.prompts.first().map_or(Value::Null, |prompt| prompt["text"].clone());
            listed.push(json!({ "name": helper.sub, "task": task, "from": theirs.first, "to": theirs.last, "changed_count": theirs.changed.len() }));
        }
    }
    let mut answer = base(log, &told.head);
    answer.extend([
        ("subagent".into(), json!(log.sub)), ("from".into(), json!(told.first)), ("to".into(), json!(told.last)), ("asked".into(), json!(told.asked)),
        ("tool_calls".into(), json!(told.tools)), ("changed_count".into(), json!(told.changed.len())),
        ("changed".into(), json!(told.changed.iter().take(CHANGED).collect::<Vec<_>>())), ("subagents".into(), json!(listed)),
        ("turns".into(), json!(turns)), ("next".into(), json!(next)), ("stopped".into(), json!(deadline.cut())),
    ]);
    Ok(Value::Object(answer))
}

// Usage --------------------------------------------------------------------------

/// The numbers of one of omp's requests; the words around them are never kept.
#[derive(Deserialize)]
struct Spent {
    #[serde(rename = "type")]
    kind: String,
    timestamp: Option<String>,
    message: Option<Counted>,
    model: Option<String>,
    usage: Option<Tokens>,
}

#[derive(Deserialize)]
struct Counted {
    model: Option<String>,
    usage: Option<Tokens>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[derive(Default)]
struct Tokens {
    input: u64,
    output: u64,
    cache_read: u64,
    cache_write: u64,
    cost: Cost,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Cost {
    total: f64,
}

#[derive(Default)]
struct Sum {
    requests: u64,
    input: u64,
    output: u64,
    cache_read: u64,
    cache_write: u64,
    cost: f64,
}

impl Sum {
    fn add(&mut self, tokens: &Tokens) {
        self.requests += 1;
        self.input += tokens.input;
        self.output += tokens.output;
        self.cache_read += tokens.cache_read;
        self.cache_write += tokens.cache_write;
        self.cost += tokens.cost.total;
    }

    fn join(&mut self, other: &Sum) {
        self.requests += other.requests;
        self.input += other.input;
        self.output += other.output;
        self.cache_read += other.cache_read;
        self.cache_write += other.cache_write;
        self.cost += other.cost;
    }

    fn told(&self, name: &str, value: &str) -> Value {
        json!({ name: value, "requests": self.requests, "input": self.input, "output": self.output, "cache_read": self.cache_read,
                "cache_write": self.cache_write, "cost_usd": (self.cost * 100.0).round() / 100.0 })
    }
}

type Sums = BTreeMap<String, Sum>;

/// What omp's own logs say was spent in a span of time, by model and by folder.
pub fn usage(request: Request) -> Result<Value, String> {
    let (deadline, span) = (Deadline::new(request.deadline_ms), Span(request.from, request.to));
    let logs: Vec<Log> = find(&request.sources, true).into_iter().filter(|log| log.agent == Agent::Omp && request.from.is_none_or(|from| log.changed >= from)).collect();
    let (next, sums) = (AtomicUsize::new(0), Mutex::new((Sums::new(), Sums::new())));
    std::thread::scope(|scope| {
        for _ in 0..threads() {
            scope.spawn(|| {
                let (mut models, mut folders) = (Sums::new(), Sums::new());
                while !deadline.over() {
                    let Some(log) = logs.get(next.fetch_add(1, Ordering::Relaxed)) else { break };
                    let mut all = Sum::default();
                    read(&log.path, None, &deadline, |_, line| {
                        if !line[..line.len().min(48)].starts_with(b"{\"type\":\"m") || logs::is_output(line) {
                            return true;
                        }
                        let Ok(spent) = serde_json::from_slice::<Spent>(line) else { return true };
                        let at = spent.timestamp.and_then(|text| text.parse::<jiff::Timestamp>().ok()).map_or(0, |at| at.as_millisecond());
                        let (model, tokens) = match spent.message {
                            Some(message) if spent.kind == "message" => (message.model, message.usage),
                            _ => (spent.model, spent.usage),
                        };
                        if let (Some(model), Some(tokens), true) = (model, tokens, span.holds(at)) {
                            models.entry(model).or_default().add(&tokens);
                            all.add(&tokens);
                        }
                        true
                    });
                    if all.requests > 0 {
                        folders.entry(head_of(log).cwd).or_default().join(&all);
                    }
                }
                let mut sums = sums.lock().expect("no reader panics");
                models.iter().for_each(|(name, sum)| sums.0.entry(name.clone()).or_default().join(sum));
                folders.iter().for_each(|(name, sum)| sums.1.entry(name.clone()).or_default().join(sum));
            });
        }
    });
    let (models, folders) = sums.into_inner().expect("no reader panics");
    let told = |sums: &Sums, name: &str| {
        let mut rows: Vec<(&String, &Sum)> = sums.iter().collect();
        rows.sort_by(|a, b| b.1.cost.total_cmp(&a.1.cost));
        rows.iter().take(request.limit).map(|(value, sum)| sum.told(name, value)).collect::<Vec<_>>()
    };
    let mut total = Sum::default();
    models.values().for_each(|sum| total.join(sum));
    Ok(json!({ "total": total.told("of", "everything"), "models": told(&models, "model"), "folders": told(&folders, "folder"), "stopped": deadline.cut() }))
}
