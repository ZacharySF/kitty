//! The programs a desktop's own menu lists: `.desktop` files (freedesktop.org's Desktop Entry Specification), and how each
//! one is started.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use super::list::{plain, Hit};
use super::which;

/// rika! itself: it is on screen already.
const OURS: &str = "com.zacharysf.kitty.desktop";
/// At most so many of them come before the files.
const MOST: usize = 3;
/// What a program without a window runs in, and what stands before its command there.
const TERMINALS: &[(&str, &[&str])] = &[
    ("xdg-terminal-exec", &[]), ("wezterm", &["start", "--"]), ("ghostty", &["-e"]), ("kitty", &[]), ("foot", &[]), ("alacritty", &["-e"]),
    ("konsole", &["-e"]), ("gnome-terminal", &["--"]), ("xterm", &["-e"]),
];

pub struct Program {
    /// The name of its file, which is unique.
    pub id: String,
    pub name: String,
    /// What else it answers to: "Web Browser", its keywords. Each word has a space before it.
    also: String,
    pub command: Vec<String>,
    pub folder: Option<PathBuf>,
}

/// Every program that is meant to be seen, in the order of the folders they are in: the first file of a name counts.
pub fn all() -> Vec<Program> {
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for folder in folders() {
        entries(&folder, "", &mut |id, path| {
            if seen.insert(id.clone()) && id != OURS {
                found.extend(std::fs::read_to_string(path).ok().and_then(|text| read(id, path, &text, &shown_in())));
            }
        });
    }
    found
}

fn folders() -> Vec<PathBuf> {
    let own = std::env::var_os("XDG_DATA_HOME").filter(|value| !value.is_empty()).map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")));
    let shared = std::env::var_os("XDG_DATA_DIRS").filter(|value| !value.is_empty()).unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    own.into_iter().chain(std::env::split_paths(&shared).collect::<Vec<_>>()).map(|folder| folder.join("applications")).collect()
}

/// `each(id, path)` for every entry below: one in a folder has that folder's name in its id ("kde-konsole.desktop").
fn entries(folder: &Path, before: &str, each: &mut impl FnMut(String, &Path)) {
    let Ok(listed) = std::fs::read_dir(folder) else { return };
    for entry in listed.flatten() {
        let (path, Ok(name)) = (entry.path(), entry.file_name().into_string()) else { continue };
        if path.is_dir() {
            entries(&path, &format!("{before}{name}-"), each);
        } else if name.ends_with(".desktop") {
            each(format!("{before}{name}"), &path);
        }
    }
}

fn shown_in() -> Vec<String> {
    std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default().split(':').filter(|name| !name.is_empty()).map(str::to_owned).collect()
}

fn read(id: String, path: &Path, text: &str, desktop: &[String]) -> Option<Program> {
    let lines: Vec<(&str, &str)> = text.lines().map(str::trim).skip_while(|line| *line != "[Desktop Entry]").skip(1)
        .take_while(|line| !line.starts_with('[')).filter(|line| !line.starts_with('#'))
        .filter_map(|line| line.split_once('=')).map(|(key, value)| (key.trim_end(), value.trim_start())).collect();
    let value = |key: &str| lines.iter().find(|(name, _)| *name == key).map(|(_, value)| unescaped(value));
    let yes = |key: &str| value(key).is_some_and(|value| value == "true");
    let named = |key: &str| value(key).map(|names| names.split(';').any(|name| desktop.iter().any(|one| one == name)));
    if value("Type").as_deref() != Some("Application") || yes("NoDisplay") || yes("Hidden") || named("OnlyShowIn") == Some(false) || named("NotShowIn") == Some(true)
        || value("TryExec").is_some_and(|program| which(&program).is_none()) {
        return None;
    }
    let name = value("Name")?;
    let mut command = command(&value("Exec")?, &name, value("Icon").as_deref(), path)?;
    if yes("Terminal") {
        let (terminal, before) = TERMINALS.iter().find_map(|(name, before)| Some((which(name)?, before)))?;
        command = std::iter::once(terminal.to_str()?.to_owned()).chain(before.iter().map(|word| (*word).to_owned())).chain(command).collect();
    }
    let also = format!(" {}", plain(&[value("GenericName"), value("Keywords").map(|words| words.replace(';', " "))].into_iter().flatten().collect::<Vec<_>>().join(" ")));
    Some(Program { id, name, also, command, folder: value("Path").filter(|folder| !folder.is_empty()).map(PathBuf::from) })
}

fn unescaped(value: &str) -> String {
    let (mut text, mut chars) = (String::with_capacity(value.len()), value.chars());
    while let Some(char) = chars.next() {
        if char != '\\' {
            text.push(char);
            continue;
        }
        match chars.next() {
            Some('s') => text.push(' '),
            Some('n') => text.push('\n'),
            Some('t') => text.push('\t'),
            Some('r') => text.push('\r'),
            Some('\\') => text.push('\\'),
            Some(other) => text.extend(['\\', other]),
            None => text.push('\\'),
        }
    }
    text
}

/// `Exec` as the program and its arguments, started without a file. None when its quotes do not close.
fn command(exec: &str, name: &str, icon: Option<&str>, path: &Path) -> Option<Vec<String>> {
    let (mut words, mut word, mut chars): (Vec<String>, Option<String>, _) = (Vec::new(), None, exec.chars().peekable());
    let mut quoted = false;
    while let Some(char) = chars.next() {
        match char {
            '"' => {
                quoted = !quoted;
                word.get_or_insert_default();
            }
            '\\' if quoted => word.get_or_insert_default().push(chars.next()?),
            ' ' | '\t' if !quoted => words.extend(word.take()),
            '%' if !quoted => match chars.next()? {
                '%' => word.get_or_insert_default().push('%'),
                'c' => word.get_or_insert_default().push_str(name),
                'k' => word.get_or_insert_default().push_str(path.to_str()?),
                'i' => words.extend(icon.into_iter().flat_map(|icon| ["--icon".to_owned(), icon.to_owned()])),
                // The files it would be started with: none.
                _ => {}
            },
            _ => word.get_or_insert_default().push(char),
        }
    }
    words.extend(word);
    (!quoted && !words.is_empty()).then_some(words)
}

/// Those `phrase` names: by how their name begins, by a word in it, by what it holds, or by what they are for.
pub fn find(programs: &[Program], phrase: &str) -> Vec<Hit> {
    let (word, long) = (format!(" {phrase}"), phrase.chars().count() > 2);
    let mut found: Vec<(u8, &Program)> = programs.iter().filter_map(|program| {
        let name = plain(&program.name);
        let rank = if name.starts_with(phrase) { 0 } else if name.contains(&word) { 1 } else if long && name.contains(phrase) { 2 } else if long && program.also.contains(&word) { 3 } else { return None };
        Some((rank, program))
    }).collect();
    found.sort_by(|(a, one), (b, other)| a.cmp(b).then_with(|| one.name.cmp(&other.name)));
    found.into_iter().take(MOST).map(|(_, program)| Hit { kind: "program", name: program.name.clone(), place: String::new(), open: format!("program:{}", program.id) }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(text: &str) -> Option<Program> {
        read("one.desktop".into(), Path::new("/apps/one.desktop"), &format!("[Desktop Entry]\nType=Application\n{text}"), &["niri".into()])
    }

    #[test]
    fn a_command_loses_its_file_and_keeps_its_quotes() {
        let run = |exec: &str| command(exec, "My Editor", Some("pen"), Path::new("/apps/one.desktop"));
        assert_eq!(run("code --new-window %F").unwrap(), ["code", "--new-window"]);
        assert_eq!(run(r#""/opt/my editor/run" --title %c "a \"b\" \$c" 100%%"#).unwrap(), ["/opt/my editor/run", "--title", "My Editor", "a \"b\" $c", "100%"]);
        assert_eq!(run("app %i --at %k").unwrap(), ["app", "--icon", "pen", "--at", "/apps/one.desktop"]);
        assert!(run("app \"never closed").is_none());
        assert!(run("%U").is_none());
    }

    #[test]
    fn only_what_a_menu_shows_is_a_program() {
        assert_eq!(of("Name=Firefox\nExec=firefox %u\n[Desktop Action new]\nName=New window").unwrap().name, "Firefox");
        for hidden in ["NoDisplay=true", "Hidden=true", "OnlyShowIn=GNOME;KDE;", "NotShowIn=niri;", "TryExec=no-such-program-here"] {
            assert!(of(&format!("Name=Firefox\nExec=firefox\n{hidden}")).is_none(), "{hidden}");
        }
        assert!(of("Name=Firefox\nExec=firefox\nOnlyShowIn=GNOME;niri;").is_some());
        assert!(of("Name=Firefox").is_none());
        assert!(read("x".into(), Path::new("/x"), "[Desktop Entry]\nType=Link\nName=Site\nExec=x", &[]).is_none());
    }

    #[test]
    fn a_program_is_found_by_its_name_first_and_by_what_it_is_for() {
        let programs: Vec<Program> = [("Firefox", "GenericName=Web Browser"), ("Visual Studio Code", "Keywords=editor;ide;"), ("Browser Notes", ""), ("Files", "GenericName=File Manager")]
            .iter().map(|(name, more)| of(&format!("Name={name}\nExec=x\n{more}")).unwrap()).collect();
        let names = |phrase: &str| find(&programs, phrase).into_iter().map(|hit| hit.name).collect::<Vec<_>>();
        assert_eq!(names("fire"), ["Firefox"]);
        assert_eq!(names("code"), ["Visual Studio Code"]);
        assert_eq!(names("browser"), ["Browser Notes", "Firefox"]);
        assert_eq!(names("ide"), ["Visual Studio Code"]);
        assert_eq!(names("fi"), ["Files", "Firefox"], "two letters are only the beginning of a word");
        assert!(names("zz").is_empty());
    }
}
