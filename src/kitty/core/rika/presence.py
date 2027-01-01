"""Whether Rika is at work on something the person asked for, for the cat in the bar of their desktop.

The bar watches one file, ``$XDG_RUNTIME_DIR/rika-state.json``, which is there only while she is up:

* ``{"state": "walk"}``: she works on one thing, and has for two seconds;
* ``{"state": "run"}``: two things or more are under way, or a worker agent is out;
* ``{"state": "sit"}``: she is done, and an answer, a question or a card waits that was not seen yet.

No file means no cat: nothing goes on, what waited was seen, or rika! has ended. It is written whole and renamed, and only
when the state changes, so nobody asks for it again and again. What runs by itself (reading mail, the nightly work) never
comes here: only requests, brain dumps and approved plans do, and the agents she started.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections.abc import Callable
from pathlib import Path

log = logging.getLogger(__name__)

FILE = "rika-state.json"
#: So long something takes before she shows up for it, in seconds.
AFTER = 2.0


def place(app) -> Path | None:
    """Where the state goes: only the desktop app has a window she could bring, and the demo is not his."""
    folder = os.environ.get("XDG_RUNTIME_DIR")
    return Path(folder) / FILE if folder and getattr(app, "desktop", None) is not None and not app.settings.demo else None


class Presence:
    def __init__(self, path: Path | None, *, clock: Callable[[], float] = time.monotonic):
        self._path = path
        self._clock = clock
        self._lock = threading.RLock()
        self._state = ""
        #: What is under way and what waits to be seen, each with the moment it began.
        self._work: dict[str, float] = {}
        self._waits: dict[str, float] = {}
        #: Work that stands still until the person says yes or no.
        self._paused: set[str] = set()
        #: The agents she started that are at work.
        self._out: set[str] = set()
        self._timer: threading.Timer | None = None
        self._closed = False
        self._forget()

    @property
    def state(self) -> str:
        """walk, run, sit, or nothing."""
        return self._state

    def begin(self, work: str) -> None:
        with self._lock:
            self._work[work] = self._clock()
            self.settle()

    def end(self, work: str) -> None:
        """It is done; its answer waits."""
        with self._lock:
            if self._work.pop(work, None) is not None:
                self._waits[work] = self._clock()
            self._paused.discard(work)
            self.settle()

    def ask(self, work: str) -> None:
        """It needs a yes before it goes on."""
        with self._lock:
            self._paused.add(work)
            self._waits[f"yes {work}"] = self._clock()
            self.settle()

    def answered(self, work: str) -> None:
        with self._lock:
            self._paused.discard(work)
            self._waits.pop(f"yes {work}", None)
            self.settle()

    def workers(self, statuses: dict[str, str]) -> None:
        """How the agents she started are: one that stops working has something for the person."""
        with self._lock:
            out = {ident for ident, status in statuses.items() if status == "working"}
            for ident in self._out - out:
                if ident in statuses:
                    self._waits[f"agent {ident}"] = self._clock()
            for ident in out:
                self._waits.pop(f"agent {ident}", None)
            self._out = out
            self.settle()

    def seen(self) -> None:
        """The person looks at rika!: whatever waited is in sight."""
        with self._lock:
            self._waits.clear()
            self.settle()

    def settle(self) -> None:
        """Works the state out again, and comes back by itself when something gets old enough to count."""
        with self._lock:
            if self._closed:
                return
            now = self._clock()
            work = [since for ident, since in self._work.items() if ident not in self._paused]
            up, moves = self._state != "", self._state in ("walk", "run")
            # While she is on her way what comes on top counts at once.
            busy = sum(moves or now - since >= AFTER for since in work)
            if busy or self._out:
                state = "run" if busy > 1 or self._out else "walk"
            else:
                state = "sit" if any(up or now - since >= AFTER for since in self._waits.values()) else ""
            if state != self._state:
                self._state = state
                self._write()
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None
            young = [since for since in (*work, *self._waits.values()) if now - since < AFTER]
            if young and self._path is not None:
                self._timer = threading.Timer(max(0.01, min(young) + AFTER - now), self.settle)
                self._timer.daemon = True
                self._timer.start()

    def close(self) -> None:
        with self._lock:
            self._closed = True
            if self._timer is not None:
                self._timer.cancel()
            self._forget()

    def _forget(self) -> None:
        if self._path is not None:
            self._path.unlink(missing_ok=True)

    def _write(self) -> None:
        if self._path is None:
            return
        try:
            if not self._state:
                return self._forget()
            fresh = self._path.with_suffix(".new")
            fresh.write_text(json.dumps({"state": self._state}) + "\n", encoding="utf-8")
            fresh.replace(self._path)
        except OSError:  # the bar goes without her
            log.exception("Rika's state could not be written")
