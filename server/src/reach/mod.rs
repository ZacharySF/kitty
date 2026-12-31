//! `rika-server reach`: the fast half of what Rika reads on this computer (`kitty.core.rika.reach`).
//!
//! One request as JSON on stdin, one answer on stdout, then it exits:
//! `files` finds files by name or by what is in them, `chats` lists or searches the coding agents'
//! session logs, `chat` reads one of them as a conversation, `prompts` lists what the user typed to omp and `usage` adds
//! up what omp's logs cost.
//!
//! It only looks. What may be read, and what is blanked before a model sees it, is decided in one
//! place, `kitty.core.rika.guard`, which passes the folders to stay out of and checks every answer.
//! Every search has a deadline and says when it stopped early.

mod chats;
pub mod files;
mod logs;
mod prompts;
mod typos;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use regex::bytes::{Regex, RegexBuilder};
use serde_json::{json, Value};

/// When a search has to answer, and whether it had to leave something out.
pub struct Deadline {
    at: Instant,
    passed: AtomicBool,
}

impl Deadline {
    pub fn new(milliseconds: u64) -> Self {
        Self { at: Instant::now() + Duration::from_millis(milliseconds), passed: AtomicBool::new(false) }
    }

    pub fn over(&self) -> bool {
        if self.passed.load(Ordering::Relaxed) {
            return true;
        }
        let over = Instant::now() >= self.at;
        if over {
            self.passed.store(true, Ordering::Relaxed);
        }
        over
    }

    /// Whether anything was cut short.
    fn cut(&self) -> bool {
        self.passed.load(Ordering::Relaxed)
    }
}

/// The words of a search: each on its own, and any of them at once. Case does not matter.
pub struct Words {
    pub each: Vec<Regex>,
    pub any: Regex,
    /// The lines worth reading where the user may have mistyped a word: with any of them, or with something they typed.
    pub any_or_typed: Regex,
}

/// More words than anybody looks for, and few enough for a bit each.
const MOST: usize = 16;

impl Words {
    fn new(words: &[String]) -> Result<Self, String> {
        if words.len() > MOST {
            return Err(format!("use at most {MOST} words"));
        }
        let build = |pattern: &str| {
            RegexBuilder::new(pattern).case_insensitive(true).unicode(!pattern.is_ascii()).build().map_err(|error| error.to_string())
        };
        let quoted: Vec<String> = words.iter().map(|word| regex::escape(word)).collect();
        let any = quoted.join("|");
        Ok(Self { each: quoted.iter().map(|word| build(word)).collect::<Result<_, _>>()?, any_or_typed: build(&format!("{any}|(?-i:{})", logs::TYPED))?, any: build(&any)? })
    }

    /// One bit for every word.
    pub fn all(&self) -> u32 {
        (1u32 << self.each.len()) - 1
    }

    /// The words `text` holds, as bits.
    pub fn found(&self, text: &[u8]) -> u32 {
        self.each.iter().enumerate().filter(|(_, word)| word.is_match(text)).fold(0, |bits, (index, _)| bits | 1 << index)
    }
}

pub fn threads() -> usize {
    std::thread::available_parallelism().map_or(4, |count| count.get()).min(8)
}

/// The line of `text` that byte `at` is on, cut to about `width` bytes around it.
pub fn cut(text: &str, at: usize, width: usize) -> String {
    let at = at.min(text.len());
    let line_start = text.as_bytes()[..at].iter().rposition(|&byte| byte == b'\n').map_or(0, |index| index + 1);
    let line_end = text.as_bytes()[at..].iter().position(|&byte| byte == b'\n').map_or(text.len(), |index| at + index);
    let mut start = line_start.max(at.saturating_sub(width / 3));
    let mut end = line_end.min(start + width);
    while !text.is_char_boundary(start) {
        start -= 1;
    }
    while !text.is_char_boundary(end) {
        end += 1;
    }
    format!("{}{}{}", if start > line_start { "…" } else { "" }, text[start..end].trim(), if end < line_end { "…" } else { "" })
}

/// Text around byte `at`, whole lines and all, so that a key in it can be recognised before it is shortened.
pub fn passage(text: &str, at: usize, before: usize, after: usize) -> &str {
    let (mut start, mut end) = (at.saturating_sub(before), (at + after).min(text.len()));
    while !text.is_char_boundary(start) {
        start -= 1;
    }
    while !text.is_char_boundary(end) {
        end += 1;
    }
    &text[start..end]
}

pub fn command() -> i32 {
    let answer = (|| -> Result<Value, String> {
        let request: Value = serde_json::from_reader(std::io::stdin().lock()).map_err(|error| error.to_string())?;
        match request["op"].as_str() {
            Some("files") => files::answer(serde_json::from_value(request).map_err(|error| error.to_string())?),
            Some("chats") => chats::answer(serde_json::from_value(request).map_err(|error| error.to_string())?),
            Some("chat") => chats::one(serde_json::from_value(request).map_err(|error| error.to_string())?),
            Some("prompts") => prompts::answer(serde_json::from_value(request).map_err(|error| error.to_string())?),
            Some("usage") => chats::usage(serde_json::from_value(request).map_err(|error| error.to_string())?),
            _ => Err("unknown op".into()),
        }
    })();
    let failed = answer.is_err();
    println!("{}", answer.unwrap_or_else(|error| json!({ "error": error })));
    i32::from(failed)
}
