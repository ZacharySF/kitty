//! What a theme needs that a page cannot see: how this desktop looks right now ([`desktop`]) and an album's cover
//! ([`covers`]).
//!
//! ```text
//! GET  /api/looks/desktop            ->  {"look": {...} | null}; from then on {"type": "desktop-look", "look"} live
//! GET  /api/looks/wallpaper          ->  the picture behind the windows
//! GET  /api/looks/cover?theme=<id>   ->  the kept cover, a JPEG
//! POST /api/looks/cover {"theme"}    ->  {"kept": true}; fetches it the one time it is missing
//! GET, POST /api/looks/sleeve        ->  the same with a small one, 600 px wide
//! ```

mod covers;
mod desktop;

use std::path::Path;

use hyper::{Response, StatusCode};
use serde_json::{json, Map, Value};

use crate::front::{refuse, send, send_json, Body, Refusal};
use crate::target::Target;

const DESKTOP: &str = "/api/looks/desktop";
const WALLPAPER: &str = "/api/looks/wallpaper";
const COVER: &str = "/api/looks/cover";
const SLEEVE: &str = "/api/looks/sleeve";

pub fn start(workspace: &Path, demo: bool) {
    covers::start(workspace);
    desktop::start(demo);
}

/// Whether a request is this module's.
pub fn owns(path: &str, mutation: bool) -> bool {
    [COVER, SLEEVE].contains(&path) || (!mutation && [DESKTOP, WALLPAPER].contains(&path))
}

pub async fn answer(target: &Target, body: Option<Map<String, Value>>, head: bool) -> Result<Response<Body>, Refusal> {
    let gone = || refuse(500, "Local operation failed; inspect CLI diagnostics");
    let size = if target.path == SLEEVE { covers::Size::Sleeve } else { covers::Size::Whole };
    if let Some(body) = body {
        let theme = match body.get("theme") {
            Some(Value::String(theme)) if body.len() == 1 => theme.clone(),
            _ => return Err(refuse(400, "Expected {theme} with a cover")),
        };
        covers::keep(&theme, size).await?;
        return Ok(send_json(StatusCode::OK, &json!({ "kept": true }), false));
    }
    if [COVER, SLEEVE].contains(&target.path.as_str()) {
        let theme = match target.query.as_slice() {
            [(name, theme)] if name == "theme" => theme.clone(),
            _ => return Err(refuse(400, "Expected a theme with a cover")),
        };
        let data = tokio::task::spawn_blocking(move || covers::kept(&theme, size)).await.map_err(|_| gone())??;
        return Ok(send(StatusCode::OK, data, "image/jpeg", head));
    }
    crate::ported::no_query(target)?;
    if target.path == DESKTOP {
        let look = tokio::task::spawn_blocking(desktop::look).await.map_err(|_| gone())?;
        return Ok(send_json(StatusCode::OK, &json!({ "look": look }), head));
    }
    let (data, kind) = tokio::task::spawn_blocking(desktop::wallpaper).await.map_err(|_| gone())?.ok_or_else(|| refuse(404, "There is no wallpaper to show"))?;
    Ok(send(StatusCode::OK, data, kind, head))
}
