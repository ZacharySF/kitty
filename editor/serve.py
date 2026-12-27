"""The page and its requests, for this computer alone.

It listens on 127.0.0.1, and answers only a page that has the secret of this run: the address printed at the start carries a
code that the page trades for it. A website that is open elsewhere has neither, and is refused by its Origin as well.
"""
from __future__ import annotations

import json
import mimetypes
import re
import secrets
import threading
import time
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit

from engine import requests
from engine.requests import Refused
from engine.studio import Studio

HERE = Path(__file__).resolve().parent
#: What the page may read of the repository: the reviewer's rules, as they are there now.
RULES = re.compile(r"posting\.js|site/reviewer/[\w-]+\.js")
SECRET = "X-Kitty-Secret"
MAX_BODY = 16 * 1024 * 1024
LOOK, WAIT = 0.7, 25.0  # seconds between looks at the files, and at most until a window that waits for news is answered
POLICY = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"


class Room:
    """The resumes in one folder, and what the windows that show them have to hear."""

    def __init__(self, folder: Path):
        self.folder = folder.resolve()
        self._studio: Studio | None = None
        self._lock = threading.Lock()
        self._said: list[dict] = []
        self._more = threading.Condition()
        threading.Thread(target=self._look, daemon=True).start()

    def studio(self) -> Studio | None:
        """None while the folder has no resume."""
        with self._lock:
            if self._studio is None or not self._studio.desk.versions:
                made = Studio(self.folder)
                self._studio = made if made.desk.versions else None
            return self._studio

    def desk(self) -> Studio:
        if (desk := self.studio()) is None:
            raise Refused(409, "There is no resume yet")
        return desk

    def tell(self, files: list[str], window: str = "") -> None:
        with self._more:
            self._said.append({"type": "resume", "files": files, "window": window})
            self._more.notify_all()

    def news(self, after: int) -> dict:
        """What was said after the `after`th thing, as soon as there is any; before the first time, only where to go on from."""
        with self._more:
            if 0 <= after:
                self._more.wait_for(lambda: len(self._said) > after, WAIT)
            return {"at": len(self._said), "said": self._said[after:] if after >= 0 else []}

    def _look(self) -> None:
        while True:
            time.sleep(LOOK)
            with self._lock:
                desk = self._studio
            try:
                changed = desk.news() if desk else None
            except OSError:
                continue  # a file is being replaced; the next look finds it
            if changed is not None:
                self.tell(changed)

    def start(self) -> dict:
        """What the page opens with. There are no jobs, tracks or Rika here."""
        desk = self.studio()
        began = desk.start() if desk else {"folder": str(self.folder), "versions": [], "looks": [], "roles": []}
        return began | {"rika": None, "tracks": None, "pdfs": [], "filed": {}, "outcomes": {}, "copies": {}}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    room: Room
    repo: Path
    secret: str
    code: str
    links: dict[str, str]

    def log_message(self, *_: object) -> None:
        pass

    def _send(self, status: int, data: bytes, kind: str, **headers: str) -> None:
        self.send_response(status)
        for name, value in {"Content-Type": kind, "Content-Length": str(len(data)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", **headers}.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def _json(self, answer: object, status: int = 200) -> None:
        self._send(status, json.dumps(answer).encode(), "application/json")

    def _known(self) -> None:
        """Only this computer's own page: the name it was asked by, where the page is from, and the secret of this run."""
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if self.headers.get("Host") not in hosts or self.headers.get("Origin") not in {None, *(f"http://{host}" for host in hosts)}:
            raise Refused(403, "Only the page this program opened may ask")

    def _signed(self) -> None:
        if not secrets.compare_digest(self.headers.get(SECRET, "").encode(), self.secret.encode()):
            raise Refused(401, "Open the address that the program printed")

    def _run(self, answer) -> None:
        try:
            self._known()
            answer()
        except Refused as refused:
            self._json({"error": str(refused)}, refused.status)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the window is gone

    def do_GET(self) -> None:
        self._run(self._get)

    def do_POST(self) -> None:
        self._run(self._post)

    def _get(self) -> None:
        url = urlsplit(self.path)
        path, query = unquote(url.path), dict(parse_qsl(url.query, keep_blank_values=True))
        if not path.startswith("/api/"):
            return self._page(path)
        if (ticket := query.pop("ticket", None)) is None:
            self._signed()
        elif self.links.pop(ticket, None) != path + ("?" + url.query.partition("&ticket=")[0] if query else ""):
            raise Refused(401, "This link was used already")
        if path == "/api/news":
            after, = requests.given(query, "after")
            if not re.fullmatch(r"-1|\d{1,9}", after):
                raise Refused(400, "Invalid field: after")
            return self._json(self.room.news(int(after)))
        if path == "/api/resume":
            return self._json(self.room.start())
        if path.startswith("/api/resume/"):
            name, desk = path.removeprefix("/api/resume/"), self.room.desk()
            if (found := requests.file(desk, name, query)) is not None:
                return self._send(200, *found)
            if (answer := requests.get(desk, name, query)) is not None:
                return self._json(answer)
        raise Refused(404, "Not found")

    def _page(self, path: str) -> None:
        if path.startswith("/repo/"):
            name = path.removeprefix("/repo/")
            root, name = (self.repo, name) if RULES.fullmatch(name) else (None, name)
        elif path == "/score.js":
            root, name = HERE, "score.js"
        else:
            root, name = HERE / "page", path.lstrip("/") or "index.html"
        file = (root / name).resolve() if root else None
        if file is None or not file.is_relative_to(root.resolve()) or not file.is_file():
            raise Refused(404, "Not found")
        kind = "text/javascript" if file.suffix == ".js" else mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        self._send(200, file.read_bytes(), f"{kind}; charset=utf-8" if kind.startswith("text/") else kind, **{"Content-Security-Policy": POLICY})

    def _body(self) -> dict:
        size = self.headers.get("Content-Length", "")
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json" or not size.isdigit() or int(size) > MAX_BODY:
            self.close_connection = True  # what was sent stays unread
            raise Refused(400, "Invalid request")
        try:
            body = json.loads(self.rfile.read(int(size)))
        except ValueError:
            body = None
        if not isinstance(body, dict):
            raise Refused(400, "Invalid request")
        return body

    def _post(self) -> None:
        body, path = self._body(), urlsplit(self.path).path
        if path == "/api/session":
            code, = requests.given(body, "code")
            if not secrets.compare_digest(code.encode(), self.code.encode()):
                raise Refused(403, "Open the address that the program printed")
            return self._json({"secret": self.secret})
        self._signed()
        if path == "/api/session/link":
            target, = requests.given(body, "path")
            ticket = secrets.token_hex(16)
            self.links[ticket] = target
            return self._json({"url": f"{target}{'&' if '?' in target else '?'}ticket={ticket}"})
        if path == "/api/resume/start":
            made = requests.begin(self.room.folder, body)
            self.room.tell([made])
            return self._json({"id": made})
        if path.startswith("/api/resume/") and (done := requests.change(self.room.desk(), path.removeprefix("/api/resume/"), body)) is not None:
            if done.files or done.told:
                self.room.tell(done.files, done.window)
            return self._json(done.answer)
        raise Refused(HTTPStatus.NOT_FOUND, "Not found")


def serve(folder: Path, repo: Path, port: int, *, browser: bool) -> None:
    """Until Ctrl+C. `repo` is the repository this folder stands in, whose reviewer keeps the score."""
    own = type("Own", (Handler,), {"room": Room(folder), "repo": repo, "secret": secrets.token_hex(32), "code": secrets.token_hex(16), "links": {}})
    server = ThreadingHTTPServer(("127.0.0.1", port), own)
    server.daemon_threads = True
    address = f"http://127.0.0.1:{server.server_address[1]}/?code={own.code}"
    print(f"Your resumes: {folder.resolve()}\nOpen {address}\nCtrl+C stops it.", flush=True)
    if browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()
