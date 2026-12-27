//! `--resumes`: the window with only the résumés (docs/resume-module-design.md), for when rika! is closed or somewhere else on the screen.
//!
//! It is the same program with one module on, in a small workspace of its own, so it starts nothing of rika!'s (no sync, no
//! reminders, no second writer to rika!'s database) and both can be open at once. The résumés are files, so both show the
//! same ones: this window looks in the folder rika! uses (`OF`) and wears its theme.

use std::{fs, io, path::Path, thread, time::Duration};

use parking_lot::Mutex;
use serde_json::{json, Value};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::{owner::Command, updates, workspace_path, Backend};

/// Names the workspace whose résumés this window shows (kitty.core.resume.library).
const OF: &str = "KITTY_RESUMES_OF";
/// Its own identity: it opens beside rika! instead of raising rika!'s window, under its own icon (scripts/install-desktop.py).
const ID: &str = "com.zacharysf.kitty.resumes";

pub fn wanted(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().skip(1).any(|arg| arg == "--resumes")
}

/// Readies the window's own workspace: the build of rika!'s workspace, so the same look, with this one module.
fn prepare(root: &Path, rika: &Path) -> io::Result<()> {
    let mut build = fs::read(rika.join("config/build.json")).ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()).filter(Value::is_object)
        .unwrap_or_else(|| json!({"schema": 1}));
    build["modules"] = json!(["resume"]);
    for folder in ["config", ".private"] { fs::create_dir_all(root.join(folder))?; }
    fs::write(root.join("config/build.json"), format!("{build:#}\n"))
}

struct Open(Mutex<Backend>);

/// Saves, stops the backend and leaves, or opens again; the window is gone at once.
fn close(app: &tauri::AppHandle, reopen: bool) {
    if let Some(window) = app.get_webview_window("main") { let _ = window.hide(); }
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(300)); // the last letter typed is still on its way
        app.state::<Open>().0.lock().stop();
        if reopen { updates::relaunch(&app); } else { app.exit(0); }
    });
}

pub fn run(mut context: tauri::Context) {
    context.config_mut().identifier = ID.into();
    // Wayland names a window after its program: this one has its own name, so its own icon.
    #[cfg(target_os = "linux")]
    gtk::glib::set_prgname(Some(ID));
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| crate::show(app)))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            {
                crate::neutral_xft_dpi();
                app.handle().plugin(crate::pointer::every_move())?;
            }
            let rika = crate::workspace().map_err(io::Error::other)?;
            let root = workspace_path::select([], None, std::env::var_os("XDG_DATA_HOME"), std::env::var_os("HOME"))
                .map_err(io::Error::other)?.with_file_name("resumes");
            prepare(&root, &rika)?;
            let root = root.canonicalize()?;
            std::env::set_var(OF, &rika);
            let (backend, origin, secret, commands, frames) = match crate::start_backend(&root, false) {
                Ok(started) => started,
                Err(error) => {
                    crate::report_startup_failure(app.handle(), "Resumes", &root, error.as_ref());
                    return Ok(());
                }
            };
            app.manage(Open(Mutex::new(backend)));
            // Of the desktop's commands the page uses one: to open again with the Typst it downloaded.
            let handle = app.handle().clone();
            thread::spawn(move || for command in commands {
                if command == Command::Restart { close(&handle, true); }
            });
            let mut page = origin.clone();
            page.set_fragment(Some("resume-window"));
            let script = crate::owner::window_script(&origin, &secret);
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(page))
                .title("Resumes").inner_size(1440.0, 900.0).min_inner_size(390.0, 480.0)
                .transparent(true)
                .initialization_script(crate::TRANSPARENT_MARKER)
                .initialization_script(script)
                .devtools(cfg!(debug_assertions))
                .data_directory(root.join(".private/webview"))
                .on_navigation(move |url| {
                    if crate::local_url(url, &origin, &frames.lock()) { true } else { crate::open_external(url); false }
                })
                .on_new_window(|url, _features| {
                    crate::open_external(&url);
                    NewWindowResponse::Deny
                }).build()?;
            let handle = app.handle().clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    close(&handle, false);
                }
            });
            let handle = app.handle().clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(1));
                let backend = handle.state::<Open>().0.lock().0.as_mut().map(|child| child.try_wait());
                match backend {
                    None => break, // `close` stopped it
                    Some(Ok(None)) => {},
                    Some(_) => {
                        handle.exit(1);
                        break;
                    }
                }
            });
            Ok(())
        })
        .run(context)
        .expect("Unable to open the resumes: verify the packaged backend");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build(root: &Path) -> Value {
        serde_json::from_slice(&fs::read(root.join("config/build.json")).unwrap()).unwrap()
    }

    /// Empty folders for rika!'s workspace and the window's own.
    fn folders(name: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let home = std::env::temp_dir().join(format!("rika-resumes-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&home);
        fs::create_dir_all(home.join("rika/config")).unwrap();
        (home.join("rika"), home.join("resumes"))
    }

    #[test]
    fn only_the_option_opens_the_window_alone() {
        let args = |list: &[&str]| wanted(list.iter().map(|arg| arg.to_string()));
        assert!(args(&["kitty-workspace", "--workspace", "/somewhere", "--resumes"]));
        assert!(!args(&["kitty-workspace"]) && !args(&["--resumes"]) && !args(&["kitty-workspace", "--resume"]));
    }

    #[test]
    fn it_wears_the_look_of_rika_and_turns_on_nothing_else() {
        let (rika, alone) = folders("look");
        let theirs = json!({"schema": 1, "theme": {"base": "speed"}, "modules": ["applyai", "workspace", "resume"]});
        fs::write(rika.join("config/build.json"), theirs.to_string()).unwrap();
        prepare(&alone, &rika).unwrap();
        assert_eq!(build(&alone), json!({"schema": 1, "theme": {"base": "speed"}, "modules": ["resume"]}));
        assert_eq!(build(&rika), theirs);
        // The next start follows a theme that changed.
        fs::write(rika.join("config/build.json"), json!({"schema": 1, "theme": {"base": "red"}}).to_string()).unwrap();
        prepare(&alone, &rika).unwrap();
        assert_eq!(build(&alone)["theme"]["base"], "red");
    }

    #[test]
    fn it_opens_without_rika_too() {
        let (rika, alone) = folders("without");
        for unreadable in [None, Some("{not json"), Some("[]")] {
            if let Some(text) = unreadable { fs::write(rika.join("config/build.json"), text).unwrap(); }
            prepare(&alone, &rika).unwrap();
            assert_eq!(build(&alone), json!({"schema": 1, "modules": ["resume"]}));
        }
    }
}
