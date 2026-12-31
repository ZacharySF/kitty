//! The files and folders a person keeps, as one list to look through while they type.

use std::cmp::Reverse;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime};

use ignore::{DirEntry, WalkBuilder, WalkState};
use memchr::{memchr, memrchr};
use regex::bytes::RegexBuilder;

use super::programs::{self, Program};
use crate::reach::{files::Rules, threads, Deadline};

/// At most so many things are found.
const MOST: usize = 7;
/// A walk that takes longer than this, in ms, stops: a drive may not be responding.
const WALK: u64 = 10_000;
/// How far below `~/.config` the walk goes: deeper are programs' own files.
const SETTINGS: usize = 3;
/// What lies in a repository fits so many steps worse: a person's own things come before code, but for code that has just the
/// name that was typed.
const CODE: u8 = 3;
/// Of the best by name so many are looked at again: when they changed.
const DATED: usize = 400;
/// File systems of a disk; a network share may take minutes. (`kitty.core.rika.guard` has the same.)
const DISKS: &[&str] = &["ext2", "ext3", "ext4", "btrfs", "xfs", "f2fs", "zfs", "bcachefs", "ntfs", "ntfs3", "fuseblk", "exfat", "vfat", "hfsplus", "apfs"];

/// One thing that was found: its name, the folder it lies in, and what opens it.
pub struct Hit {
    pub kind: &'static str,
    pub name: String,
    pub place: String,
    pub open: String,
}

pub struct List {
    pub made: Instant,
    parts: Vec<Part>,
    programs: Vec<Program>,
}

/// What is below `root`, every path from there on a line of its own, a folder's with "/" at its end. One long text is a
/// tenth of what as many paths would take, and a search runs through it at once.
struct Part {
    root: PathBuf,
    text: Vec<u8>,
    /// The repositories in it, as its lines name them: sorted, and none that lies in another.
    repositories: Vec<String>,
}

/// The home folder and the disks that are mounted for a person.
pub fn roots() -> Vec<PathBuf> {
    let mounts = std::fs::read_to_string("/proc/self/mounts").unwrap_or_default();
    let drives = mounts.lines().filter_map(|line| {
        let mut parts = line.split(' ').skip(1);
        let (place, kind) = (parts.next()?.replace("\\040", " "), parts.next()?);
        (DISKS.contains(&kind) && ["/run/media/", "/media/", "/mnt/"].iter().any(|top| place.starts_with(top))).then(|| PathBuf::from(place))
    });
    std::env::var_os("HOME").map(PathBuf::from).into_iter().chain(drives).collect()
}

/// A path as it is shown: `~/school/Fall 2026`.
fn shown(path: &Path) -> String {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    match path.strip_prefix(&home) {
        Ok(below) if below.as_os_str().is_empty() => "~".into(),
        Ok(below) => format!("~/{}", below.display()),
        Err(_) => path.display().to_string(),
    }
}

/// How names are compared: small letters, and one space for whatever stands between two words.
pub fn plain(text: &str) -> String {
    let mut said = String::with_capacity(text.len());
    for char in text.chars().flat_map(char::to_lowercase) {
        if char.is_whitespace() || matches!(char, '_' | '-' | '.' | ',' | '/' | '(' | ')' | '[' | ']') {
            if !said.is_empty() && !said.ends_with(' ') {
                said.push(' ');
            }
        } else {
            said.push(char);
        }
    }
    said.truncate(said.trim_end().len());
    said
}

/// How well a path fits what was typed, 0 the best; None when a word is missing, or when only its folders have them.
fn rank(path: &str, phrase: &str, words: &[&str]) -> Option<u8> {
    let name = path.rsplit('/').next().unwrap_or(path);
    let said = plain(name);
    let there = words.iter().filter(|word| said.contains(**word)).count();
    if there == 0 {
        return None;
    }
    if there < words.len() {
        let whole = plain(path);
        return words.iter().all(|word| whole.contains(word)).then_some(5);
    }
    let begins = |word: &str| said.starts_with(word) || said.contains(&format!(" {word}"));
    Some(if said == phrase || name.rsplit_once('.').is_some_and(|(stem, _)| plain(stem) == phrase) {
        0
    } else if said.starts_with(phrase) {
        1
    } else if begins(phrase) {
        2
    } else if words.iter().all(|word| begins(word)) {
        3
    } else {
        4
    })
}

/// Whether `path` lies in one of `repositories`, as a `Part` has them.
fn within(repositories: &[String], path: &str) -> bool {
    let after = repositories.partition_point(|one| one.as_str() <= path);
    after > 0 && path.starts_with(repositories[after - 1].as_str())
}

impl List {
    /// Walks the home folder and the drives. `closed` stays out of it.
    pub fn make(closed: &[PathBuf]) -> Self {
        let walk = Deadline::new(WALK);
        Self { made: Instant::now(), parts: roots().into_iter().map(|root| Part::walk(root, closed, &walk)).collect(), programs: programs::all() }
    }

    /// The best of what has every word of `typed`: programs, then files and folders. Of names that fit equally well the last
    /// that changed comes first.
    pub fn find(&self, typed: &str) -> Vec<Hit> {
        let phrase = plain(typed);
        if phrase.is_empty() {
            return Vec::new();
        }
        let mut hits = programs::find(&self.programs, &phrase);
        // One letter is in every path.
        if phrase.chars().count() > 1 {
            hits.extend(self.files(&phrase, MOST - hits.len()));
        }
        hits
    }

    fn files(&self, phrase: &str, most: usize) -> Vec<Hit> {
        let words: Vec<&str> = phrase.split(' ').collect();
        let rarest = words.iter().max_by_key(|word| word.len()).expect("a phrase has a word");
        let Ok(rarest) = RegexBuilder::new(&regex::escape(rarest)).case_insensitive(true).unicode(!rarest.is_ascii()).build() else { return Vec::new() };
        // (how well it fits, how deep it lies, its part, its line)
        let mut named: Vec<(u8, usize, usize, &str)> = Vec::new();
        for (part, Part { text, repositories, .. }) in self.parts.iter().enumerate() {
            let mut at = 0;
            while let Some(found) = rarest.find_at(text, at) {
                let start = memrchr(b'\n', &text[..found.start()]).map_or(0, |before| before + 1);
                let end = memchr(b'\n', &text[found.start()..]).map_or(text.len(), |after| found.start() + after);
                at = end + 1;
                let line = std::str::from_utf8(&text[start..end]).expect("only text is listed");
                let path = line.trim_end_matches('/');
                if let Some(rank) = rank(path, phrase, &words) {
                    named.push((if within(repositories, path) { rank + CODE } else { rank }, line.matches('/').count(), part, line));
                }
                if at >= text.len() {
                    break;
                }
            }
        }
        named.sort_unstable_by_key(|(rank, deep, ..)| (*rank, *deep));
        named.truncate(DATED);
        let mut dated: Vec<(u8, Reverse<SystemTime>, PathBuf, bool)> = named.into_iter().filter_map(|(rank, _, part, line)| {
            let path = self.parts[part].root.join(line.trim_end_matches('/'));
            // What has gone since the walk is left out.
            let changed = std::fs::symlink_metadata(&path).ok()?.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            Some((rank, Reverse(changed), path, line.ends_with('/')))
        }).collect();
        dated.sort();
        dated.into_iter().take(most).filter_map(|(.., path, folder)| Some(Hit {
            kind: if folder { "folder" } else { "file" },
            name: path.file_name()?.to_str()?.to_owned(),
            place: shown(path.parent()?),
            open: format!("file:{}", path.to_str()?),
        })).collect()
    }
}

impl Part {
    fn walk(root: PathBuf, closed: &[PathBuf], walk: &Deadline) -> Self {
        let (text, repositories) = (Mutex::new(Vec::new()), Arc::new(Mutex::new(Vec::new())));
        let (rules, settings, top, found) = (Rules::new(closed.iter().cloned().collect::<HashSet<_>>()), root.join(".config"), root.clone(), Arc::clone(&repositories));
        WalkBuilder::new(&root)
            .hidden(false).follow_links(false).same_file_system(true).threads(threads().min(4))
            .filter_entry(move |entry| goes_there(entry, &rules, &settings, &top, &found))
            .build_parallel()
            .run(|| {
                let (mut mine, root) = (Lines { text: Vec::new(), into: &text }, &root);
                Box::new(move |entry| {
                    if walk.over() {
                        return WalkState::Quit;
                    }
                    let Some(entry) = entry.ok().filter(|entry| entry.depth() > 0) else { return WalkState::Continue };
                    if let Some(below) = entry.path().strip_prefix(root).ok().and_then(Path::to_str).filter(|below| !below.contains('\n')) {
                        mine.text.extend_from_slice(below.as_bytes());
                        mine.text.extend_from_slice(if entry.file_type().is_some_and(|kind| kind.is_dir()) { b"/\n" } else { b"\n" });
                    }
                    WalkState::Continue
                })
            });
        let mut text = text.into_inner().expect("no walker panics");
        text.shrink_to_fit();
        let mut repositories = std::mem::take(&mut *repositories.lock().expect("no walker panics"));
        repositories.sort_unstable();
        repositories.dedup_by(|one, before| one.starts_with(before.as_str()));
        Self { root, text, repositories }
    }
}

/// Whether the walk goes there: to nothing hidden but the files in the home folder itself and its settings, to no program's own
/// folders (Python's library is in one of its name), and to no second copy of a repository (a linked worktree, whose `.git`
/// is a file).
fn goes_there(entry: &DirEntry, rules: &Rules, settings: &Path, root: &Path, repositories: &Mutex<Vec<String>>) -> bool {
    if entry.depth() == 0 {
        return true;
    }
    let (path, folder) = (entry.path(), entry.file_type().is_some_and(|kind| kind.is_dir()));
    if entry.file_name().as_encoded_bytes().starts_with(b".") && !(entry.depth() == 1 && (!folder || path == settings)) {
        return false;
    }
    if !folder {
        return true;
    }
    let name = entry.file_name().to_string_lossy();
    if rules.skip(entry) || name.starts_with("python3.") || path.strip_prefix(settings).is_ok_and(|below| below.components().count() > SETTINGS || name.to_lowercase().contains("cache")) {
        return false;
    }
    match std::fs::symlink_metadata(path.join(".git")) {
        Ok(git) if git.is_file() => return false,
        Ok(_) => repositories.lock().expect("no walker panics").extend(path.strip_prefix(root).ok().and_then(Path::to_str).map(|below| format!("{below}/"))),
        Err(_) => {}
    }
    true
}

/// One walker thread's lines, handed over when it ends.
struct Lines<'a> {
    text: Vec<u8>,
    into: &'a Mutex<Vec<u8>>,
}

impl Drop for Lines<'_> {
    fn drop(&mut self) {
        if let Ok(mut all) = self.into.lock() {
            all.append(&mut self.text);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::computer::Scratch;

    /// A list of what is in `files` (a name that ends with "/" is a folder), made by a walk of a real folder.
    fn of(files: &[&str]) -> (Scratch, List) {
        let top = Scratch::new();
        for file in files {
            let path = top.0.join(file);
            if file.ends_with('/') {
                std::fs::create_dir_all(path).unwrap();
            } else {
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, "x").unwrap();
            }
        }
        let part = Part::walk(top.0.clone(), &[top.0.join("app/data")], &Deadline::new(5000));
        (top, List { made: Instant::now(), parts: vec![part], programs: Vec::new() })
    }
    fn names(list: &List, typed: &str) -> Vec<String> {
        list.find(typed).into_iter().map(|hit| hit.name).collect()
    }

    #[test]
    fn a_whole_name_comes_first_then_how_it_begins_then_what_it_holds() {
        let (_top, list) = of(&["fall/BIOL 201/", "fall/BIOL 201/BIOL_201-Syllabus.pdf", "old/my biol 201 notes.txt", "microbiol2010.txt", "fall/BIOL 201/Labs/week 3.pdf", "biol/201/"]);
        assert_eq!(names(&list, "biol 201"), ["BIOL 201", "BIOL_201-Syllabus.pdf", "my biol 201 notes.txt", "microbiol2010.txt", "201"]);
        assert_eq!(names(&list, "syllabus biol"), ["BIOL_201-Syllabus.pdf"]);
        // A word may stand in a folder above, but one of them is in the name.
        assert_eq!(names(&list, "201 week"), ["week 3.pdf"]);
        assert!(names(&list, "biol 202").is_empty());
        assert!(names(&list, "c").is_empty(), "one letter is in every path");
        assert!(names(&list, " . ").is_empty());
    }

    #[test]
    fn code_comes_after_ones_own_things_but_for_what_has_just_the_name() {
        let (_top, list) = of(&["uni/BIOL201-Syllabus.pdf", "uni/oldsyllabuses.txt", "syllabus/.git/", "syllabus/syllabus.ts", "syllabus/part/.git/", "syllabus/part/my syllabus.rs", "syllabus-2/notes.md"]);
        assert_eq!(list.parts[0].repositories, ["syllabus/"]);
        // The repository's own folder is no code.
        assert_eq!(names(&list, "syllabus"), ["syllabus", "syllabus-2", "BIOL201-Syllabus.pdf", "syllabus.ts", "oldsyllabuses.txt", "my syllabus.rs"]);
    }

    #[test]
    fn what_changed_last_comes_first_and_a_repository_after_ones_own_things() {
        let (top, list) = of(&["a/plan.md", "b/plan.md", "code/.git/", "code/plan.md", "code/src/other.rs"]);
        let at = |file: &str, seconds: u64| std::fs::File::options().write(true).open(top.0.join(file)).unwrap()
            .set_modified(SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(seconds)).unwrap();
        at("a/plan.md", 1000);
        at("b/plan.md", 2000);
        at("code/plan.md", 3000);
        let found: Vec<String> = list.find("plan").into_iter().map(|hit| hit.open).collect();
        let place = |file: &str| format!("file:{}", top.0.join(file).display());
        assert_eq!(found, [place("b/plan.md"), place("a/plan.md"), place("code/plan.md")]);
        std::fs::remove_file(top.0.join("b/plan.md")).unwrap();
        assert_eq!(list.find("plan").len(), 2, "what has gone is still found");
    }

    #[test]
    fn hidden_things_programs_folders_and_copies_of_a_repository_are_not_listed() {
        let (_top, list) = of(&[".bashrc", ".cache/one-x", ".config/niri/one-config.kdl", ".config/a/b/c/d/one-deep", ".config/a/GPUCache/one-c", "work/.hidden/one-y",
                                "work/node_modules/one-z", "env/lib/python3.12/one-lib.py", "app/data/one-data", "app/one-app", "copy/.git", "copy/one-copy", "real/.git/one-git", "real/one-real"]);
        let mut found = names(&list, "one");
        found.sort();
        assert_eq!(found, ["one-app", "one-config.kdl", "one-real"]);
        assert_eq!(names(&list, ".bashrc"), [".bashrc"]);
        assert_eq!(list.find("niri").first().map(|hit| hit.kind), Some("folder"));
    }

    #[test]
    fn letters_beyond_ascii_are_found_in_either_case() {
        let (_top, list) = of(&["Übungen/Größe.pdf"]);
        assert_eq!(names(&list, "übungen"), ["Übungen"]);
        assert_eq!(names(&list, "GRÖSSE"), Vec::<String>::new());
        assert_eq!(names(&list, "größe"), ["Größe.pdf"]);
    }
}
