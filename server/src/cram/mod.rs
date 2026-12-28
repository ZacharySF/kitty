//! Study is Cram: a second loopback address, the door, that passes everything through to it.
//!
//! Cram (<https://github.com/nunera/cram>) is the user's own study app, a program of its own at
//! `127.0.0.1:7357` with its own data and updates. It answers at that address only and lets no
//! page frame it. The door shows whatever Cram runs there to rika!'s page: a Cram that was
//! updated is an updated Study, with nothing to release here.
//!
//! The door keeps Cram's own rules (its `guard.rs`) for its own address: its Host, no other
//! page's Origin, and what changes something says where it comes from. It changes three things.
//! Cram's pages may be framed by this rika!, and by nothing else; they begin with `bridge.js`,
//! which puts rika!'s colours on them, remembers their place and hands back rika!'s own keys;
//! and they are not cached, since both name this start's address. Bodies stream both ways, and
//! the user's own files (all that Cram's API serves as a page) come as they are.
//!
//! What Cram stores in its page ("Continue", open chats, read marks) is kept here too: the
//! desktop app's web view holds what a page in a frame stores in memory only, and would forget
//! it with every quit. The script hands it over as it changes and puts it back in a fresh page.
//!
//! The Python side finds and starts Cram (`kitty.web_cram`) and names the door among its frames
//! (`frame_ports`) while Study may show it; only then is the door served.
//!
//! While another program has the usual port, the door is at any free one and waits for the usual.
//! From the moment it has that too, the page is told that address; a Study that is open keeps the
//! first one, which is served to the end.

use std::collections::BTreeMap;
use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Full, Limited};
use hyper::body::Incoming;
use hyper::header::{HeaderMap, HeaderName, HeaderValue};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::{Deserialize, Serialize};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;

use crate::front::{send_json, Body, HOP_BY_HOP};
use crate::packs::write_atomic;
use crate::private::Mode;

/// Where Cram listens unless `$KITTY_CRAM_PORT` says otherwise (`cram_server::DEFAULT_PORT`).
const CRAM: u16 = 7357;
/// The same port at every start, so that what a browser allowed this address (the microphone)
/// stays allowed. `$KITTY_STUDY_PORT` names another; 0 is any free one, as a demo's is.
const DOOR: u16 = 7358;
/// How often a door that waits for its usual port tries it.
const AGAIN: Duration = Duration::from_secs(1);
/// The routes that say where the door is (`kitty.web_cram`).
const TOLD: &[&str] = &["/api/cram", "/api/cram/start"];
const SCRIPT: &str = "/_rika/bridge.js";
/// Where the script hands over what Cram stored in its page, and its file in the workspace's `.private/`.
const KEPT: &str = "/_rika/kept";
const KEPT_FILE: &str = "cram-page.json";
/// Far more than an app stores in a page.
const KEPT_MAX: usize = 8 * 1024 * 1024;
/// The largest page read whole to add the script to it.
const PAGE_MAX: usize = 4 * 1024 * 1024;
/// Not passed on: what belongs to the page's own connection, and compression, which a page could
/// not be read through and loopback has no use for.
const OWN: &[&str] = &["host", "origin", "referer", "accept-encoding", "content-length", "expect"];
/// What a browser asks a kept copy about; the pages here are never kept.
const VALIDATORS: &[&str] = &["if-none-match", "if-modified-since"];

pub struct Door {
    listener: TcpListener,
    /// Where it is from the start, which is what the worker is told.
    pub port: u16,
    /// The usual port, while another program has it.
    pub awaited: Option<u16>,
    cram: u16,
}

/// The usual port, once a door that waited for it is there too.
#[derive(Clone, Default)]
pub struct Moved(Arc<OnceLock<u16>>);

/// What each request is answered with: Cram's address, and the rika! that may frame it.
struct Pass {
    cram: String,
    script: Vec<u8>,
    app: String,
    /// The workspace's `.private/`.
    private: PathBuf,
    /// When what was kept last was stored in the page: requests may overtake each other.
    newest: Mutex<u64>,
}

/// What Cram stored in its page, and when (the page's clock, in milliseconds).
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    at: u64,
    entries: BTreeMap<String, String>,
}

impl Door {
    pub async fn open(demo: bool) -> Option<Self> {
        let named = |name: &str| std::env::var(name).ok().and_then(|port| port.parse().ok());
        let cram = named("KITTY_CRAM_PORT").unwrap_or(CRAM);
        let usual = named("KITTY_STUDY_PORT").unwrap_or(DOOR);
        // A Cram that has the usual port keeps it, even while it is not running.
        Self::beside(cram, if demo || cram == usual { 0 } else { usual }).await
    }

    async fn beside(cram: u16, usual: u16) -> Option<Self> {
        let (listener, awaited) = match TcpListener::bind(("127.0.0.1", usual)).await {
            Ok(listener) => (listener, None),
            Err(_) => (TcpListener::bind(("127.0.0.1", 0)).await.ok()?, Some(usual)),
        };
        let port = listener.local_addr().ok()?.port();
        Some(Self { listener, port, awaited, cram })
    }

    /// Serves the door to rika!'s page at `app` for as long as this process runs; `private` is the
    /// workspace's `.private/`.
    pub fn serve(self, app: &str, private: PathBuf) -> Moved {
        let pass = Arc::new(Pass {
            cram: format!("127.0.0.1:{}", self.cram),
            script: include_str!("bridge.js").replace("\"APP_ORIGIN\"", &serde_json::json!(app).to_string()).into_bytes(),
            app: app.to_owned(),
            private,
            newest: Mutex::new(0),
        });
        let moved = Moved::default();
        if let Some(usual) = self.awaited {
            let (pass, moved) = (pass.clone(), moved.clone());
            tokio::spawn(async move {
                let listener = loop {
                    tokio::time::sleep(AGAIN).await;
                    if let Ok(listener) = TcpListener::bind(("127.0.0.1", usual)).await {
                        break listener;
                    }
                };
                let _ = moved.0.set(usual);
                pass.serve(listener, usual).await;
            });
        }
        tokio::spawn(pass.serve(self.listener, self.port));
        moved
    }
}

impl Moved {
    /// The worker's answer about Cram, naming the usual address once the door is there: the
    /// worker knows only the one it was started with.
    pub async fn told(&self, path: &str, response: Response<Body>) -> Response<Body> {
        let Some(port) = self.0.get().filter(|_| TOLD.contains(&path) && response.status() == StatusCode::OK) else { return response };
        let (parts, answer) = response.into_parts();
        let Ok(data) = answer.collect().await.map(|data| data.to_bytes()) else {
            return plain(StatusCode::BAD_GATEWAY, "text/plain; charset=utf-8", "The answer about Cram did not arrive whole.");
        };
        match serde_json::from_slice::<serde_json::Value>(&data) {
            Ok(mut state) if state["url"].is_string() => {
                state["url"] = format!("http://127.0.0.1:{port}").into();
                send_json(StatusCode::OK, &state, false)
            }
            _ => Response::from_parts(parts, body(data)),
        }
    }
}

fn body(data: impl Into<Bytes>) -> Body {
    Full::new(data.into()).map_err(|never| match never {}).boxed()
}

fn plain(status: StatusCode, kind: &'static str, data: impl Into<Bytes>) -> Response<Body> {
    let mut response = Response::new(body(data));
    *response.status_mut() = status;
    response.headers_mut().insert("content-type", HeaderValue::from_static(kind));
    response.headers_mut().insert("cache-control", HeaderValue::from_static("no-store"));
    response
}

/// A policy of Cram's with rika!'s page as the only one that may frame what it is on.
fn framed_by(app: &str, policy: &str) -> HeaderValue {
    let rest = policy.split(';').map(str::trim).filter(|part| !part.is_empty() && !part.to_ascii_lowercase().starts_with("frame-ancestors"));
    let policy: Vec<_> = rest.map(str::to_owned).chain([format!("frame-ancestors {app}")]).collect();
    HeaderValue::from_str(&policy.join("; ")).expect("a policy that was a header is one again")
}

/// The page with the script first in its head, before anything of Cram's runs or shows, and with
/// what Cram stored there before, for the script to put back.
fn with_script(page: &[u8], kept: Option<&str>) -> Vec<u8> {
    let head = page.windows(6).position(|tag| tag.eq_ignore_ascii_case(b"<head>")).map_or(0, |at| at + 6);
    let kept = kept.map(|kept| format!(" data-kept=\"{}\"", kept.replace('&', "&amp;").replace('"', "&quot;"))).unwrap_or_default();
    [&page[..head], format!("<script src=\"{SCRIPT}\"{kept}></script>").as_bytes(), &page[head..]].concat()
}

/// Cram's own rule for who may ask (`guard.rs`), for the door's address `at`; a request that names
/// another page's Origin is refused even when it only reads.
fn allows(at: &str, method: &Method, headers: &HeaderMap) -> bool {
    let all = |name: &str| headers.get_all(name).iter().map(|value| value.to_str().unwrap_or("")).collect::<Vec<_>>();
    let from = all("origin");
    all("host") == [at]
        && match from.as_slice() {
            [] => matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS) || matches!(all("sec-fetch-site").as_slice(), ["same-origin" | "none"]),
            [origin] => origin.strip_prefix("http://") == Some(at),
            _ => false,
        }
}

impl Pass {
    async fn serve(self: Arc<Self>, listener: TcpListener, port: u16) {
        let at: Arc<str> = format!("127.0.0.1:{port}").into();
        loop {
            let Ok((stream, _)) = listener.accept().await else { continue };
            let _ = stream.set_nodelay(true);
            let (pass, at) = (self.clone(), at.clone());
            tokio::spawn(async move {
                let service = service_fn(move |request| {
                    let (pass, at) = (pass.clone(), at.clone());
                    async move { Ok::<_, Infallible>(pass.answer(&at, request).await) }
                });
                let _ = http1::Builder::new()
                    .timer(TokioTimer::new())
                    .header_read_timeout(Duration::from_secs(10))
                    .serve_connection(TokioIo::new(stream), service)
                    .with_upgrades()
                    .await;
            });
        }
    }

    async fn answer(&self, at: &str, mut request: Request<Incoming>) -> Response<Body> {
        if !allows(at, request.method(), request.headers()) {
            return plain(StatusCode::FORBIDDEN, "text/plain; charset=utf-8", "Study answers rika!'s own page only.");
        }
        if request.uri().path() == SCRIPT {
            return plain(StatusCode::OK, "text/javascript; charset=utf-8", self.script.clone());
        }
        if request.uri().path() == KEPT {
            return self.keep(request).await;
        }
        let file = request.uri().path().starts_with("/api/");
        let page = request.headers().get("accept").and_then(|value| value.to_str().ok()).is_some_and(|value| value.contains("text/html"));
        let upgrade = request.headers().contains_key("upgrade").then(|| hyper::upgrade::on(&mut request));
        let Some(mut response) = self.pass(request, page, upgrade.is_some()).await else {
            let mut away = plain(StatusCode::BAD_GATEWAY, "text/plain; charset=utf-8", "Cram is not running.");
            if page {
                // Its frame would stay empty: the script tells rika!'s page, which offers to start it.
                *away.body_mut() = body(format!("<!doctype html><title>Cram is not running</title><script src=\"{SCRIPT}\" data-away></script>"));
                away.headers_mut().insert("content-type", HeaderValue::from_static("text/html; charset=utf-8"));
                away.headers_mut().insert("content-security-policy", framed_by(&self.app, ""));
            }
            return away;
        };
        if response.status() == StatusCode::SWITCHING_PROTOCOLS {
            let cram = hyper::upgrade::on(&mut response);
            tokio::spawn(async move {
                let Some(asked) = upgrade else { return };
                if let (Ok(page), Ok(cram)) = (asked.await, cram.await) {
                    let _ = tokio::io::copy_bidirectional(&mut TokioIo::new(page), &mut TokioIo::new(cram)).await;
                }
            });
            return response.map(|_| Empty::new().map_err(|never| match never {}).boxed());
        }
        let (mut parts, incoming) = response.into_parts();
        for name in HOP_BY_HOP {
            parts.headers.remove(*name);
        }
        let html = parts.headers.get("content-type").and_then(|value| value.to_str().ok()).is_some_and(|kind| kind.trim_start().to_ascii_lowercase().starts_with("text/html"));
        if !html {
            return Response::from_parts(parts, incoming.boxed());
        }
        let policies: Vec<_> = parts.headers.get_all("content-security-policy").iter().map(|value| value.to_str().unwrap_or("").to_owned()).collect();
        for name in ["content-security-policy", "x-frame-options"] {
            parts.headers.remove(name);
        }
        for policy in if policies.is_empty() { vec![String::new()] } else { policies } {
            parts.headers.append("content-security-policy", framed_by(&self.app, &policy));
        }
        if file {
            return Response::from_parts(parts, incoming.boxed());
        }
        for name in ["content-length", "etag", "last-modified"] {
            parts.headers.remove(name);
        }
        parts.headers.insert("cache-control", HeaderValue::from_static("no-store"));
        let kept = tokio::fs::read_to_string(self.private.join(KEPT_FILE)).await.ok();
        match Limited::new(incoming, PAGE_MAX).collect().await {
            Ok(data) => Response::from_parts(parts, body(with_script(&data.to_bytes(), kept.as_deref()))),
            Err(_) => plain(StatusCode::BAD_GATEWAY, "text/plain; charset=utf-8", "Cram's page did not arrive whole."),
        }
    }

    /// Keeps what Cram stored in its page: all of it, each time some of it changed.
    async fn keep(&self, request: Request<Incoming>) -> Response<Body> {
        let say = |status, words: &'static str| plain(status, "text/plain; charset=utf-8", words);
        if request.method() != Method::PUT {
            return say(StatusCode::METHOD_NOT_ALLOWED, "What Cram's page stores is put here.");
        }
        let Ok(data) = Limited::new(request.into_body(), KEPT_MAX).collect().await else {
            return say(StatusCode::PAYLOAD_TOO_LARGE, "Cram's page stores more than is kept.");
        };
        let Ok(kept) = serde_json::from_slice::<Kept>(&data.to_bytes()) else {
            return say(StatusCode::BAD_REQUEST, "What Cram's page stores is {at, entries}.");
        };
        let mut newest = self.newest.lock().await;
        if kept.at < *newest {
            return say(StatusCode::NO_CONTENT, "");
        }
        *newest = kept.at;
        let private = self.private.clone();
        let written = tokio::task::spawn_blocking(move || {
            std::fs::DirBuilder::new().recursive(true).mode(0o700).create(&private)?;
            write_atomic(&private, KEPT_FILE, &serde_json::to_vec(&kept)?)
        });
        match written.await {
            Ok(Ok(())) => say(StatusCode::NO_CONTENT, ""),
            _ => say(StatusCode::INTERNAL_SERVER_ERROR, "What Cram's page stores could not be written."),
        }
    }

    /// Cram's answer to the request as its own page would have sent it; None when nothing answers.
    async fn pass(&self, request: Request<Incoming>, page: bool, upgrade: bool) -> Option<Response<Incoming>> {
        let (parts, incoming) = request.into_parts();
        let mut asked = Request::builder().method(parts.method).uri(parts.uri.path_and_query().map_or("/", |target| target.as_str()));
        let headers = asked.headers_mut()?;
        for (name, value) in &parts.headers {
            let lower = name.as_str();
            let dropped = OWN.contains(&lower) || (page && VALIDATORS.contains(&lower)) || (HOP_BY_HOP.contains(&lower) && !(upgrade && lower == "upgrade"));
            if !dropped {
                headers.append(name.clone(), value.clone());
            }
        }
        headers.insert("host", HeaderValue::from_str(&self.cram).ok()?);
        if parts.headers.contains_key("origin") {
            headers.insert("origin", HeaderValue::from_str(&format!("http://{}", self.cram)).ok()?);
        }
        if upgrade {
            headers.insert(HeaderName::from_static("connection"), HeaderValue::from_static("Upgrade"));
        }
        let sent = parts.headers.contains_key("content-length") || parts.headers.contains_key("transfer-encoding");
        let asked = asked.body(if sent { incoming.boxed() } else { body(Bytes::new()) }).ok()?;
        let stream = TcpStream::connect(&self.cram).await.ok()?;
        let _ = stream.set_nodelay(true);
        let (mut sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await.ok()?;
        tokio::spawn(connection.with_upgrades());
        sender.send_request(asked).await.ok()
    }
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;

    const APP: &str = "http://127.0.0.1:43210";

    #[test]
    fn only_this_rika_may_frame_a_page_whatever_policy_it_came_with() {
        for (given, wanted) in [
            ("", "frame-ancestors http://127.0.0.1:43210"),
            ("frame-ancestors 'none'", "frame-ancestors http://127.0.0.1:43210"),
            ("default-src 'self'; Frame-Ancestors 'none'; img-src *;", "default-src 'self'; img-src *; frame-ancestors http://127.0.0.1:43210"),
        ] {
            assert_eq!(framed_by(APP, given), wanted, "{given}");
        }
    }

    /// A stand-in for Cram: every connection may ask as often as it likes, and is told "CRAM".
    async fn cram() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                let service = service_fn(|_| async { Ok::<_, Infallible>(plain(StatusCode::OK, "text/plain", "CRAM")) });
                tokio::spawn(http1::Builder::new().serve_connection(TokioIo::new(stream), service));
            }
        });
        port
    }

    /// Asks over a connection that is open already, as a page at `named` would.
    async fn ask(stream: &mut TcpStream, named: u16) -> String {
        stream.write_all(format!("GET /api/courses HTTP/1.1\r\nHost: 127.0.0.1:{named}\r\n\r\n").as_bytes()).await.unwrap();
        let (mut answer, mut part) = (Vec::new(), [0; 4096]);
        while !answer.ends_with(b"CRAM") && !answer.ends_with(b"only.") {
            let count = stream.read(&mut part).await.unwrap();
            assert!(count > 0, "the connection ended: {}", String::from_utf8_lossy(&answer));
            answer.extend_from_slice(&part[..count]);
        }
        String::from_utf8(answer).unwrap().lines().next().unwrap().to_owned()
    }

    async fn connect(port: u16) -> TcpStream {
        TcpStream::connect(("127.0.0.1", port)).await.unwrap()
    }

    #[tokio::test]
    async fn a_free_port_is_taken_at_once_and_any_free_one_waits_for_nothing() {
        let free = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
        let door = Door::beside(1, free).await.unwrap();
        assert_eq!((door.port, door.awaited), (free, None));
        let any = Door::beside(1, 0).await.unwrap();
        assert!(any.port != 0 && any.port != free && any.awaited.is_none());
    }

    #[tokio::test]
    async fn a_taken_port_is_taken_over_when_it_is_free_and_an_open_study_stays_where_it_is() {
        let other = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let usual = other.local_addr().unwrap().port();
        let door = Door::beside(cram().await, usual).await.unwrap();
        let first = door.port;
        assert!(first != usual && door.awaited == Some(usual));
        let moved = door.serve(APP, PathBuf::new());
        let mut open = connect(first).await;
        assert_eq!(ask(&mut open, first).await, "HTTP/1.1 200 OK");
        let worker = || plain(StatusCode::OK, "application/json", format!(r#"{{"state":"running","url":"http://127.0.0.1:{first}","problem":null}}"#));
        let told = |path: &'static str, answer: Response<Body>| {
            let moved = moved.clone();
            async move { String::from_utf8(moved.told(path, answer).await.collect().await.unwrap().to_bytes().to_vec()).unwrap() }
        };

        // Still taken after it was tried: the page is told the address that works.
        tokio::time::sleep(AGAIN + AGAIN / 2).await;
        assert!(told("/api/cram", worker()).await.contains(&format!("127.0.0.1:{first}\"")));

        drop(other);
        tokio::time::timeout(AGAIN * 10, async { while moved.0.get().is_none() { tokio::time::sleep(AGAIN / 20).await } }).await.expect("the freed port is taken over");
        for &path in TOLD {
            assert_eq!(told(path, worker()).await, format!(r#"{{"state":"running","url":"http://127.0.0.1:{usual}","problem":null}}"#));
        }
        // Study may be switched off, and other answers are not about the door.
        let none = r#"{"state":"missing","url":null,"problem":null}"#;
        assert_eq!(told("/api/cram", plain(StatusCode::OK, "application/json", none)).await, none);
        assert!(told("/api/cram/courses", worker()).await.contains(&format!("127.0.0.1:{first}\"")));

        assert_eq!(ask(&mut connect(usual).await, usual).await, "HTTP/1.1 200 OK");
        // Each address answers to its own name only, and the connection from before goes on.
        assert_eq!(ask(&mut connect(usual).await, first).await, "HTTP/1.1 403 Forbidden");
        assert_eq!(ask(&mut open, first).await, "HTTP/1.1 200 OK");
        assert_eq!(ask(&mut connect(first).await, first).await, "HTTP/1.1 200 OK");
    }

    #[test]
    fn the_script_runs_before_anything_else_in_a_page() {
        let tag = "<script src=\"/_rika/bridge.js\"></script>";
        let page = |html: &str| String::from_utf8(with_script(html.as_bytes(), None)).unwrap();
        assert_eq!(page("<html>\n<HEAD>\n<meta></HEAD>é"), format!("<html>\n<HEAD>{tag}\n<meta></HEAD>é"));
        assert_eq!(page("<p>no head"), format!("{tag}<p>no head"));
        assert_eq!(page(""), tag);
        let kept = with_script(b"<head>", Some(r#"{"at":1,"entries":{"a":"\"R&D\" >"}}"#));
        assert_eq!(String::from_utf8(kept).unwrap(),
                   "<head><script src=\"/_rika/bridge.js\" data-kept=\"{&quot;at&quot;:1,&quot;entries&quot;:{&quot;a&quot;:&quot;\\&quot;R&amp;D\\&quot; >&quot;}}\"></script>");
    }
}
