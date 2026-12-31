use std::path::{Component, Path, PathBuf};

use url::Url;

/// The global the web page reads the UI secret from (`web/src/lib/api.ts`).
pub const SECRET_GLOBAL: &str = "__KITTY_UI_SECRET__";

/// The sidecar's one readiness line, `{"origin", "secret"}` and nothing else: its origin
/// (checked by the caller) and this launch's 256-bit UI secret as 64 lowercase hex digits.
pub fn readiness(line: &str) -> Option<(String, String)> {
    let value: serde_json::Value = serde_json::from_str(line).ok()?;
    let object = value.as_object()?;
    if object.len() != 2 { return None; }
    let origin = object.get("origin")?.as_str()?;
    let secret = object.get("secret")?.as_str()?;
    let hex = secret.len() == 64 && secret.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    hex.then(|| (origin.to_string(), secret.to_string()))
}

/// The initialisation script that hands the UI secret to one rika! window. Tauri runs it
/// only on the main frame (never the LearnHarness frame) before page scripts, on every
/// top-level navigation, so it also checks the page is on the server's exact origin.
pub fn window_script(origin: &Url, secret: &str) -> String {
    let origin = serde_json::Value::String(origin.origin().ascii_serialization());
    let secret = serde_json::Value::String(secret.to_string());
    format!("if (window.location.origin === {origin}) Object.defineProperty(window, {global}, {{ value: {secret} }});",
            global = serde_json::Value::String(SECRET_GLOBAL.into()))
}

#[derive(Debug, PartialEq, Eq)]
pub enum Command {
    CheckUpdates,
    NewQuickNote,
    /// The key's quick note has saved its words and may be hidden (note.rs).
    QuickNoteAway,
    KeepRunning(bool),
    /// Start at login, hidden in the tray (autostart.rs).
    Autostart(bool),
    /// The whole screen for the main window, or no longer.
    Fullscreen(bool),
    /// A picture of what the main window shows, for the page in it (sight.rs).
    Sight,
    /// The page large on the other screen (wall.rs), or no longer.
    Wall(bool),
    Quit,
    /// Save, stop the backend and reopen: a module change applies (Settings → Modules, first run).
    Restart,
    /// One agent skill's SKILL.md for the desktop opener (kitty.web_agent_skills).
    OpenSkill(PathBuf),
    /// A system notification (kitty.web_desktop `/api/desktop/notify`); `actions` adds its
    /// Snooze and Done buttons.
    Notify { key: String, title: String, body: String, actions: bool },
    /// Take down the notifications under these keys.
    CloseNotices(Vec<String>),
    /// An external module's loopback server port the navigation guard keeps in a frame
    /// (kitty.web_external_modules; sent by the sidecar right after readiness).
    AllowFrame(u16),
}

/// A notice's key: 1 to 200 characters, none of them control characters.
fn notice_key(text: &str) -> bool {
    (1..=200).contains(&text.chars().count()) && !text.chars().any(char::is_control)
}

/// Accept only the page's fixed command envelope. The arguments are `open-skill`'s
/// path (absolute, no `.`/`..` components, a file named exactly SKILL.md), `notify`'s key,
/// title, body and actions flag, `notify-close`'s 1-50 notice keys, and `allow-frame`'s
/// port (an unprivileged TCP port, 1024-65535).
pub fn parse(line: &str) -> Option<Command> {
    let value: serde_json::Value = serde_json::from_str(line).ok()?;
    let object = value.as_object()?;
    let command = object.get("command")?.as_str()?;
    if command == "open-skill" {
        if object.len() != 2 { return None; }
        return skill_file(object.get("path")?.as_str()?).map(Command::OpenSkill);
    }
    if command == "notify" {
        if object.len() != 5 { return None; }
        let key = object.get("key")?.as_str()?;
        let title = object.get("title")?.as_str()?;
        let body = object.get("body")?.as_str()?;
        let actions = object.get("actions")?.as_bool()?;
        let sound = notice_key(key) && (1..=120).contains(&title.chars().count()) && !title.chars().any(char::is_control)
            && body.chars().count() <= 400 && !body.chars().any(|c| c.is_control() && c != '\n');
        return sound.then(|| Command::Notify { key: key.into(), title: title.into(), body: body.into(), actions });
    }
    if command == "notify-close" {
        if object.len() != 2 { return None; }
        let keys = object.get("keys")?.as_array()?;
        if keys.is_empty() || keys.len() > 50 { return None; }
        let keys: Option<Vec<String>> = keys.iter().map(|key| key.as_str().filter(|key| notice_key(key)).map(String::from)).collect();
        return keys.map(Command::CloseNotices);
    }
    if command == "allow-frame" {
        if object.len() != 2 { return None; }
        let port = object.get("port")?.as_u64()?;
        return (1024..=65535).contains(&port).then(|| Command::AllowFrame(port as u16));
    }
    if object.len() != 1 { return None; }
    match command {
        "check-updates" => Some(Command::CheckUpdates),
        "new-quick-note" => Some(Command::NewQuickNote),
        "quick-note-away" => Some(Command::QuickNoteAway),
        "keep-running-on" => Some(Command::KeepRunning(true)),
        "keep-running-off" => Some(Command::KeepRunning(false)),
        "autostart-on" => Some(Command::Autostart(true)),
        "autostart-off" => Some(Command::Autostart(false)),
        "fullscreen-on" => Some(Command::Fullscreen(true)),
        "fullscreen-off" => Some(Command::Fullscreen(false)),
        "sight" => Some(Command::Sight),
        "wall-on" => Some(Command::Wall(true)),
        "wall-off" => Some(Command::Wall(false)),
        "quit" => Some(Command::Quit),
        "restart" => Some(Command::Restart),
        _ => None,
    }
}

fn skill_file(text: &str) -> Option<PathBuf> {
    let path = Path::new(text);
    let plain = path.components().all(|part| matches!(part, Component::RootDir | Component::Prefix(_) | Component::Normal(_)));
    (path.is_absolute() && plain && !text.contains('\0') && path.file_name()? == "SKILL.md").then(|| path.to_path_buf())
}

pub fn state_line(keep_running: bool, keep_running_available: bool, autostart: bool, autostart_available: bool) -> String {
    let mut line = serde_json::json!({
        "keep_running": keep_running,
        "keep_running_available": keep_running_available,
        "autostart": autostart,
        "autostart_available": autostart_available,
    }).to_string();
    line.push('\n');
    line
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_settings_desktop_command_is_recognised() {
        assert_eq!(parse(r#"{"command":"check-updates"}"#), Some(Command::CheckUpdates));
        assert_eq!(parse(r#"{"command": "new-quick-note"}"#), Some(Command::NewQuickNote));
        assert_eq!(parse(r#"{"command":"keep-running-on"}"#), Some(Command::KeepRunning(true)));
        assert_eq!(parse(r#"{"command":"keep-running-off"}"#), Some(Command::KeepRunning(false)));
        assert_eq!(parse(r#"{"command":"autostart-on"}"#), Some(Command::Autostart(true)));
        assert_eq!(parse(r#"{"command":"autostart-off"}"#), Some(Command::Autostart(false)));
        assert_eq!(parse(r#"{"command":"fullscreen-on"}"#), Some(Command::Fullscreen(true)));
        assert_eq!(parse(r#"{"command":"fullscreen-off"}"#), Some(Command::Fullscreen(false)));
        assert_eq!(parse(r#"{"command":"sight"}"#), Some(Command::Sight));
        assert_eq!(parse(r#"{"command":"wall-on"}"#), Some(Command::Wall(true)));
        assert_eq!(parse(r#"{"command":"wall-off"}"#), Some(Command::Wall(false)));
        assert_eq!(parse("{\"command\":\"quit\"}\n"), Some(Command::Quit));
        assert_eq!(parse(r#"{"command":"restart"}"#), Some(Command::Restart));
    }

    #[test]
    fn anything_outside_the_fixed_allowlist_is_ignored() {
        for line in ["", "quit", "\"quit\"", "[\"quit\"]", r#"{"origin":"http://127.0.0.1:1"}"#,
                     r#"{"origin":"http://127.0.0.1:1","secret":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}"#,
                     r#"{"command":"open-url"}"#, r#"{"command":"QUIT"}"#, r#"{"command":"restart","now":true}"#, r#"{"command":" quit"}"#,
                     r#"{"command":"quit","url":"https://example.invalid"}"#, r#"{"command":["quit"]}"#,
                     r#"{"command":null}"#, "Traceback (most recent call last):",
                     r#"{"command":"open-skill"}"#, r#"{"command":"open-skill","path":"SKILL.md"}"#,
                     r#"{"command":"open-skill","path":"/home/me/.omp/agent/skills/x/notes.md"}"#,
                     r#"{"command":"open-skill","path":"/home/me/.omp/agent/skills/../../.ssh/SKILL.md"}"#,
                     r#"{"command":"open-skill","path":"https://example.invalid/SKILL.md"}"#,
                     r#"{"command":"open-skill","path":"/a/SKILL.md","extra":1}"#,
                     r#"{"command":"quit","path":"/a/SKILL.md"}"#] {
            assert_eq!(parse(line), None, "{line}");
        }
    }

    #[test]
    fn open_skill_carries_one_absolute_skill_file() {
        assert_eq!(parse(r#"{"command":"open-skill","path":"/home/me/.omp/agent/skills/lavish/SKILL.md"}"#),
                   Some(Command::OpenSkill(PathBuf::from("/home/me/.omp/agent/skills/lavish/SKILL.md"))));
    }

    #[test]
    fn a_notice_carries_a_key_a_title_a_body_and_whether_it_has_buttons() {
        assert_eq!(parse(r#"{"command":"notify","key":"calendar:12","title":"Standup in 10 minutes","body":"Room 4\nBring notes","actions":true}"#),
                   Some(Command::Notify { key: "calendar:12".into(), title: "Standup in 10 minutes".into(), body: "Room 4\nBring notes".into(), actions: true }));
        assert_eq!(parse(r#"{"command":"notify-close","keys":["calendar:12","rika:7"]}"#),
                   Some(Command::CloseNotices(vec!["calendar:12".into(), "rika:7".into()])));
        let long_title = format!(r#"{{"command":"notify","key":"a","title":"{}","body":"","actions":false}}"#, "t".repeat(121));
        let long_body = format!(r#"{{"command":"notify","key":"a","title":"t","body":"{}","actions":false}}"#, "b".repeat(401));
        for line in [r#"{"command":"notify","key":"a","title":"t","body":""}"#,
                     r#"{"command":"notify","key":"","title":"t","body":"","actions":false}"#,
                     r#"{"command":"notify","key":"a","title":"","body":"","actions":false}"#,
                     r#"{"command":"notify","key":"a","title":"two\nlines","body":"","actions":false}"#,
                     r#"{"command":"notify","key":"a","title":"t","body":"bell\u0007","actions":false}"#,
                     r#"{"command":"notify","key":"a","title":"t","body":"","actions":"yes"}"#,
                     r#"{"command":"notify","key":"a","title":"t","body":"","actions":false,"icon":"/tmp/x.png"}"#,
                     long_title.as_str(), long_body.as_str(),
                     r#"{"command":"notify-close"}"#, r#"{"command":"notify-close","keys":[]}"#,
                     r#"{"command":"notify-close","keys":["a",7]}"#, r#"{"command":"notify-close","keys":"a"}"#] {
            assert_eq!(parse(line), None, "{line}");
        }
    }

    #[test]
    fn allow_frame_carries_exactly_one_unprivileged_port() {
        assert_eq!(parse(r#"{"command":"allow-frame","port":43210}"#), Some(Command::AllowFrame(43210)));
        assert_eq!(parse(r#"{"command": "allow-frame", "port": 1024}"#), Some(Command::AllowFrame(1024)));
        for line in [r#"{"command":"allow-frame"}"#, r#"{"command":"allow-frame","port":80}"#,
                     r#"{"command":"allow-frame","port":65536}"#, r#"{"command":"allow-frame","port":"43210"}"#,
                     r#"{"command":"allow-frame","port":43210.5}"#, r#"{"command":"allow-frame","port":-1}"#,
                     r#"{"command":"allow-frame","port":43210,"host":"example.invalid"}"#,
                     r#"{"command":"quit","port":43210}"#] {
            assert_eq!(parse(line), None, "{line}");
        }
    }

    #[test]
    fn state_report_is_one_exact_json_line() {
        let line = state_line(true, false, false, true);
        assert!(line.ends_with('\n') && !line[..line.len() - 1].contains('\n'));
        let value: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(value, serde_json::json!({"keep_running": true, "keep_running_available": false, "autostart": false, "autostart_available": true}));
    }

    const SECRET: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn readiness_carries_exactly_the_origin_and_a_256_bit_secret() {
        let line = format!(r#"{{"origin":"http://127.0.0.1:43721","secret":"{SECRET}"}}"#);
        assert_eq!(readiness(&line), Some(("http://127.0.0.1:43721".into(), SECRET.into())));
        let short = &SECRET[..63];
        let upper = SECRET.to_uppercase();
        for bad in [
            r#"{"origin":"http://127.0.0.1:43721"}"#.to_string(),
            format!(r#"{{"secret":"{SECRET}"}}"#),
            format!(r#"{{"origin":"http://127.0.0.1:43721","secret":"{short}"}}"#),
            format!(r#"{{"origin":"http://127.0.0.1:43721","secret":"{SECRET}0"}}"#),
            format!(r#"{{"origin":"http://127.0.0.1:43721","secret":"{upper}"}}"#),
            format!(r#"{{"origin":"http://127.0.0.1:43721","secret":"{}g"}}"#, &SECRET[..63]),
            format!(r#"{{"origin":"http://127.0.0.1:43721","secret":"{SECRET}","extra":1}}"#),
            format!(r#"{{"origin":43721,"secret":"{SECRET}"}}"#),
            r#"{"origin":"http://127.0.0.1:43721","secret":null}"#.to_string(),
            "Traceback (most recent call last):".to_string(),
        ] {
            assert_eq!(readiness(&bad), None, "{bad}");
        }
    }

    #[test]
    fn window_script_defines_the_secret_only_on_the_exact_origin() {
        let origin = Url::parse("http://127.0.0.1:43721/").unwrap();
        let script = window_script(&origin, SECRET);
        assert_eq!(script, format!(
            "if (window.location.origin === \"http://127.0.0.1:43721\") Object.defineProperty(window, \"__KITTY_UI_SECRET__\", {{ value: \"{SECRET}\" }});"));
        // Quotes and script terminators in a value can never escape the string literal.
        let hostile = window_script(&origin, "\"); alert(1); (\"</script>");
        assert!(hostile.contains(r#"value: "\"); alert(1); (\"</script>""#), "{hostile}");
    }
}
