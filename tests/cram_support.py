"""A stand-in for Cram, the study app rika! shows as Study (server/src/cram, kitty.web_cram).

It mirrors only what rika! relies on: the rules of Cram's `guard.rs` (its own Host, its own
Origin on what changes something, no framing), the version, courses and plan routes, an event
stream that stays open, uploads of any size and a page with the app's root element. Run as a
program (``python cram_support.py --port N``) it is an installed ``cram``.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import signal
import sys
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PAGE = b"""<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<title>CRAM</title>
	</head>
	<body><div class="dx root">CRAM</div></body>
</html>
"""


def day(offset: int) -> str:
    return time.strftime("%Y-%m-%d", time.localtime(time.time() + offset * 86400))


def course(ident: str, title: str, exam_days: float | None = None, **more) -> dict:
    exam = None if exam_days is None else int((time.time() + exam_days * 86400) * 1000)
    return {"id": ident, "title": title, "subject": f"{title} in full", "examAt": exam, "examLabel": "Final exam",
            "settings": {}, "createdAt": 0, "quick": False, **more}


def plan(*items: tuple[str, str, bool]) -> dict:
    return {"days": [{"day": day(0), "isExamDay": False, "items": [
        {"kind": kind, "title": title, "minutes": 10, "done": done, "unitId": None} for kind, title, done in items]}],
        "pace": "onTrack", "notes": []}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server: FakeCram

    def log_message(self, *args):
        pass

    def _send(self, status: int, data: bytes, kind: str, **headers: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _note(self) -> None:
        self.server.seen.append((self.command, self.path, {name.lower(): value for name, value in self.headers.items()}))

    def _json(self, value, status: int = 200) -> None:
        self._send(status, json.dumps(value).encode(), "application/json")

    def _allowed(self) -> bool:
        own = f"127.0.0.1:{self.server.server_port}"
        origin, site = self.headers.get("Origin"), self.headers.get("Sec-Fetch-Site")
        safe = self.command in ("GET", "HEAD")
        if self.headers.get("Host") == own and (safe or (origin == f"http://{own}" if origin else site in ("same-origin", "none"))):
            return True
        self._json({"error": "CRAM turned this down"}, 403)
        return False

    def do_GET(self) -> None:
        self._note()
        if not self._allowed():
            return
        if self.path == "/api/version":
            self._json({"build": "synthetic"})
        elif self.path == "/api/courses":
            self._json(self.server.courses)
        elif self.path.startswith("/api/courses/") and self.path.endswith("/plan"):
            found = self.server.plans.get(self.path.split("/")[3])
            self._json(found if found is not None else {"error": "no plan"}, 200 if found is not None else 500)
        elif self.path == "/api/sources/book.html":
            self._send(200, self.server.book, "text/html; charset=utf-8", Content_Security_Policy="frame-ancestors 'none'")
        elif self.path == "/api/events":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(b": connected\n\n")
            self.wfile.flush()
            self.server.release.wait(10)
            self.wfile.write(b'data: {"type":"planChanged"}\n\n')
            self.close_connection = True
        elif self.path == "/live" and self.headers.get("Upgrade") == "websocket":
            accept = base64.b64encode(hashlib.sha1((self.headers["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
            self.wfile.write(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + b"\r\n\r\n")
            self.wfile.write(self.connection.recv(64))
            self.close_connection = True
        elif self.path.startswith("/_app/"):
            self._send(200, b"export {};", "text/javascript", Cache_Control="public, max-age=31536000, immutable")
        else:
            self._send(200, PAGE, "text/html", Cache_Control="no-cache", ETag='"synthetic"',
                       Content_Security_Policy="default-src 'self'; frame-ancestors 'none'", X_Frame_Options="DENY")

    do_HEAD = do_GET

    def do_POST(self) -> None:
        self._note()
        if not self._allowed():
            return
        digest, left = hashlib.sha256(), int(self.headers.get("Content-Length") or 0)
        size = left
        while left:
            part = self.rfile.read(min(left, 1 << 20))
            digest.update(part)
            left -= len(part)
        self._json({"bytes": size, "sha256": digest.hexdigest()})


class FakeCram(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int = 0):
        super().__init__(("127.0.0.1", port), Handler)
        self.seen: list[tuple[str, str, dict]] = []
        self.release = threading.Event()
        self.courses: list[dict] = []
        self.plans: dict[str, dict] = {}
        #: A page the user uploaded, larger than any page of an app.
        self.book = b"<p>Chapter</p>" * (5 << 20 >> 3)


@contextmanager
def running_cram():
    server = FakeCram()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.release.set()
        server.shutdown()
        server.server_close()


def main() -> None:
    """An installed ``cram``: notes how it was started, serves, and stops on Ctrl-C as Cram does."""
    port = int(sys.argv[sys.argv.index("--port") + 1])
    log = os.environ["FAKE_CRAM_LOG"]

    def note(**what) -> None:
        with open(log, "a") as handle:
            handle.write(json.dumps(what) + "\n")

    server = FakeCram(port)
    signal.signal(signal.SIGINT, lambda *_: (note(stopped="SIGINT"), os._exit(0)))
    signal.signal(signal.SIGTERM, lambda *_: (note(stopped="SIGTERM"), os._exit(0)))
    note(argv=sys.argv[1:], env=dict(os.environ))
    server.serve_forever()


if __name__ == "__main__":
    main()
