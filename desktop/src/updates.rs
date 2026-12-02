use std::{thread, time::Duration};

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

use crate::Desktop;

pub fn busy(app: &AppHandle) {
    app.dialog().message("An update check, download, or installation is already in progress. Please finish its dialog or wait for rika! to restart before quitting.")
        .title("rika! update in progress").show(|_| {});
}

fn status(app: &AppHandle, message: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_title(&format!("rika! — {message}"));
    }
    let _ = app.state::<Desktop>().update_item.set_text(message);
}

fn message(app: &AppHandle, text: impl Into<String>, kind: MessageDialogKind) {
    app.dialog().message(text).title("rika! updates").kind(kind).blocking_show();
}

pub fn check(app: &AppHandle) {
    if !app.state::<Desktop>().lifecycle.lock().begin_update() {
        busy(app);
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        status(&app, "Checking for updates…");
        if let Err(error) = tauri::async_runtime::block_on(run(&app)) {
            message(&app, format!("The update could not be completed. No running work has been stopped.\n\n{error}\n\nCheck your connection and try Check for updates again. Never install an update that fails signature verification."), MessageDialogKind::Error);
        }
        app.state::<Desktop>().lifecycle.lock().finish_update();
        status(&app, "Check for updates…");
        if let Some(window) = app.get_webview_window("main") { let _ = window.set_title("rika!"); }
    });
}

/// The AppImage this copy runs from, when it is one (Linux only).
fn appimage(app: &AppHandle) -> Option<std::path::PathBuf> {
    #[cfg(target_os = "linux")]
    return app.env().appimage.map(std::path::PathBuf::from);
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        None
    }
}

/// The commit this copy was built from (scripts/build-desktop.sh sets it); none outside a checkout.
const SOURCE_COMMIT: Option<&str> = option_env!("KITTY_SOURCE_COMMIT");
const SOURCE_REPOSITORY: &str = "ZacharySF/kitty";

/// GitHub's page of what `main` has gained since `commit`.
fn compare_url(commit: &str) -> String {
    format!("https://github.com/{SOURCE_REPOSITORY}/compare/{commit}...main")
}

/// Commits `main` has that the build does not, from GitHub's compare answer.
fn ahead_by(answer: &serde_json::Value) -> Option<u64> {
    answer["ahead_by"].as_u64()
}

/// What Check for updates says on a copy built from source: such a copy is newer than any
/// public release, so it is updated by rebuilding, never by the downloads page.
fn source_build_message(commit: Option<&str>, newer: Option<u64>) -> String {
    const REBUILD: &str = "To update it, rebuild and reinstall from your checkout (scripts/build-desktop.sh, then scripts/install-desktop.py); your workspace stays in place.";
    let Some(commit) = commit else {
        return format!("This copy of rika! was built from source, so it updates by being rebuilt rather than downloaded. {REBUILD}");
    };
    let short = &commit[..commit.len().min(7)];
    match newer {
        Some(0) => format!("This copy of rika! was built from source at commit {short} and is up to date with main."),
        Some(1) => format!("This copy of rika! was built from source at commit {short}; main has 1 newer commit. {REBUILD}"),
        Some(count) => format!("This copy of rika! was built from source at commit {short}; main has {count} newer commits. {REBUILD}"),
        None => format!("This copy of rika! was built from source at commit {short}; rika! could not reach GitHub to compare it with main. {REBUILD}"),
    }
}

/// How many commits `main` has beyond `commit`, or None when GitHub cannot say (offline, or a commit never pushed).
async fn newer_commits(commit: &str) -> Option<u64> {
    // The updater's reqwest brings TLS without a crypto provider; install the one the updater itself uses.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder().https_only(true).timeout(Duration::from_secs(10))
        .user_agent("rika-desktop").build().ok()?;
    let response = client.get(format!("https://api.github.com/repos/{SOURCE_REPOSITORY}/compare/{commit}...main"))
        .header("Accept", "application/vnd.github+json").send().await.ok()?;
    if !response.status().is_success() { return None; }
    ahead_by(&serde_json::from_slice(&response.bytes().await.ok()?).ok()?)
}

async fn run(app: &AppHandle) -> Result<(), String> {
    let appimage = appimage(app);
    // The packages that can replace themselves: the .deb and the AppImage on Linux, the installer on Windows.
    if appimage.is_none() && !matches!(tauri::utils::platform::bundle_type(),
        Some(tauri::utils::config::BundleType::Deb | tauri::utils::config::BundleType::Nsis)) {
        let newer = match SOURCE_COMMIT { Some(commit) => newer_commits(commit).await, None => None };
        let text = source_build_message(SOURCE_COMMIT, newer);
        let dialog = app.dialog().message(text).title("rika! built from source");
        let Some(commit) = SOURCE_COMMIT.filter(|_| newer != Some(0)) else {
            dialog.kind(MessageDialogKind::Info).blocking_show();
            return Ok(());
        };
        if dialog.buttons(MessageDialogButtons::OkCancelCustom("See what's new".into(), "Close".into())).blocking_show() {
            open::that_detached(compare_url(commit)).map_err(|error| format!("Could not open GitHub: {error}"))?;
        }
        return Ok(());
    }
    let mut builder = app.updater_builder()
        .timeout(Duration::from_secs(30))
        // Also reject HTTPS-to-HTTP redirects and insecure artifact URLs, in debug
        // builds too. Trust is the embedded signing key, never a key from the feed.
        .configure_client(|client| client.https_only(true));
    if let Some(image) = &appimage {
        builder = builder.target("linux-x86_64-appimage").executable_path(image);
    }
    let updater = builder.build().map_err(|error| error.to_string())?;
    let Some(mut update) = updater.check().await.map_err(|error| error.to_string())? else {
        message(app, "rika! is up to date.", MessageDialogKind::Info);
        return Ok(());
    };
    if update.download_url.scheme() != "https" {
        return Err("The release supplied an insecure download URL; it was rejected.".into());
    }
    let download = app.dialog().message(format!("rika! {} is available (installed: {}).\n\nDownload and verify the signed update? Your workspace stays available during the download. You can decline installation after verification.", update.version, update.current_version))
        .title("rika! update available")
        .buttons(MessageDialogButtons::OkCancelCustom("Download update".into(), "Not now".into()))
        .blocking_show();
    if !download { return Ok(()); }

    status(app, "Downloading and verifying update…");
    // Plugin 2.12 does not carry the check timeout onto the download object.
    update.timeout = Some(Duration::from_secs(600));
    // download() returns only after mandatory minisign verification. Its finish
    // callback runs BEFORE verification, so it must never trigger backend drain.
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|error| error.to_string())?;
    if !app.state::<Desktop>().lifecycle.lock().verified() {
        return Err("The application is stopping; the update was not installed.".into());
    }
    status(app, "Signed update verified — ready to install");
    let install = app.dialog().message(format!("The signed update to rika! {} has been verified.\n\nInstall and restart now? rika! will stop accepting new work, wait for accepted operations and active workers to finish, and save your workspace before installation. This can take time; do not force-close the app.\n\nOn Ubuntu, a .deb installation may request administrator authentication. An AppImage must be writable; its previous version is kept beside it as .previous for recovery.", update.version))
        .title("rika! verified update ready")
        .buttons(MessageDialogButtons::OkCancelCustom("Install and restart".into(), "Later".into()))
        .blocking_show();
    if !install { return Ok(()); }
    if !app.state::<Desktop>().lifecycle.lock().begin_install() {
        return Err("The application is stopping; the update was not installed.".into());
    }

    status(app, "Saving workspace and finishing active work…");
    // Keep the disconnected webview out of the way. All control/status remains
    // native; the loopback page receives no updater, dialog, or process IPC rights.
    if let Some(window) = app.get_webview_window("main") { let _ = window.hide(); }
    app.dialog().message("The signed update is ready. rika! is finishing accepted operations and saving your workspace, then it will install and restart automatically. Do not force-close it while work is finishing.")
        .title("rika! saving before update").show(|_| {});
    app.state::<Desktop>().backend.lock().stop();
    app.state::<Desktop>().lifecycle.lock().backend_drained();
    status(app, "Installing verified update…");
    let installed = match &appimage {
        Some(image) => crate::appimage_update::install(image, &bytes),
        None => update.install(&bytes).map_err(|error| error.to_string()),
    };
    if let Err(error) = installed {
        // Installation can fail after changing files. Never revive an old sidecar
        // against a partially replaced installation: restart its installed owner.
        message(app, format!("The update could not be installed. Your workspace was saved and its workers stopped safely.\n\n{error}\n\nrika! will now restart to reopen the installed application. If it does not reopen, launch rika! from your desktop menu, or download the installer again from https://github.com/ZacharySF/rika/releases/latest . Your workspace has not been deleted. For .deb updates, administrator authentication and working package dependencies are required; for AppImage updates, check directory permissions and free space."), MessageDialogKind::Error);
    }
    app.state::<Desktop>().lifecycle.lock().restart();
    relaunch(app);
    Ok(())
}

/// Reopen rika! once its backend has stopped (after an update, or the page's Restart now).
pub fn relaunch(app: &AppHandle) {
    if appimage(app).is_some() && std::env::var_os("KITTY_DESKTOP_LAUNCHER").is_some() {
        // The launcher waits outside appimage-run/bubblewrap. Relaunch there,
        // not inside the old extracted AppImage with its inherited library paths.
        app.exit(42);
    } else {
        app.restart();
    }
}

#[cfg(test)]
mod tests {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use super::*;

    #[test]
    fn a_source_build_names_its_commit_and_how_far_main_has_moved() {
        let commit = "0123456789abcdef0123456789abcdef01234567";
        let behind = source_build_message(Some(commit), Some(3));
        assert!(behind.contains("built from source at commit 0123456"), "{behind}");
        assert!(behind.contains("main has 3 newer commits"), "{behind}");
        assert!(behind.contains("scripts/build-desktop.sh") && behind.contains("scripts/install-desktop.py"), "{behind}");
        assert!(source_build_message(Some(commit), Some(1)).contains("main has 1 newer commit."));
        let current = source_build_message(Some(commit), Some(0));
        assert!(current.contains("up to date with main"), "{current}");
        assert!(!current.contains("scripts/build-desktop.sh"), "an up-to-date copy is told to rebuild: {current}");
        assert!(source_build_message(Some(commit), None).contains("could not reach GitHub"));
        let unknown = source_build_message(None, None);
        assert!(unknown.contains("built from source") && !unknown.contains("commit"), "{unknown}");
        // Never the downloads page: a source copy is newer than the public release it would offer.
        for text in [behind, current, unknown] { assert!(!text.contains("releases"), "{text}"); }
    }

    #[test]
    fn the_changes_link_compares_the_build_with_main() {
        assert_eq!(compare_url("abc123"), "https://github.com/ZacharySF/kitty/compare/abc123...main");
    }

    #[test]
    fn newer_commits_come_from_githubs_ahead_by() {
        assert_eq!(ahead_by(&serde_json::json!({"status": "ahead", "ahead_by": 4, "behind_by": 0})), Some(4));
        assert_eq!(ahead_by(&serde_json::json!({"status": "identical", "ahead_by": 0})), Some(0));
        assert_eq!(ahead_by(&serde_json::json!({"message": "Not Found"})), None);
    }

    /// Explicit network smoke only: uses production GitHub metadata, downloads
    /// authenticated release bytes, and rejects a corrupted signature. Never installs.
    #[test]
    #[ignore = "requires a published signed GitHub release and network access"]
    fn published_release_is_authenticated_without_installing() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater_config = &config["plugins"]["updater"];
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), updater_config.clone());
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context).unwrap();
        let target = std::env::var("KITTY_UPDATER_SMOKE_TARGET").unwrap_or_else(|_| "linux-x86_64-deb".into());
        let endpoint: url::Url = updater_config["endpoints"][0].as_str().unwrap().parse().unwrap();
        let build = || app.updater_builder().target(&target)
            .endpoints(vec![endpoint.clone()]).unwrap()
            .timeout(Duration::from_secs(60))
            .configure_client(|client| client.https_only(true));
        tauri::async_runtime::block_on(async {
            // Force the ordinary no-update branch independent of the test binary version.
            assert!(build().version_comparator(|_, _| false).build().unwrap().check().await.unwrap().is_none());
            let mut update = build().version_comparator(|_, _| true).build().unwrap().check().await.unwrap().unwrap();
            assert_eq!(update.download_url.scheme(), "https");
            update.timeout = Some(Duration::from_secs(600));
            let bytes = update.download(|_, _| {}, || {}).await.expect("published artifact must authenticate with embedded key and signed version");
            assert!(!bytes.is_empty());
            drop(bytes);
            // Keep a well-formed minisign file and corrupt only signature bytes,
            // not the parser framing, so rejection exercises cryptographic trust.
            let signature = String::from_utf8(STANDARD.decode(&update.signature).unwrap()).unwrap();
            let mut lines: Vec<String> = signature.lines().map(str::to_owned).collect();
            let mut signed = STANDARD.decode(&lines[1]).unwrap();
            *signed.last_mut().unwrap() ^= 1;
            lines[1] = STANDARD.encode(signed);
            update.signature = STANDARD.encode(format!("{}\n", lines.join("\n")));
            let error = update.download(|_, _| {}, || {}).await.expect_err("a corrupt signature must never authenticate");
            assert!(matches!(error, tauri_plugin_updater::Error::Minisign(_)), "unexpected failure instead of signature rejection: {error}");
        });
    }
}
