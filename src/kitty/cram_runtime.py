"""Cram, the study app rika! shows as Study: finding it, starting it, and reading its courses.

Cram (https://github.com/nunera/cram) is a program of the user's own, with its own data,
settings and updates. rika! shows the one that answers on its port, whichever version that
is, so an updated Cram is an updated Study. While none answers, Study starts the installed
one in the background: the user's own ``cram.service`` where there is one, else a child of
rika!, which stops with it. The page reaches it through rika-server's door (server/src/cram).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import signal
import subprocess
import threading
import time
from http.client import HTTPConnection, HTTPException
from pathlib import Path
from typing import Any

from kitty.process_runtime import LoopbackProcess

PORT = 7357
SERVICE = "cram.service"
MISSING = "Cram is not installed on this computer."
#: rika!'s own variables, provider keys and bundled libraries: none of them is Cram's to see.
_OURS = re.compile(r"^KITTY_|_API_KEY$|^LD_LIBRARY_PATH")
#: Where programs of the user's live that a desktop session's PATH may leave out.
_FOLDERS = ("~/.nix-profile/bin", "~/.local/bin", "~/.cargo/bin", "/run/current-system/sw/bin")
#: What Cram counts as a step of the day (its home/headline.ts); rest is not one.
_STEPS = frozenset(("learn", "review", "checkpoint", "mock", "consolidate", "prime", "proveIt", "onceOver"))


def _path() -> str:
    """The programs Cram and its agent are found among: PATH, then the user's usual folders."""
    folders = [folder for folder in os.environ.get("PATH", os.defpath).split(os.pathsep) if folder]
    return os.pathsep.join(dict.fromkeys((*folders, *(os.path.expanduser(folder) for folder in _FOLDERS))))


class CramRuntime(LoopbackProcess):
    label = "Cram"

    def __init__(self, *, demo: bool = False):
        named = os.environ.get("KITTY_CRAM_PORT", "")
        super().__init__(int(named) if named.isdecimal() else PORT, health="/api/version", ready_timeout=20, reuse=True)
        #: A demo holds made-up things only: it shows a Cram somebody named for it, never this computer's own.
        self.hidden = demo and not named
        door = os.environ.get("KITTY_CRAM_DOOR", "")
        #: The loopback port rika-server passes to Cram, the one its page frames.
        self.door = int(door) if door.isdecimal() and not self.hidden else None
        self._start: threading.Thread | None = None
        #: Why the last start came to nothing.
        self.problem: str | None = None

    def _get(self, path: str) -> Any:
        """One of Cram's JSON answers, or None when it gives none."""
        connection = HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request("GET", path)
            response = connection.getresponse()
            return json.loads(response.read()) if response.status == 200 else None
        except (OSError, HTTPException, ValueError):
            return None
        finally:
            connection.close()

    def available(self) -> bool:
        if self.hidden:
            return False
        answer = self._get(self.health)
        return isinstance(answer, dict) and "build" in answer

    def state(self) -> str:
        """``running``, ``starting``, ``stopped`` (``begin`` can run it) or ``missing``."""
        if self.available():
            return "running"
        if self._start is not None and self._start.is_alive():
            return "starting"
        return "stopped" if not self.hidden and (self._service() or shutil.which("cram", path=_path())) else "missing"

    @staticmethod
    def _systemctl(*words: str) -> bool:
        program = shutil.which("systemctl")
        if program is None:
            return False
        try:
            return subprocess.run([program, "--user", *words], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, timeout=20, check=False).returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            return False

    def _service(self) -> bool:
        return self._systemctl("cat", SERVICE)

    def begin(self) -> None:
        """Starts Cram without waiting for it; ``state`` and ``problem`` say what came of it."""
        if self._start is None or not self._start.is_alive():
            self.problem = None
            self._start = threading.Thread(target=self._begin, daemon=True, name="kitty-cram")
            self._start.start()

    def _begin(self) -> None:
        try:
            self.open()
        except RuntimeError as error:
            self.problem = str(error)

    def open(self) -> None:
        if self.hidden:
            raise RuntimeError("The demo shows made-up things only, so it leaves your Cram alone.")
        if not self.available() and self._service() and self._systemctl("start", SERVICE):
            deadline = time.monotonic() + self.ready_timeout
            while time.monotonic() < deadline:
                if self.available():
                    return
                time.sleep(0.1)
            raise RuntimeError(f"Your {SERVICE} started, but Cram did not answer on port {self.port}.")
        super().open()

    def prepare(self):
        path = _path()
        program = shutil.which("cram", path=path)
        if program is None:
            raise RuntimeError(MISSING)
        environment = {name: value for name, value in os.environ.items() if not _OURS.search(name)}
        return [program, "--port", str(self.port)], Path.home(), {**environment, "PATH": path}

    def _stop(self) -> None:
        child = self._child
        if child is not None and child.poll() is None and os.name != "nt":
            # Cram drains on Ctrl-C alone; the SIGTERM below would end it in the middle of a write.
            child.send_signal(signal.SIGINT)
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
        super()._stop()

    def _today(self, ident: str) -> list[str] | None:
        """The open steps of a course's plan for today; None for a plan Cram did not give, or not in the way known here."""
        plan = self._get(f"/api/courses/{ident}/plan")
        today = time.strftime("%Y-%m-%d")
        try:
            return [item["title"] for day in plan["days"] if day["day"] == today
                    for item in day["items"] if not item["done"] and item["kind"] in _STEPS]
        except (KeyError, TypeError):
            return None

    def courses(self) -> list[dict[str, Any]] | None:
        """Cram's courses, the nearest exam first, each with what today's plan still has; None while it is away.

        ``left`` counts today's open steps as Cram does and ``next`` is the first of them; both are None
        without a plan. A course a later Cram says differently is left out.
        """
        found = None if self.hidden else self._get("/api/courses")
        if not isinstance(found, list):
            return None
        now = time.time() * 1000
        rows = []
        for course in found:
            try:
                if course.get("quick"):
                    continue
                exam = course.get("examAt")
                row = {"id": course["id"], "title": course["title"], "subject": course.get("subject") or "",
                       "exam": {"label": course.get("examLabel") or "Exam", "at": exam} if exam and exam > now else None}
            except (AttributeError, KeyError, TypeError):
                continue
            steps = self._today(row["id"])
            rows.append({**row, "left": None if steps is None else len(steps), "next": steps[0] if steps else None})
        return sorted(rows, key=lambda row: row["exam"]["at"] if row["exam"] else float("inf"))
