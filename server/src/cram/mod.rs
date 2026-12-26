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
//! and they are not cached, since both name this start's address. Bodies stream both ways.
//!
//! The Python side finds and starts Cram (`kitty.web_cram`) and names the door among its frames
//! (`frame_ports`) while Study may show it; only then is the door served.

use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Full, Limited};
use hyper::body::Incoming;
use hyper::header::{HeaderMap, HeaderName, HeaderValue};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use tokio::net::{TcpListener, TcpStream};

use crate::front::{Body, HOP_BY_HOP};

/// Where Cram listens unless `$KITTY_CRAM_PORT` says otherwise (`cram_server::DEFAULT_PORT`).
const CRAM: u16 = 7357;
/// The same port at every start, so what Cram keeps in the browser for its address stays; a
/// second rika! and a demo take any free one.
const DOOR: u16 = 7358;
const SCRIPT: &str = "/_rika/bridge.js";
/// The largest page read whole to add the script to it.
const PAGE_MAX: usize = 4 * 1024 * 1024;
/// Not passed on: what belongs to the page's own connection, and compression, which a page could
/// not be read through and loopback has no use for.
const OWN: &[&str] = &["host", "origin", "referer", "accept-encoding", "content-length", "expect"];
/// What a browser asks a kept copy about; the pages here are never kept.
const VALIDATORS: &[&str] = &["if-none-match", "if-modified-since"];

pub struct Door {
    listener: TcpListener,
    pub port: u16,
}

/// What each request is answered with: the door's address, Cram's, and the rika! that may frame it.
struct Pass {
    authority: String,
    origin: String,
    cram: String,
    script: Vec<u8>,
    app: String,
}

impl Door {
    pub async fn open(demo: bool) -> Option<Self> {
        let usual = if demo { None } else { TcpListener::bind(("127.0.0.1", DOOR)).await.ok() };
        let listener = match usual {
            Some(listener) => listener,
            None => TcpListener::bind(("127.0.0.1", 0)).await.ok()?,
        };
        let port = listener.local_addr().ok()?.port();
        Some(Self { listener, port })
    }

    /// Serves the door to rika!'s page at `app` for as long as this process runs.
    pub fn serve(self, app: &str) {
        let cram = std::env::var("KITTY_CRAM_PORT").ok().and_then(|port| port.parse().ok()).unwrap_or(CRAM);
        let authority = format!("127.0.0.1:{}", self.port);
        let pass = Arc::new(Pass {
            origin: format!("http://{authority}"),
            authority,
            cram: format!("127.0.0.1:{cram}"),
            script: include_str!("bridge.js").replace("\"APP_ORIGIN\"", &serde_json::json!(app).to_string()).into_bytes(),
            app: app.to_owned(),
        });
        tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = self.listener.accept().await else { continue };
                let _ = stream.set_nodelay(true);
                let pass = pass.clone();
                tokio::spawn(async move {
                    let service = service_fn(move |request| {
                        let pass = pass.clone();
                        async move { Ok::<_, Infallible>(pass.answer(request).await) }
                    });
                    let _ = http1::Builder::new()
                        .timer(TokioTimer::new())
                        .header_read_timeout(Duration::from_secs(10))
                        .serve_connection(TokioIo::new(stream), service)
                        .with_upgrades()
                        .await;
                });
            }
        });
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

/// The page with the script first in its head, before anything of Cram's runs or shows.
fn with_script(page: &[u8]) -> Vec<u8> {
    let head = page.windows(6).position(|tag| tag.eq_ignore_ascii_case(b"<head>")).map_or(0, |at| at + 6);
    [&page[..head], format!("<script src=\"{SCRIPT}\"></script>").as_bytes(), &page[head..]].concat()
}

impl Pass {
    /// Cram's own rule for who may ask (`guard.rs`), for the door's address; a request that names
    /// another page's Origin is refused even when it only reads.
    fn allows(&self, method: &Method, headers: &HeaderMap) -> bool {
        let all = |name: &str| headers.get_all(name).iter().map(|value| value.to_str().unwrap_or("")).collect::<Vec<_>>();
        let from = all("origin");
        all("host") == [self.authority.as_str()]
            && match from.as_slice() {
                [] => matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS) || matches!(all("sec-fetch-site").as_slice(), ["same-origin" | "none"]),
                [origin] => *origin == self.origin,
                _ => false,
            }
    }

    async fn answer(&self, mut request: Request<Incoming>) -> Response<Body> {
        if !self.allows(request.method(), request.headers()) {
            return plain(StatusCode::FORBIDDEN, "text/plain; charset=utf-8", "Study answers rika!'s own page only.");
        }
        if request.uri().path() == SCRIPT {
            return plain(StatusCode::OK, "text/javascript; charset=utf-8", self.script.clone());
        }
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
        for name in ["content-security-policy", "x-frame-options", "content-length", "etag", "last-modified"] {
            parts.headers.remove(name);
        }
        for policy in if policies.is_empty() { vec![String::new()] } else { policies } {
            parts.headers.append("content-security-policy", framed_by(&self.app, &policy));
        }
        parts.headers.insert("cache-control", HeaderValue::from_static("no-store"));
        match Limited::new(incoming, PAGE_MAX).collect().await {
            Ok(data) => Response::from_parts(parts, body(with_script(&data.to_bytes()))),
            Err(_) => plain(StatusCode::BAD_GATEWAY, "text/plain; charset=utf-8", "Cram's page did not arrive whole."),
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

    #[tokio::test]
    async fn a_demo_leaves_the_usual_port_to_the_workspace() {
        let (first, second) = (Door::open(true).await.unwrap(), Door::open(true).await.unwrap());
        assert!(first.port != DOOR && second.port != DOOR && first.port != second.port);
    }

    #[test]
    fn the_script_runs_before_anything_else_in_a_page() {
        let tag = "<script src=\"/_rika/bridge.js\"></script>";
        let page = |html: &str| String::from_utf8(with_script(html.as_bytes())).unwrap();
        assert_eq!(page("<html>\n<HEAD>\n<meta></HEAD>é"), format!("<html>\n<HEAD>{tag}\n<meta></HEAD>é"));
        assert_eq!(page("<p>no head"), format!("{tag}<p>no head"));
        assert_eq!(page(""), tag);
    }
}
