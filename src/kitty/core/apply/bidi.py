"""A small WebDriver BiDi client: how kitty talks to its Firefox window.

WebDriver BiDi is the W3C remote-control protocol built into Firefox: JSON
commands and replies over a WebSocket on a local port. This module has only
what the form filler needs: open or reload a tab, go to a URL, list its frames,
run a JavaScript function, type, press a key, click one element, and attach a file.

Page scripts run in a private "sandbox" realm, the same isolation browser
extensions get: they see and change the page's DOM, but the page cannot see
them or anything they keep in their globals. So the filler does not stamp
attributes on the page's elements; it remembers them in the sandbox instead.

Ending a session (close()) leaves Firefox, its window and every tab open. That
is the point: I review each filled tab and click submit myself, later. A failed
close raises and retains this controller's connection for a possible retry:
disconnecting alone would leave Firefox's direct BiDi session orphaned.

Events are not dropped: a reader thread routes replies by command id and hands
events to registered handlers, and it answers every request Firefox holds for
a network intercept at once, never deferred.

Input is the submit-proof layer's choke point (kitty.core.apply.guard): this is
the only module that sends `input.performActions`. Every click, typed text and
key press declares an intent and is inspected first (L0). A tab the filler is
working in is armed (`Tab.arm`) for the whole fill: an in-page veto in the
sandbox (L1) cancels anything that could submit without the one-shot token the
inspection set, and every sandbox script kitty runs there renews its lease; a
network intercept scoped to the tab (L2) holds each of its requests until the
reader answers it with `guard.policy()` for the tab's ATS family. A failed
request stops the fill (`guard.SubmitBlockedNetwork`) unless the policy identifies
a nonfatal reporting discard. `Tab.release` disarms both before the tab is handed
to me; kitty never acts in a released tab again.
Request events are used for that one decision only: kitty keeps method, path
(no query), rule id and verdict, never headers, cookies or bodies.
"""

from __future__ import annotations

import itertools
import json
import logging
import math
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from websockets.exceptions import WebSocketException
from websockets.sync.client import ClientConnection, connect

from kitty.core.apply.credentials import redact
from kitty.core.apply.guard import (
    CLICK_INTENTS, FAIL, FIELD, GUARD_JS, HEARTBEAT_SECONDS, INSPECT_CLICK_JS, INSPECT_KEYS_JS, KEY_INTENTS,
    KEYS, LEASE_MS, LIST_COMMIT, MAILBOX, NETWORK_INTENTS, NETWORK_TOKEN_SECONDS, OWNER_TOOK_OVER, PRELOAD_JS,
    AllowlistMode, Decision, Profile, Request, SubmitBlockedNetwork, Token, UnsafeAction, allowlist_mode,
    network_note, origin_of, policy, untypeable, veto_cause,
)

# Wire-level DEBUG output includes script arguments (and therefore passwords).
# An unregistered, disabled logger cannot inherit application/root debug handlers.
_TRANSPORT_LOGGER = logging.Logger("kitty.bidi.transport")
_TRANSPORT_LOGGER.disabled = True

#: Name of the private script realm the filler's JavaScript runs in.
SANDBOX = "kitty"

#: Pointer and keyboard ids for input actions (any stable names work).
_MOUSE = "kitty-mouse"
_KEYBOARD = "kitty-keyboard"


class BidiError(RuntimeError):
    """Firefox refused a command, a page script threw, or the connection broke."""


class TabClosed(BidiError):
    """The tab (browsing context) a command named no longer exists."""


class ConnectionLost(BidiError):
    """The WebSocket to Firefox broke: Firefox quit or the connection was dropped."""


class SessionBusy(BidiError):
    """Firefox already has a remote-control session; it allows only one at a time.

    Firefox keeps a direct BiDi session until someone sends session.end:
    closing the connection does not end it. Reconnection endpoints exist only
    for HTTP-upgraded sessions, not the direct sessions this client creates.
    """


class SessionEndError(BidiError):
    """Cleanup was not confirmed; retain the owner and its recovery metadata."""

    def __init__(self, url: str, session_id: str, detail: str, *, acknowledged: bool) -> None:
        self.url = url
        self.session_id = session_id
        self.end_acknowledged = acknowledged
        super().__init__(
            f"Firefox did not confirm cleanup of this controller's session "
            f"{session_id} at {url}: {detail}. The owning connection was not "
            "discarded; retry close() on this controller if it is still connected. "
            "Firefox cannot reattach a disconnected direct BiDi session. Preserve "
            "open forms before manually restarting Firefox; no restart was attempted."
        )



#: A handler gets an event's `params`. It runs on the event reader thread, so it
#: must return quickly and must not call `Bidi.command` (that would wait for a
#: reply only the same thread can read).
EventHandler = Callable[[dict], None]

#: Decides a request Firefox holds at `network.beforeRequestSent`: returns
#: "continue" or "fail" (anything else, or an exception, fails the request).
RequestDecider = Callable[[dict], str]

_BLOCKED_BEFORE_SENT = "network.beforeRequestSent"
# Other intercept phases kitty never registers; if one is ever blocked it is
# still answered at once, in the direction that sends nothing.
_BLOCKED_OTHER = {
    "network.responseStarted": ("network.failRequest", {}),
    "network.authRequired": ("network.continueWithAuth", {"action": "cancel"}),
}


class _Waiter:
    """One command's slot for its reply (or for the reason the connection broke)."""

    __slots__ = ("done", "lost", "message")

    def __init__(self) -> None:
        self.done = threading.Event()
        self.message: dict | None = None
        self.lost: str | None = None


#: Network decisions a tab keeps (newest last); blocked and observed ones too.
_DECISIONS_KEPT = 200


class _TabGuard:
    """One application tab's submit guard: its in-page veto (L1), its network tripwire (L2).

    Veto entries are what the in-page log held (event kind, trusted, whether a kitty
    token was live, the reason and a target descriptor): never labels or values.
    Network decisions are method, path (no query), rule id and verdict
    (guard.Decision): never headers, cookies, bodies or query values.
    """

    __slots__ = ("allowlist", "armed", "arming", "blocked", "decisions", "entries", "family", "intercept",
                 "network", "observed", "owner_at", "preload", "reported", "review", "stop", "subscription",
                 "thread", "tokens", "failure")

    def __init__(self, family: str | Profile = "custom", allowlist: AllowlistMode = "enforce") -> None:
        self.armed = False
        self.entries: list[dict] = []
        self.reported = 0                   # entries already returned by Tab.new_vetoes()
        self.owner_at: float | None = None  # wall time of the owner's last key press here (L1)
        self.preload: str | None = None
        self.stop = threading.Event()
        self.thread: threading.Thread | None = None
        self.family = family                # the policy profile (urls.detect_ats name or a Profile)
        self.allowlist = allowlist
        self.review = False                 # the page snapshot's review state (Workday: no non-GET)
        # The intercept id stays after release: a request held just before its
        # removal is still decided by this tab's policy (and recorded).
        self.intercept: str | None = None
        self.subscription: str | None = None
        self.arming = False                 # the intercept is being added; its id is not known yet
        self.network = "none"               # L2 in Firefox: none (never added) | armed | released
        self.tokens: list[list] = []        # [guard.Token, expiry: monotonic, inf while its action runs]
        self.decisions: list[Decision] = []  # every non-GET and every failed request
        self.blocked: list[Decision] = []
        self.failure: Decision | None = None  # first fatal denial; survives bounded log eviction
        self.observed: list[Decision] = []  # unlisted non-GETs an observe-only allowlist let through

    def note(self, decision: Decision, *, logged: bool) -> None:
        """Keep one decision (the caller holds the Bidi lock)."""
        kept = [self.decisions] if logged else []
        if decision.verdict == FAIL:
            kept.append(self.blocked)
            if decision.stop_fill and self.failure is None:
                self.failure = decision
        elif decision.observed:
            kept.append(self.observed)
        for log in kept:
            log.append(decision)
            del log[:-_DECISIONS_KEPT]


class Bidi:
    """One WebDriver BiDi session with a running Firefox.

    A reader thread owns the WebSocket's receiving side: it routes each reply
    to the command waiting for its id and hands each event to the handlers
    registered with `on()`. A request Firefox holds for an intercept is answered
    by that thread at once, never deferred: when a session ends Firefox sends
    every request still held, so a decision that waited could become a send.
    """

    def __init__(self, url: str, headers: dict[str, str] | None = None) -> None:
        """`headers` go on every WebSocket handshake; foxpaw's broker takes its token as
        `Authorization: Bearer`, which keeps it out of URLs (and so out of error messages)."""
        self.url = url
        self._headers = headers
        #: True on a session to your own browser (shared mode): each fill has a window of its
        #: own there (`open_tab(window=True)`), and a tab alone in its window is never activated.
        self.own_windows = False
        self._session_ended = False
        self._session_end_acknowledged = False
        self._secrets: tuple[str, ...] = ()
        self._lock = threading.Lock()
        self._answered = threading.Condition(self._lock)
        self._waiters: dict[int, _Waiter] = {}
        self._answers: set[int] = set()     # continue/fail commands awaiting Firefox's reply
        self._deciding = 0                  # blocked requests the reader is deciding now
        self._handlers: dict[str, tuple[EventHandler, ...]] = {}
        self._decider: RequestDecider | None = None
        self._lost: str | None = None
        self._guards: dict[str, _TabGuard] = {}    # application tabs by top-level context
        self._tabs: frozenset[str] | None = None   # top-level contexts at the last full tree read
        try:
            # legacy=True: a plain connection object, closed in close() (the session
            # spans many calls, so a `with` block does not fit)
            self._ws: ClientConnection = connect(
                url, max_size=None, open_timeout=5, legacy=True, logger=_TRANSPORT_LOGGER,
                additional_headers=self._headers,
            )
        except (OSError, WebSocketException) as exc:
            raise BidiError(f"cannot reach Firefox at {url}: {exc}") from exc
        self._ids = itertools.count(1)
        self._reader = threading.Thread(target=self._read, name="kitty-bidi-reader", daemon=True)
        self._reader.start()
        try:
            # "ignore": a dialog a page opens stays up for me instead of being dismissed.
            session = self.command("session.new", {"capabilities": {"alwaysMatch": {
                "unhandledPromptBehavior": {"default": "ignore"},
            }}})
            self.session_id: str = session["sessionId"]
        except BidiError as exc:
            self._ws.close()
            if "Maximum number of active sessions" in str(exc):
                raise SessionBusy("Firefox already has a remote-control session "
                                  "(it allows one at a time)") from exc
            raise BidiError(f"Firefox would not start a remote-control session ({exc})") from exc

    def protect_secrets(self, *values: str) -> None:
        """Keep credentials local to this session's diagnostic redactor."""
        self._secrets = tuple(dict.fromkeys((*self._secrets, *values)))

    def inherit_secrets(self, other: Bidi) -> None:
        """Keep redacting what a replaced (lost) session was protecting."""
        self.protect_secrets(*other._secrets)

    def redact(self, text: str) -> str:
        """Sanitize page/transport diagnostics before displaying or persisting them."""
        return redact(text, self._secrets)

    @property
    def session_end_acknowledged(self) -> bool:
        """Whether this controller received session.end's reply, before teardown."""
        return self._session_end_acknowledged

    @property
    def session_ended(self) -> bool:
        """Whether Firefox confirmed release, not merely receipt of session.end."""
        return self._session_ended

    @property
    def connected(self) -> bool:
        """Whether the WebSocket to Firefox still works (False once it broke or was closed)."""
        with self._lock:
            return self._lost is None

    @property
    def known_tabs(self) -> frozenset[str] | None:
        """The tabs (top-level contexts) Firefox had at the last full tree read; None before one."""
        with self._lock:
            return self._tabs

    @property
    def port(self) -> int | None:
        """The local remote-control port this session connected to."""
        return urlsplit(self.url).port

    # ------------------------------------------------------------ submit guard

    def _guard(self, tab: str) -> _TabGuard | None:
        with self._lock:
            return self._guards.get(tab)

    def _armed(self, tab: str) -> bool:
        """Whether input goes to an armed application tab; never to a released one.

        Raises once L2 failed a potentially state-changing request in the tab.
        """
        guard = self._guard(tab)
        if guard is None:
            return False            # not an application tab (the mail tab, a test's own tab)
        if not guard.armed:
            raise UnsafeAction("kitty released this tab to you and no longer acts in it")
        self._check_network(tab)
        return True

    def _check_network(self, tab: str) -> None:
        """Raise SubmitBlockedNetwork for a fatal denial in this armed tab."""
        guard = self._guard(tab)
        if guard is None or not guard.armed:
            return
        with self._lock:
            blocked = guard.failure
        if blocked is not None:
            raise SubmitBlockedNetwork(network_note(blocked))

    def _lease(self, tab: str) -> int:
        """The lease every sandbox script in this tab renews (0: not armed)."""
        guard = self._guard(tab)
        return LEASE_MS if guard is not None and guard.armed else 0

    def _record_vetoes(self, tab: str, entries: list[dict], owner_at: float | None = None) -> None:
        guard = self._guard(tab)
        if guard is not None and (entries or owner_at):
            with self._lock:
                guard.entries.extend(entries)
                if owner_at:
                    guard.owner_at = max(guard.owner_at or 0.0, owner_at / 1000)

    def _grant(self, tab: str, intent: str, url: str) -> list | None:
        """A network token for one kitty action in an armed tab (live until `_expire`)."""
        guard = self._guard(tab)
        if guard is None or not guard.armed or intent not in NETWORK_INTENTS:
            return None
        entry = [Token(intent, origin_of(url)), math.inf]
        with self._lock:
            guard.tokens.append(entry)
        return entry

    def _expire(self, entry: list | None) -> None:
        """The action is done: its token lives on only for the requests it may still cause."""
        if entry is not None:
            with self._lock:
                entry[1] = time.monotonic() + NETWORK_TOKEN_SECONDS

    def _network_guard(self, params: dict) -> _TabGuard | None:
        """The armed tab whose intercept holds this request (None: not one of kitty's fills)."""
        intercepts = params.get("intercepts") or ()
        with self._lock:
            guards = list(self._guards.values())
        for guard in guards:
            if guard.intercept is not None and guard.intercept in intercepts:
                return guard
        known = {guard.intercept for guard in guards}
        arming = [guard for guard in guards if guard.arming]
        if len(arming) == 1 and any(intercept not in known for intercept in intercepts):
            return arming[0]        # the intercept being added: its id has not arrived yet
        return None

    def _decide_network(self, guard: _TabGuard, params: dict) -> str:
        """L2: decide one held request of an armed tab by its family's policy, now.

        Reads only method, URL, navigation and context; keeps only the decision.
        Any error fails the request and is kept as a failure (the fill stops).
        """
        request = params.get("request") or {}
        try:
            parsed = Request.from_event(params)
            now = time.monotonic()
            with self._lock:
                guard.tokens = [entry for entry in guard.tokens if entry[1] > now]
                tokens = tuple(entry[0] for entry in guard.tokens)
                family, review, allowlist = guard.family, guard.review, guard.allowlist
            decision = policy(parsed, family, tokens, review=review, allowlist=allowlist)
            logged = parsed.method not in ("GET", "HEAD", "OPTIONS")
        except Exception:  # noqa: BLE001 - a broken decision fails closed
            decision = Decision(FAIL, "policy_error", str(request.get("method") or "?").upper()[:16], "?")
            logged = True
        with self._lock:
            guard.note(decision, logged=logged)
        return decision.verdict

    # ------------------------------------------------------------ events

    def on(self, method: str, handler: EventHandler) -> Callable[[], None]:
        """Call `handler(params)` for every `method` event; returns its remover.

        Firefox sends only events the session subscribed to (`session.subscribe`).
        A handler that raises is skipped for that event; the reader carries on.
        """
        with self._lock:
            self._handlers[method] = (*self._handlers.get(method, ()), handler)

        def remove() -> None:
            with self._lock:
                rest = tuple(h for h in self._handlers.get(method, ()) if h is not handler)
                if rest:
                    self._handlers[method] = rest
                else:
                    self._handlers.pop(method, None)
        return remove

    def set_request_decider(self, decider: RequestDecider | None) -> None:
        """Who answers requests held at `network.beforeRequestSent` (None: fail them all)."""
        with self._lock:
            self._decider = decider

    @property
    def unanswered_requests(self) -> int:
        """Held requests being decided now or whose answer Firefox has not confirmed."""
        with self._lock:
            return self._deciding + len(self._answers)

    def wait_answered(self, timeout: float) -> bool:
        """Wait until every held request is answered and confirmed (True), or time out."""
        with self._answered:
            return self._answered.wait_for(
                lambda: self._deciding == 0 and not self._answers, timeout)

    def _read(self) -> None:
        """The reader thread: route replies by id, dispatch events, answer held requests."""
        reason = "the event reader stopped"
        try:
            while True:
                try:
                    message = json.loads(self._ws.recv())
                except ValueError:
                    continue
                if not isinstance(message, dict):
                    continue
                if message.get("type") == "event":
                    self._dispatch(message)
                    continue
                message_id = message.get("id")
                with self._lock:
                    if message_id in self._answers:
                        self._answers.discard(message_id)
                        self._answered.notify_all()
                        continue
                    waiter = self._waiters.pop(message_id, None)
                if waiter is not None:       # late replies to timed-out commands are dropped
                    waiter.message = message
                    waiter.done.set()
        except (OSError, WebSocketException) as exc:
            reason = str(exc) or type(exc).__name__
        except Exception as exc:  # noqa: BLE001 - never leave a command waiting forever
            reason = f"the event reader stopped: {type(exc).__name__}"
        finally:
            with self._lock:
                self._lost = reason
                waiters = list(self._waiters.values())
                self._waiters.clear()
                self._answers.clear()
                self._answered.notify_all()
            for waiter in waiters:
                waiter.lost = reason
                waiter.done.set()

    def _dispatch(self, message: dict) -> None:
        method = message.get("method")
        params = message.get("params") or {}
        if params.get("isBlocked") and (method == _BLOCKED_BEFORE_SENT or method in _BLOCKED_OTHER):
            self._answer(method, params)
        with self._lock:
            handlers = self._handlers.get(method, ())
        for handler in handlers:
            try:
                handler(params)
            except Exception:  # noqa: BLE001, S112 - one handler must not stop the reader
                continue

    def _answer(self, method: str, params: dict) -> None:
        """Answer one held request now. Headers, cookies and bodies are not kept.

        A request an armed tab's intercept holds is decided by that tab's policy
        (L2); any other by the decider (`set_request_decider`), else it fails.
        """
        request_id = (params.get("request") or {}).get("request")
        with self._lock:
            self._deciding += 1
            decider = self._decider
        try:
            if method == _BLOCKED_BEFORE_SENT:
                verdict = "fail"
                guard = self._network_guard(params)
                if guard is not None:
                    verdict = self._decide_network(guard, params)
                elif decider is not None:
                    try:
                        verdict = decider(params)
                    except Exception:  # noqa: BLE001 - a broken decision fails closed
                        verdict = "fail"
                command, extra = (("network.continueRequest", {}) if verdict == "continue"
                                  else ("network.failRequest", {}))
            else:
                command, extra = _BLOCKED_OTHER[method]
        finally:
            with self._lock:
                self._deciding -= 1
                answer_id = next(self._ids)
                self._answers.add(answer_id)
        try:
            self._ws.send(json.dumps({"id": answer_id, "method": command,
                                      "params": {"request": request_id, **extra}}))
        except (OSError, WebSocketException):
            with self._lock:
                self._answers.discard(answer_id)
                self._answered.notify_all()

    # ------------------------------------------------------------ commands

    def command(self, method: str, params: dict[str, Any], *, timeout: float = 30.0) -> dict:
        """Send one command and wait for its reply (events go to their handlers)."""
        if threading.current_thread() is self._reader:
            raise BidiError(f"{method}: an event handler cannot wait for a Firefox reply "
                            "(it runs on the event reader)")
        waiter = _Waiter()
        with self._lock:
            lost = self._lost
            if lost is None:
                command_id = next(self._ids)
                self._waiters[command_id] = waiter
        if lost is not None:
            raise ConnectionLost(self.redact(f"lost the connection to Firefox during {method}: {lost}"))
        try:
            self._ws.send(json.dumps({"id": command_id, "method": method, "params": params}))
        except (OSError, WebSocketException) as exc:
            with self._lock:
                self._waiters.pop(command_id, None)
            raise ConnectionLost(self.redact(
                f"lost the connection to Firefox during {method}: {exc}"
            )) from None
        if not waiter.done.wait(max(0.0, timeout)):
            with self._lock:
                self._waiters.pop(command_id, None)
            if not waiter.done.is_set():
                raise BidiError(f"{method} timed out after {timeout:.0f}s")
        if waiter.lost is not None:
            raise ConnectionLost(self.redact(
                f"lost the connection to Firefox during {method}: {waiter.lost}"
            ))
        result = self._result(method, waiter.message or {})
        if method == "browsingContext.getTree" and "root" not in params:
            # What a lost connection leaves behind is judged by the tabs seen last.
            tabs = frozenset(node.get("context") for node in result.get("contexts") or ())
            with self._lock:
                self._tabs = tabs
        return result

    def _result(self, method: str, message: dict) -> dict:
        if message.get("type") == "error":
            error_class = TabClosed if message.get("error") == "no such frame" else BidiError
            raise error_class(self.redact(
                f"{method}: {message.get('error')}: {message.get('message')}"
            ))
        return message.get("result", {})

    def _exchange(self, ws: ClientConnection, method: str, params: dict[str, Any],
                  *, timeout: float) -> dict:
        """One command on a connection without a reader (the sessionless status probe)."""
        command_id = next(self._ids)
        try:
            ws.send(json.dumps({"id": command_id, "method": method, "params": params}))
            deadline = time.monotonic() + timeout
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise BidiError(f"{method} timed out after {timeout:.0f}s")
                try:
                    message = json.loads(ws.recv(timeout=remaining))
                except TimeoutError:
                    raise BidiError(f"{method} timed out after {timeout:.0f}s") from None
                if message.get("id") == command_id:
                    return self._result(method, message)
        except (OSError, WebSocketException) as exc:
            raise ConnectionLost(self.redact(
                f"lost the connection to Firefox during {method}: {exc}"
            )) from None

    def close(self) -> None:
        """Release remote control without closing tabs; raise if cleanup is unconfirmed.

        Firefox replies before deleting its session, so a successful reply alone
        is insufficient. The sessionless status probe never creates or ends a
        session. If another controller acquires one meanwhile, cleanup remains
        conservatively unconfirmed; that controller is never disturbed.

        session.end is sent only after every held request is answered: Firefox
        sends whatever is still held when a session ends.
        """
        if self._session_ended:
            return
        try:
            if not self.wait_answered(5):
                raise BidiError("a held request is still waiting for kitty's answer; "
                                "ending the session now would send it")
            if self._session_end_acknowledged:
                try:
                    self.command("session.end", {}, timeout=5)
                except ConnectionLost:
                    # A previous end reply was received, but its status probe
                    # failed. Recheck release even if the owner socket is now gone.
                    pass
            else:
                self.command("session.end", {}, timeout=5)
                self._session_end_acknowledged = True
            with connect(
                self.url, max_size=None, open_timeout=5, legacy=True, additional_headers=self._headers,
                logger=_TRANSPORT_LOGGER,
            ) as probe:
                status = self._exchange(probe, "session.status", {}, timeout=5)
            if not status.get("ready"):
                raise BidiError(
                    "Firefox still reports an active session (this session or "
                    "a newly connected controller)"
                )
        except (BidiError, OSError, WebSocketException) as exc:
            # Do not manufacture an orphan by discarding our only attached socket.
            raise SessionEndError(
                self.url, self.session_id, self.redact(str(exc)),
                acknowledged=self._session_end_acknowledged,
            ) from exc
        self._session_ended = True
        with self._lock:
            self._handlers.clear()
            self._decider = None
        self._ws.close()


def open_session(port: int) -> Bidi:
    """A session with the Firefox listening on this local port."""
    return Bidi(f"ws://127.0.0.1:{port}/session")


# ------------------------------------------------------------------ frames


@dataclass(frozen=True)
class Frame:
    """One document: a tab's top page or an iframe inside it."""

    bidi: Bidi
    context: str        # BiDi browsing-context id
    url: str
    tab: str = ""       # the top-level tab's context ("" when this frame is a tab's top page)

    @property
    def _top(self) -> str:
        return self.tab or self.context

    def call(self, function: str, *args: Any, timeout: float = 30.0, page_realm: bool = False) -> Any:
        """Run a JavaScript function with JSON-able arguments and return its JSON-able result.

        The function may be async. It runs in the private sandbox unless
        `page_realm` is set (tests use that to read the page's own globals).
        """
        wrapper = (
            "async (argsJson) => JSON.stringify("
            f"(await ({function})(...JSON.parse(argsJson))) ?? null)"
        )
        result = self._call_function(wrapper, json.dumps(list(args)), timeout, page_realm)
        return json.loads(result.get("value", "null"))

    def node(self, function: str, *args: Any) -> str | None:
        """Run a JavaScript function that returns an element; return its BiDi reference.

        The reference (a "sharedId") is what clicks and file uploads target.
        """
        wrapper = f"(argsJson) => ({function})(...JSON.parse(argsJson))"
        result = self._call_function(wrapper, json.dumps(list(args)), 30.0, False)
        return result.get("sharedId") if result.get("type") == "node" else None

    def _renewing(self, declaration: str) -> str:
        """Every sandbox script in an armed tab renews the in-page veto's lease first."""
        lease = self.bidi._lease(self._top)
        if not lease:
            return declaration
        return f"(...args) => {{ globalThis.kittyGuard?.renew({lease}); return ({declaration})(...args); }}"

    def _call_function(self, declaration: str, args_json: str, timeout: float,
                       page_realm: bool) -> dict:
        target: dict[str, Any] = {"context": self.context}
        if not page_realm:
            target["sandbox"] = SANDBOX
            declaration = self._renewing(declaration)
        reply = self.bidi.command("script.callFunction", {
            "functionDeclaration": declaration,
            "arguments": [{"type": "string", "value": args_json}],
            "target": target,
            "awaitPromise": True,
            "resultOwnership": "none",
        }, timeout=timeout + 5)
        if reply.get("type") == "exception":
            details = reply.get("exceptionDetails", {})
            raise BidiError(self.bidi.redact(
                f"page script failed: {details.get('text', 'unknown error')}"
            )) from None
        return reply.get("result", {})

    def install_guard(self) -> None:
        """Install (or re-arm) the in-page veto in this document; idempotent."""
        self.call(GUARD_JS, LEASE_MS)

    def _inspect(self, declaration: str, shared_id: str, intent: str, *extra: bool, what: str) -> bool:
        """L0: inspect one element for an intent in a single round trip; True if the tab is armed.

        In an armed tab the inspection also sets the one-shot token; a frame that
        lacks the veto (it existed before arming and missed the install) gets it first.
        """
        armed = self.bidi._armed(self._top)
        for _ in range(2):
            reply = self.bidi.command("script.callFunction", {
                "functionDeclaration": self._renewing(declaration),
                "arguments": [{"sharedId": shared_id}, {"type": "string", "value": intent},
                              {"type": "boolean", "value": armed},
                              *({"type": "boolean", "value": value} for value in extra)],
                "target": {"context": self.context, "sandbox": SANDBOX},
                "awaitPromise": True,
                "resultOwnership": "none",
            })
            if reply.get("type") == "exception":
                details = reply.get("exceptionDetails", {})
                raise BidiError(self.bidi.redact(
                    f"Cannot {what}: {details.get('text', 'viewport inspection failed')}"
                ))
            verdict = json.loads((reply.get("result") or {}).get("value") or "{}")
            if verdict.get("refused"):
                raise UnsafeAction(f"refusing to {what}: {verdict['refused']}")
            if not armed or verdict.get("guard"):
                return armed
            self.install_guard()
        raise UnsafeAction(f"refusing to {what}: the submit guard is not installed in this frame")

    def _settle(self, what: str, *, quietly: bool = False) -> None:
        """Clear the action's token or key binding; raise if the veto blocked what it caused."""
        try:
            settled = self.call("() => globalThis.kittyGuard?.settle() ?? null")
        except ConnectionLost:
            raise
        except BidiError:
            return                  # the action navigated or closed the frame: its token went with it
        if not settled:
            return
        log = settled.get("log") or []
        self.bidi._record_vetoes(self._top, log, settled.get("ownerAt"))
        if not quietly and (settled.get("vetoed") or any(entry.get("token") for entry in log)):
            raise UnsafeAction(f"the submit guard blocked this {what}: the page moved the focus "
                               "or put another control in its way")

    def _perform(self, actions: dict, armed: bool, what: str, *, timeout: float = 30.0) -> None:
        try:
            self.bidi.command("input.performActions", {"context": self.context, "actions": [actions]},
                              timeout=timeout)
            self.bidi.command("input.releaseActions", {"context": self.context})
        except BidiError:
            if armed:
                self._settle(what, quietly=True)
            raise
        if armed:
            self._settle(what)
            self.bidi._check_network(self._top)      # a request this action caused was failed

    @contextmanager
    def granting(self, intent: str) -> Iterator[None]:
        """A same-origin network token for one kitty action in this frame (N3 §4.2).

        While the block runs, and guard.NETWORK_TOKEN_SECONDS after it, L2 lets a
        navigation POST (CREDENTIAL, PROFILE_GATE) or an unlisted non-GET request
        to this frame's origin through, unless a deny rule matches. Clicks take
        one themselves; in-page activations (kittyActivate) are wrapped in it.
        Does nothing outside an armed tab or for an intent without an allowance.
        """
        entry = self.bidi._grant(self._top, intent, self.url)
        try:
            yield
        finally:
            self.bidi._expire(entry)

    def click(self, shared_id: str, *, intent: str) -> None:
        """A real mouse click at the centre of one element (scrolled into view first).

        `intent` (kitty.core.apply.guard) says what the click is for. The control
        it would activate must pass that intent (a FIELD click never reaches a
        submit control, link or final action), and in an armed tab the in-page
        veto lets through only a click on this element.
        """
        if intent not in CLICK_INTENTS:
            raise UnsafeAction(f"refusing a click with undeclared intent {intent!r}")
        if intent == MAILBOX and self.bidi._armed(self._top):
            raise UnsafeAction("refusing a mailbox click in an application tab")
        armed = self._inspect(INSPECT_CLICK_JS, shared_id, intent, what="click control")
        with self.granting(intent):
            self._perform({
                "type": "pointer", "id": _MOUSE, "parameters": {"pointerType": "mouse"},
                "actions": [
                    {"type": "pointerMove", "x": 0, "y": 0,
                     "origin": {"type": "element", "element": {"sharedId": shared_id}}},
                    {"type": "pointerDown", "button": 0},
                    {"type": "pointerUp", "button": 0},
                ],
            }, armed, "click")

    def type(self, text: str, *, into: str, delay_ms: int = 25) -> None:
        """Type text into the remembered text box `into`, one real key press per character.

        Refused before any key is sent: newlines, tabs, control characters and
        WebDriver special keys (so never Enter), and a box without the focus.
        In an armed tab a key that reaches anything else (focus moved while
        typing) is cancelled, and typing raises.
        """
        if reason := untypeable(text):
            raise UnsafeAction(f"refusing to type a {reason}")
        armed = self._inspect(INSPECT_KEYS_JS, into, FIELD, True, False, what="type")
        keys: list[dict[str, Any]] = []
        for char in text:
            keys += [{"type": "keyDown", "value": char}, {"type": "keyUp", "value": char},
                     {"type": "pause", "duration": delay_ms}]
        self._perform({"type": "key", "id": _KEYBOARD, "actions": keys}, armed, "typing",
                      timeout=30 + len(text) * delay_ms / 1000)

    def press(self, key: str, *, intent: str, into: str) -> None:
        """Press one allowlisted key (guard.KEYS) in the remembered control `into`.

        ArrowDown, ArrowUp and Escape open and close lists (intent FIELD). Enter
        only commits an open list's focused option (intent LIST_COMMIT: a
        combobox with aria-expanded=true whose aria-activedescendant is a shown
        option of its list, react-select's own condition), checked now and again
        by the veto at keydown. Tab and Space are never pressed.
        """
        code = KEYS.get(key)
        if code is None:
            raise UnsafeAction(f"refusing to press {key!r}: not an allowed key")
        if intent not in KEY_INTENTS or (key == "Enter") != (intent == LIST_COMMIT):
            raise UnsafeAction(f"refusing to press {key} for intent {intent!r}")
        armed = self._inspect(INSPECT_KEYS_JS, into, intent, False, key == "Enter", what=f"press {key}")
        self._perform({"type": "key", "id": _KEYBOARD, "actions": [
            {"type": "keyDown", "value": code}, {"type": "keyUp", "value": code},
        ]}, armed, f"{key} key")

    def set_files(self, shared_id: str, path: Path) -> None:
        """Attach a file to a file input (fires its input and change events)."""
        self.bidi.command("input.setFiles", {
            "context": self.context, "element": {"sharedId": shared_id}, "files": [str(path)],
        })


# ------------------------------------------------------------------ tabs


@dataclass(frozen=True)
class Tab:
    """One browser tab."""

    bidi: Bidi
    context: str

    def goto(self, url: str, *, timeout: float = 45.0) -> None:
        """Navigate and wait until the document is parsed (not for every image)."""
        self.bidi.command("browsingContext.navigate",
                          {"context": self.context, "url": url, "wait": "interactive"},
                          timeout=timeout)

    def reload(self, *, timeout: float = 45.0) -> None:
        """Normally refresh this tab in place, waiting until its new document is parsed.

        Uses Firefox's normal cache and reload behavior, including any page
        dialogs; it neither creates a replacement tab nor navigates other tabs.
        """
        self.bidi.command("browsingContext.reload",
                          {"context": self.context, "wait": "interactive"},
                          timeout=timeout)

    def frames(self) -> list[Frame]:
        """The top document first, then every iframe in it (depth first)."""
        tree = self.bidi.command("browsingContext.getTree", {"root": self.context})
        frames: list[Frame] = []

        def walk(nodes: list[dict]) -> None:
            for node in nodes:
                frames.append(Frame(self.bidi, node["context"], node.get("url", ""), self.context))
                walk(node.get("children") or [])

        walk(tree.get("contexts", []))
        return frames

    @property
    def main(self) -> Frame:
        return self.frames()[0]

    def activate(self, *, asked: bool = False) -> None:
        """Bring this tab to the front of its window (`asked`: the owner wants to see it, so always).

        On a shared browser, a tab alone in its window (a fill's own) is in front already, and
        activating would focus that window and blur other fills' pages: a dropdown that closes
        on blur then loses its pick (probe, 2026-11-23: 3 of 16 picks lost with two windows
        activating, none alone; unfocused windows took every input)."""
        if self.bidi.own_windows and not asked:
            tree = self.bidi.command("browsingContext.getTree", {"maxDepth": 0})["contexts"]
            window = next((node.get("clientWindow") for node in tree if node["context"] == self.context), None)
            if window is not None and sum(node.get("clientWindow") == window for node in tree) == 1:
                return
        self.bidi.command("browsingContext.activate", {"context": self.context})

    def close(self) -> None:
        guard = self.bidi._guard(self.context)
        if guard is not None:
            guard.armed = False
            guard.stop.set()
        self.bidi.command("browsingContext.close", {"context": self.context})

    # ------------------------------------------------------------ submit guard (L1 + L2)

    def arm(self, *, family: str | Profile, allowlist: AllowlistMode | None = None) -> None:
        """Arm the submit guard for a fill of this tab; idempotent while armed.

        L1: a preload script scoped to this tab gives every new document and
        iframe the veto before any page script runs, and every current frame gets
        it now. L2: a `network.beforeRequestSent` subscription and intercept scoped
        to this tab hold each of its requests until the reader answers it with
        `guard.policy()` for `family` (a `urls.detect_ats` name or a Profile; the
        allowlist mode defaults to `guard.allowlist_mode`). Then a heartbeat
        renews the veto's lease while the fill lasts (kitty may be busy in the
        mail tab or drafting). From now on input here must be kitty's own,
        inspected and tokened (bidi.Frame.click/type/press).
        """
        mode = allowlist or allowlist_mode(family.family if isinstance(family, Profile) else family)
        with self.bidi._lock:
            guard = self.bidi._guards.get(self.context)
            if guard is not None and guard.armed:
                guard.family, guard.allowlist = family, mode
                return
            guard = self.bidi._guards[self.context] = _TabGuard(family, mode)
            guard.armed = True
        guard.preload = self.bidi.command("script.addPreloadScript", {
            "functionDeclaration": PRELOAD_JS, "contexts": [self.context], "sandbox": SANDBOX,
        }).get("script")
        for frame in self.frames():
            try:
                frame.install_guard()
            except ConnectionLost:
                raise
            except BidiError:
                continue            # detached meanwhile; a click installs it if the frame lives on
        self._arm_network(guard)
        guard.thread = threading.Thread(target=self._heartbeat, args=(guard,),
                                        name="kitty-guard-heartbeat", daemon=True)
        guard.thread.start()

    def _arm_network(self, guard: _TabGuard) -> None:
        """L2: hold every request of this tab (no URL patterns: the decision needs the method)."""
        guard.subscription = self.bidi.command("session.subscribe", {
            "events": [_BLOCKED_BEFORE_SENT], "contexts": [self.context]}).get("subscription")
        guard.arming, guard.network = True, "armed"
        try:
            intercept = self.bidi.command("network.addIntercept", {
                "phases": ["beforeRequestSent"], "contexts": [self.context]}).get("intercept")
            with self.bidi._lock:
                guard.intercept = intercept
        finally:
            guard.arming = False

    def set_family(self, family: str | Profile, allowlist: AllowlistMode | None = None) -> None:
        """The form now lives on another ATS family (a routed redirect or Apply link)."""
        guard = self.bidi._guard(self.context)
        if guard is not None and guard.armed:
            mode = allowlist or allowlist_mode(family.family if isinstance(family, Profile) else family)
            with self.bidi._lock:
                guard.family, guard.allowlist = family, mode

    def observe_review(self, review: bool) -> None:
        """The latest page snapshot's review state (Workday fails every non-GET on Review)."""
        guard = self.bidi._guard(self.context)
        if guard is not None and guard.armed:
            with self.bidi._lock:
                guard.review = bool(review)

    def check_network(self) -> None:
        """Raise guard.SubmitBlockedNetwork for a fatal denial in this armed tab."""
        self.bidi._check_network(self.context)

    def _heartbeat(self, guard: _TabGuard) -> None:
        """Renew the lease in every frame (and install the veto where a frame lacks it)."""
        while not guard.stop.wait(HEARTBEAT_SECONDS):
            try:
                frames = self.frames()
            except (ConnectionLost, TabClosed):
                return
            except BidiError:
                continue
            for frame in frames:
                if guard.stop.is_set() or not guard.armed:
                    return
                try:
                    if frame.call("() => !!globalThis.kittyGuard") is False:
                        frame.install_guard()
                except ConnectionLost:
                    return
                except BidiError:
                    continue

    def release(self) -> list[dict]:
        """Disarm the submit guard before the tab is handed over; return the whole veto log.

        Order (N3 §7): no more kitty input here and stop the heartbeat; wait until
        every request Firefox holds is answered, then remove the intercept and its
        subscription (L2); remove the preload script, then disarm every current
        frame and read back its log (L1). Only then may the caller record the
        release and call the tab ready. Kitty never acts in a released tab again
        until a new fill arms it. A frame that cannot be reached any more lapses
        by its lease (guard.LEASE_MS); an intercept that cannot be removed (the
        connection broke) holds this tab's requests until Firefox exits.
        """
        guard = self.bidi._guard(self.context)
        if guard is None:
            return []
        with self.bidi._lock:
            armed, guard.armed = guard.armed, False
        if armed:
            guard.stop.set()
            if guard.thread is not None and guard.thread is not threading.current_thread():
                guard.thread.join(timeout=40)
            try:
                self.bidi.wait_answered(5)
                if guard.intercept is not None:
                    self.bidi.command("network.removeIntercept", {"intercept": guard.intercept})
                    guard.network = "released"
                if guard.subscription is not None:
                    self.bidi.command("session.unsubscribe", {"subscriptions": [guard.subscription]})
                    guard.subscription = None
                if guard.preload:
                    self.bidi.command("script.removePreloadScript", {"script": guard.preload})
                for frame in self.frames():
                    try:
                        state = frame.call("() => globalThis.kittyGuard?.release() ?? null")
                    except ConnectionLost:
                        raise
                    except BidiError:
                        continue
                    if state:
                        self.bidi._record_vetoes(self.context, state.get("log") or [], state.get("ownerAt"))
            except BidiError:
                pass                # tab or connection gone: nothing is left to disarm in time
        with self.bidi._lock:
            return list(guard.entries)

    def new_vetoes(self) -> list[dict]:
        """Drain every frame's veto log; return the entries not returned before."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return []
        if guard.armed:
            for frame in self.frames():
                try:
                    state = frame.call("() => globalThis.kittyGuard?.drain() ?? null")
                except ConnectionLost:
                    raise
                except BidiError:
                    continue
                if state:
                    self.bidi._record_vetoes(self.context, state.get("log") or [], state.get("ownerAt"))
        with self.bidi._lock:
            fresh = guard.entries[guard.reported:]
            guard.reported = len(guard.entries)
        return fresh

    @property
    def vetoes(self) -> list[dict]:
        """Every veto recorded since this tab was last armed."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return []
        with self.bidi._lock:
            return list(guard.entries)

    @property
    def network_blocks(self) -> list[Decision]:
        """Every request L2 failed in this tab since it was last armed."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return []
        with self.bidi._lock:
            return list(guard.blocked)

    @property
    def network_stop(self) -> Decision | None:
        """First fatal denial since arming; retained after release and log eviction."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return None
        with self.bidi._lock:
            return guard.failure

    @property
    def network_observed(self) -> list[Decision]:
        """Unlisted non-GET requests an observe-only allowlist let through (the survey's evidence)."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return []
        with self.bidi._lock:
            return list(guard.observed)

    @property
    def network_log(self) -> list[dict[str, str]]:
        """Every non-GET and every failed request: method, path (no query), rule id, decision."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return []
        with self.bidi._lock:
            return [decision.log_entry() for decision in guard.decisions]

    @property
    def network_released(self) -> bool:
        """Whether no intercept of this tab can be left in Firefox (removed, or never added)."""
        guard = self.bidi._guard(self.context)
        return guard is None or guard.network != "armed"

    def owner_active(self, within: float) -> bool:
        """Whether the owner acted in this tab while kitty held it: a click or key the
        veto blocked as his, or a key press in the last `within` seconds."""
        guard = self.bidi._guard(self.context)
        if guard is None:
            return False
        with self.bidi._lock:
            entries, owner_at = list(guard.entries), guard.owner_at
        return (veto_cause(entries) == OWNER_TOOK_OVER
                or (owner_at is not None and time.time() - owner_at < within))

    @property
    def armed(self) -> bool:
        guard = self.bidi._guard(self.context)
        return guard is not None and guard.armed


def open_tab(bidi: Bidi, *, background: bool = False, window: bool = False) -> Tab:
    """A new tab in Firefox's window: in front, unless `background` (autofill runs
    while I work in another window, so its tabs must not take the screen).

    `window`: a window of its own instead, so fills run side by side (Firefox drops dropdown
    input in background tabs, and a fill keeps its tab in front). Zen refuses BiDi window
    creation ("openWindow() not supported in Zen"), but a popup a page opens is a real window:
    a blank background tab opens one (noopener) and is closed after. The popup is the one
    whose `originalOpener` is that tab, since other fills open theirs at the same time."""
    if not window:
        reply = bidi.command("browsingContext.create", {"type": "tab", "background": background})
        return Tab(bidi, reply["context"])
    opener = bidi.command("browsingContext.create", {"type": "tab", "background": True})["context"]
    try:
        bidi.command("script.evaluate", {     # '' (not about:blank): no load the fill's navigation would abort
            "expression": "void window.open('', '_blank', 'popup,noopener')",
            "target": {"context": opener}, "awaitPromise": False, "userActivation": True})
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            for node in bidi.command("browsingContext.getTree", {"maxDepth": 0})["contexts"]:
                if node.get("originalOpener") == opener:
                    return Tab(bidi, node["context"])
            time.sleep(0.1)
        raise BidiError("the browser opened no window for this fill (are popups blocked?)")
    finally:
        bidi.command("browsingContext.close", {"context": opener})
