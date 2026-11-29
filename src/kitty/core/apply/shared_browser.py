"""Filling forms in your own running browser (config/apply.yaml `browser: {mode: shared}`).

A browser allows one WebDriver BiDi session at a time. foxpaw's broker
(github.com/nunera/foxpaw) holds it and gives every client a session of its own: each kitty
process, and an agent's browser tool, side by side. `foxpaw ensure --json` starts the broker
when it isn't running and prints where it listens; its token goes in an Authorization header,
never in a URL. A request held by one client's network intercept goes only to that client, and
a client that leaves gets its held requests failed, never sent, so each fill's submit guard
stays its own.

Pages here run in your profile, with your cookies: the dedicated Firefox (the default) keeps
kitty's fills apart from it. Each fill opens in a window of its own (bidi.open_tab(window=True)).
"""
from __future__ import annotations

import json
import os
import shlex
import shutil
import subprocess
import time
from dataclasses import dataclass

from kitty.config import Config
from kitty.core.apply.bidi import Bidi, BidiError
from kitty.core.apply.browser import BrowserError, is_listening


@dataclass(frozen=True)
class SharedBrowser:
    port: int
    foxpaw: tuple[str, ...]


def from_config(config: Config) -> SharedBrowser | None:
    """The shared browser config/apply.yaml asks for, or None for kitty's dedicated Firefox."""
    browser = config.apply.browser
    if browser.mode != "shared":
        return None
    return SharedBrowser(browser.port, tuple(shlex.split(browser.foxpaw)))


#: Shared mode reconnects by itself; kitty never kills or restarts a browser it didn't start.
RESTART_REFUSED = ("kitty never restarts your own browser (config/apply.yaml browser.mode is shared); "
                   "prepare the job again and it reconnects.")


def connect(shared: SharedBrowser) -> Bidi:
    """A session of this process's own to your browser, through the broker."""
    if not is_listening(shared.port):
        raise BrowserError(f"Your browser is not accepting remote control on port {shared.port}: start it "
                           f"with --remote-debugging-port={shared.port} (config/apply.yaml browser.port).")
    program = list(shared.foxpaw)
    if not program or shutil.which(program[0]) is None:
        raise BrowserError("Shared-browser mode reaches your browser through foxpaw's broker: install foxpaw "
                           "(github.com/nunera/foxpaw) or set browser.foxpaw in config/apply.yaml.")
    env = {**os.environ, "FIREFOX_BIDI_URL": f"ws://127.0.0.1:{shared.port}/session"}

    def session() -> Bidi:
        result = subprocess.run([*program, "ensure", "--json"], env=env, capture_output=True, text=True,
                                timeout=30, check=False)
        if result.returncode != 0:
            raise BrowserError(result.stderr.strip() or f"`foxpaw ensure` failed ({result.returncode})")
        endpoint = json.loads(result.stdout)
        token = endpoint.get("authorization")
        return Bidi(endpoint["url"], headers={"Authorization": token} if token else None)

    try:
        bidi = session()
    except BidiError:                   # an idle broker can close just as we connect: once more
        time.sleep(0.5)
        bidi = session()
    bidi.own_windows = True
    return bidi


def automation_hidden(bidi: Bidi) -> bool:
    """True when pages see navigator.webdriver === false (a shared browser is never switched).
    Checked in a blank background tab of kitty's own: the owner's tabs, and tabs another
    agent's broker session holds, are never touched."""
    context = bidi.command("browsingContext.create", {"type": "tab", "background": True})["context"]
    try:
        reply = bidi.command("script.evaluate", {"expression": "navigator.webdriver",
                                                 "target": {"context": context}, "awaitPromise": False})
    finally:
        bidi.command("browsingContext.close", {"context": context})
    return reply.get("result", {}).get("value") is False
