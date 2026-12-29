//! What one line of a coding agent's session log says, whichever agent wrote it.
//!
//! omp, Claude Code and Codex each write a line of JSON per event. The formats are not stable
//! interfaces: a line that says nothing known is skipped.

use memchr::memmem;
use serde::Deserialize;
use serde_json::Value;

use super::passage;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Omp,
    Claude,
    Codex,
}

/// Who a line's words come from. The order is how much a hit there says about the chat.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Who {
    You,
    Agent,
    /// An agent's order to a subagent.
    Task,
    /// The agent's own summary of what came before.
    Summary,
    /// What a tool printed.
    Output,
}

impl Who {
    pub fn name(self) -> &'static str {
        match self {
            Who::You => "you",
            Who::Agent => "agent",
            Who::Task => "task",
            Who::Summary => "summary",
            Who::Output => "output",
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Event {
    Head { cwd: String, title: String, parent: String, replaced: bool },
    Title(String),
    Said { who: Who, at: i64, text: String },
    Tool { at: i64, name: String, target: String, note: String },
    Changed { at: i64, path: String },
}

fn string(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// Milliseconds since 1970 of an ISO time, or of a number that already is; 0 without one.
fn time(value: &Value) -> i64 {
    value.as_i64().unwrap_or_else(|| value.as_str().and_then(|text| text.parse::<jiff::Timestamp>().ok()).map_or(0, |at| at.as_millisecond()))
}

/// The words of a message's content: a text, or blocks of them.
fn words(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => blocks.iter().filter_map(|block| match block["type"].as_str() {
            Some("text" | "input_text" | "output_text") => block["text"].as_str(),
            Some("image" | "input_image") => Some("[picture]"),
            _ => None,
        }).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// What a tool call worked on, in one short line.
fn target(arguments: &Value) -> String {
    for name in ["path", "file_path", "notebook_path", "command", "cmd", "pattern", "query", "url", "title", "task", "description", "action"] {
        let text = match &arguments[name] {
            Value::String(text) => text.clone(),
            Value::Array(parts) => parts.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "),
            _ => continue,
        };
        if !text.trim().is_empty() {
            return passage(text.trim(), 0, 0, 1000).replace('\n', " ");
        }
    }
    arguments["input"].as_str().map(|input| edited(input).join(", ")).unwrap_or_default()
}

/// The files an edit's text names, in the headers omp and Codex write.
fn edited(input: &str) -> Vec<String> {
    let mut paths: Vec<String> = Vec::new();
    for line in input.lines() {
        let path = line.strip_prefix("@@:open ")
            .or_else(|| ["*** Add File: ", "*** Update File: ", "*** Delete File: "].iter().find_map(|mark| line.strip_prefix(mark)))
            .or_else(|| line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')).and_then(|rest| rest.rsplit_once('#'))
                .filter(|(_, tag)| tag.len() == 4 && tag.bytes().all(|byte| byte.is_ascii_hexdigit())).map(|(path, _)| path));
        if let Some(path) = path.map(str::trim).filter(|path| !path.is_empty() && !path.contains("://")) {
            if !paths.iter().any(|known| known == path) {
                paths.push(path.to_owned());
            }
        }
    }
    paths
}

fn called(events: &mut Vec<Event>, at: i64, name: &str, arguments: &Value, note: String) {
    let changes: Vec<String> = match name {
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => ["file_path", "notebook_path"].iter().filter_map(|key| arguments[*key].as_str()).map(str::to_owned).collect(),
        "write" => arguments["path"].as_str().filter(|path| !path.contains("://")).map(str::to_owned).into_iter().collect(),
        "edit" | "apply_patch" => arguments["input"].as_str().map(edited).unwrap_or_default(),
        _ => Vec::new(),
    };
    events.push(Event::Tool { at, name: name.to_owned(), target: target(arguments), note });
    events.extend(changes.into_iter().map(|path| Event::Changed { at, path }));
}

/// Whether a line can say anything here, from its first bytes: most of a log is not conversation.
pub fn speaks(agent: Agent, line: &[u8]) -> bool {
    let head = &line[..line.len().min(48)];
    let has = |mark: &[u8]| head.windows(mark.len()).any(|part| part == mark);
    match agent {
        // omp writes the type first; an older log that does not is read whole.
        Agent::Omp => !has(b"{\"type\":\"") || [&b"\"message\""[..], b"\"session\"", b"\"title\"", b"\"change\"", b"\"compaction\"", b"\"branch_summary\""].iter().any(|mark| has(mark)),
        _ => true,
    }
}

/// Whether the line is a tool's output, as far as its first bytes tell.
pub fn is_output(line: &[u8]) -> bool {
    let head = &line[..line.len().min(400)];
    [&b"\"role\":\"toolResult\""[..], b"\"type\":\"tool_result\"", b"_call_output\""].iter().any(|mark| head.windows(mark.len()).any(|part| part == *mark))
}

/// What stands in the JSON of a line that holds a title or what the user typed, as an expression: inside a text these
/// quotes would be escaped.
pub const TYPED: &str = r#""user"|title"|"user_message"|"summary""#;

/// Whether a line with one of those marks is such a line of this agent's.
pub fn is_typed(agent: Agent, line: &[u8]) -> bool {
    let has = |mark: &[u8]| memmem::find(line, mark).is_some();
    match agent {
        Agent::Omp => has(b"\"user\"") || has(b"\"title\""),
        Agent::Claude => (has(b"\"user\"") && !has(b"\"tool_result\"")) || has(b"-title\"") || has(b"\"summary\""),
        Agent::Codex => has(b"\"user_message\""),
    }
}

/// Everything one line says. `sub`: the log is a subagent's, so what its user says is a task.
pub fn events(agent: Agent, line: &[u8], sub: bool) -> Vec<Event> {
    let Ok(entry) = serde_json::from_slice::<Value>(line) else { return Vec::new() };
    let mut events = Vec::new();
    match agent {
        Agent::Omp => omp(&entry, sub, &mut events),
        Agent::Claude => claude(&entry, sub, &mut events),
        Agent::Codex => codex(&entry, &mut events),
    }
    events.retain(|event| !matches!(event, Event::Said { text, .. } if text.trim().is_empty()));
    events
}

fn omp(entry: &Value, sub: bool, events: &mut Vec<Event>) {
    let at = time(&entry["timestamp"]);
    match entry["type"].as_str() {
        Some("title") => events.push(Event::Title(string(&entry["title"]))),
        Some("session") => {
            let continued = string(&entry["continuationOf"]);
            events.push(Event::Head {
                cwd: string(&entry["cwd"]), title: string(&entry["title"]),
                replaced: !continued.is_empty() || matches!(entry["forkTrigger"].as_str(), Some("rewind" | "edit" | "retry")),
                parent: if continued.is_empty() { string(&entry["parentSession"]) } else { continued },
            });
        }
        Some("compaction" | "branch_summary") => {
            let text = entry["shortSummary"].as_str().or(entry["summary"].as_str()).unwrap_or_default();
            events.push(Event::Said { who: Who::Summary, at, text: text.to_owned() });
        }
        Some("change") => events.push(Event::Changed { at: time(&entry["at"]), path: string(&entry["path"]) }),
        Some("message") => {
            let message = &entry["message"];
            let who = match message["role"].as_str() {
                Some("user") if sub || message["attribution"] == "agent" => Who::Task,
                Some("user") => Who::You,
                Some("assistant") => Who::Agent,
                Some("toolResult" | "bashExecution" | "pythonExecution") => Who::Output,
                _ => return,
            };
            events.push(Event::Said { who, at, text: words(&message["content"]) });
            for block in message["content"].as_array().into_iter().flatten().filter(|block| block["type"] == "toolCall") {
                let arguments = &block["arguments"];
                let note = [&block["intent"], &arguments["i"]].into_iter().find_map(Value::as_str).unwrap_or_default().to_owned();
                called(events, at, block["name"].as_str().unwrap_or("tool"), arguments, note);
            }
        }
        _ => {}
    }
}

fn claude(entry: &Value, sub: bool, events: &mut Vec<Event>) {
    let at = time(&entry["timestamp"]);
    match entry["type"].as_str() {
        Some("summary") => events.push(Event::Title(string(&entry["summary"]))),
        Some("ai-title") => events.push(Event::Title(string(&entry["aiTitle"]))),
        Some("custom-title") => events.push(Event::Title(string(&entry["customTitle"]))),
        Some(kind @ ("user" | "assistant")) => {
            if entry["cwd"].is_string() {
                events.push(Event::Head { cwd: string(&entry["cwd"]), title: String::new(), parent: String::new(), replaced: false });
            }
            let content = &entry["message"]["content"];
            if kind == "assistant" {
                events.push(Event::Said { who: Who::Agent, at, text: words(content) });
                for block in content.as_array().into_iter().flatten().filter(|block| block["type"] == "tool_use") {
                    called(events, at, block["name"].as_str().unwrap_or("tool"), &block["input"], String::new());
                }
                return;
            }
            for block in content.as_array().into_iter().flatten().filter(|block| block["type"] == "tool_result") {
                events.push(Event::Said { who: Who::Output, at, text: words(&block["content"]) });
            }
            let text = words(content);
            // Claude Code writes its own notes and slash commands as the user's words, in tags.
            if entry["isMeta"] != true && !text.starts_with('<') {
                events.push(Event::Said { who: if sub || entry["isSidechain"] == true { Who::Task } else { Who::You }, at, text });
            }
        }
        _ => {}
    }
}

fn codex(entry: &Value, events: &mut Vec<Event>) {
    let (at, payload) = (time(&entry["timestamp"]), &entry["payload"]);
    match (entry["type"].as_str(), payload["type"].as_str()) {
        (Some("session_meta"), _) => events.push(Event::Head { cwd: string(&payload["cwd"]), title: String::new(), parent: String::new(), replaced: false }),
        (Some("event_msg"), Some("user_message")) => events.push(Event::Said { who: Who::You, at, text: string(&payload["message"]) }),
        (Some("event_msg"), Some("agent_message")) => events.push(Event::Said { who: Who::Agent, at, text: string(&payload["message"]) }),
        (Some("response_item"), Some("function_call" | "custom_tool_call" | "local_shell_call")) => {
            let written = payload["arguments"].as_str().and_then(|text| serde_json::from_str::<Value>(text).ok());
            let arguments = written.unwrap_or_else(|| serde_json::json!({ "input": payload["input"], "command": payload["action"]["command"] }));
            called(events, at, payload["name"].as_str().unwrap_or("shell"), &arguments, String::new());
        }
        (Some("response_item"), Some("function_call_output" | "custom_tool_call_output")) => {
            events.push(Event::Said { who: Who::Output, at, text: string(&payload["output"]) });
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_omp_answer_says_its_words_its_tools_and_what_they_changed() {
        let line = br#"{"type":"message","timestamp":"2026-12-24T10:00:00.000Z","message":{"role":"assistant","content":[{"type":"thinking","thinking":"hm"},{"type":"text","text":"Fixed."},{"type":"toolCall","name":"edit","intent":"Fixing the month","arguments":{"input":"@@:open web/month.ts\n@@:find\na\n@@:rep\nb"}},{"type":"toolCall","name":"write","arguments":{"path":"agent://Main","content":"hi"}}]}}"#;
        let at = 1_798_106_400_000;
        assert_eq!(events(Agent::Omp, line, false), [
            Event::Said { who: Who::Agent, at, text: "Fixed.".into() },
            Event::Tool { at, name: "edit".into(), target: "web/month.ts".into(), note: "Fixing the month".into() },
            Event::Changed { at, path: "web/month.ts".into() },
            Event::Tool { at, name: "write".into(), target: "agent://Main".into(), note: String::new() },
        ]);
    }

    #[test]
    fn who_speaks_depends_on_who_wrote_it() {
        let said = |line: &str, sub| match events(Agent::Omp, line.as_bytes(), sub).pop() { Some(Event::Said { who, .. }) => Some(who), _ => None };
        let user = r#"{"type":"message","message":{"role":"user","attribution":"user","content":"hi"}}"#;
        assert_eq!((said(user, false), said(user, true)), (Some(Who::You), Some(Who::Task)));
        assert_eq!(said(r#"{"type":"message","message":{"role":"user","attribution":"agent","content":"go on"}}"#, false), Some(Who::Task));
        assert_eq!(said(r#"{"type":"message","message":{"role":"developer","content":"rules"}}"#, false), None);
        assert!(events(Agent::Claude, br#"{"type":"user","message":{"content":"<command-name>/clear</command-name>"}}"#, false).is_empty());
    }
}
