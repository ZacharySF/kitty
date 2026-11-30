"""Triage `provider: omp`: Claude through OMP's auth gateway, with your Claude subscription login.

`omp auth-gateway stdio` is OMP's gateway for one parent process: requests and answers are
JSON lines on its stdin/stdout, sent with the credentials any other `omp` command uses, so
kitty never sees a token. The gateway runs no Message Batches: this provider is `--now` only.

Off unless config/triage.yaml chooses it. Using a Claude subscription login outside Claude Code
is against Anthropic's terms for third-party apps; whoever turns this on accepts that risk for
their own account. `provider: anthropic` (an API key) is the supported way.

`ClaudeClient` is the slice of `anthropic.Anthropic` that triage and the Instagram story frame
reader call (`client.messages.create(**params)`), so both run unchanged on top; content blocks
(text, base64 images) are passed through as they are.
"""
from __future__ import annotations

import itertools
import json
import os
import queue
import shlex
import subprocess
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import anthropic
import httpx2

#: The command that starts the gateway; override with $KITTY_OMP (e.g. a full path).
COMMAND = shlex.split(os.environ.get("KITTY_OMP", "omp")) + ["auth-gateway", "stdio"]
TIMEOUT_SECONDS = 600


class GatewayError(RuntimeError):
    """The OMP gateway could not start or stopped answering."""


class Gateway:
    """One `omp auth-gateway stdio` child, started on first use; one request at a time."""

    def __init__(self, log_path: Path):
        self.log_path = log_path
        self._process: subprocess.Popen | None = None
        self._lines: queue.Queue[str | None] = queue.Queue()
        self._lock = threading.Lock()
        self._ids = itertools.count(1)

    def _start(self) -> None:
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._process = subprocess.Popen(
                COMMAND, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=self.log_path.open("ab"), text=True, bufsize=1)
        except OSError as exc:
            raise GatewayError(f"cannot start {shlex.join(COMMAND)}: {exc.strerror}") from None
        threading.Thread(target=self._read, daemon=True, name="omp-gateway").start()
        ready = self._next()
        if not ready.get("ready"):
            raise GatewayError(f"OMP gateway did not start (see {self.log_path})")

    def _read(self) -> None:
        for line in self._process.stdout:
            self._lines.put(line)
        self._lines.put(None)

    def _next(self) -> dict:
        try:
            line = self._lines.get(timeout=TIMEOUT_SECONDS)
        except queue.Empty:
            raise GatewayError(f"OMP gateway did not answer within {TIMEOUT_SECONDS}s") from None
        if line is None:
            raise GatewayError(f"OMP gateway exited (see {self.log_path})")
        return json.loads(line)

    def request(self, path: str, body: dict) -> tuple[int, Any]:
        with self._lock:
            if self._process is None or self._process.poll() is not None:
                self._start()
            ident = next(self._ids)
            self._process.stdin.write(json.dumps({"id": ident, "path": path, "body": body}) + "\n")
            self._process.stdin.flush()
            while True:
                answer = self._next()
                if answer.get("id") == ident:
                    return answer.get("status", 500), answer.get("body")

    def close(self) -> None:
        if self._process is not None and self._process.poll() is None:
            self._process.stdin.close()           # the gateway answers what is in flight, then exits
            try:
                self._process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self._process.kill()


_ERRORS = {400: anthropic.BadRequestError, 401: anthropic.AuthenticationError,
           403: anthropic.PermissionDeniedError, 404: anthropic.NotFoundError,
           429: anthropic.RateLimitError}


def _namespace(value: Any) -> Any:
    if isinstance(value, dict):
        return SimpleNamespace(**{key: _namespace(item) for key, item in value.items()})
    if isinstance(value, list):
        return [_namespace(item) for item in value]
    return value


class _Messages:
    def __init__(self, gateway: Gateway):
        self._gateway = gateway

    def create(self, **params: Any) -> Any:
        body = dict(params)
        if "/" not in body["model"]:
            body["model"] = f"anthropic/{body['model']}"
        # The gateway rejects output_config (structured output). A forced call of a tool whose
        # input is the answer schema gives the same schema-shaped JSON.
        schema = (body.pop("output_config", None) or {}).get("format", {}).get("schema")
        if schema is None:
            return _namespace(self._send(body))
        answer = self._send({**body, "tools": [{"name": _ANSWER_TOOL, "description": "Record the answer.",
                                                "input_schema": schema}],
                             "tool_choice": {"type": "tool", "name": _ANSWER_TOOL}})
        calls = [block for block in answer.get("content", [])
                 if block.get("type") == "tool_use" and block.get("name") == _ANSWER_TOOL]
        if calls and "__parseError" not in calls[0]["input"]:
            text = json.dumps(calls[0]["input"])
        else:
            # The model can slip into tool-call markup inside nested fields; the gateway then
            # returns {"__parseError", "__rawJson"} (truncated). Ask once more for plain JSON text.
            system = body.get("system") or []
            if isinstance(system, str):                       # Messages takes text or text blocks
                system = [{"type": "text", "text": system}]
            answer = self._send({**body, "system": [*system, {"type": "text", "text":
                "Answer with only one JSON object matching this JSON Schema, and nothing else:\n"
                + json.dumps(schema)}]})
            text = _json_object("".join(block.get("text", "") for block in answer.get("content", [])
                                        if block.get("type") == "text"))
        # Back to the JSON text upstream's answer check reads.
        answer["content"] = [{"type": "text", "text": text}] if text else []
        return _namespace(answer)

    def _send(self, body: dict) -> dict:
        try:
            status, answer = self._gateway.request("/v1/messages", body)
        except GatewayError as exc:
            raise anthropic.APIConnectionError(message=str(exc), request=_REQUEST) from None
        if status >= 400:
            error = _ERRORS.get(status, anthropic.InternalServerError if status >= 500 else anthropic.APIStatusError)
            error_body = answer.get("error") if isinstance(answer, dict) else answer
            message = error_body.get("message") if isinstance(error_body, dict) else error_body
            raise error(message or f"OMP gateway answered {status}",
                        response=httpx2.Response(status, request=_REQUEST), body=answer)
        return answer

    @property
    def batches(self):
        raise anthropic.BadRequestError(
            "Message Batches need an API key; through your Claude subscription use `triage first`/`deep`",
            response=httpx2.Response(400, request=_REQUEST), body=None)


_ANSWER_TOOL = "answer"


def _json_object(text: str) -> str:
    """The JSON object in a text answer (code fences or a sentence around it dropped)."""
    start, end = text.find("{"), text.rfind("}")
    return text[start:end + 1] if 0 <= start < end else text


_REQUEST = httpx2.Request("POST", "http://omp-gateway/v1/messages")


class ClaudeClient:
    """`anthropic.Anthropic`-shaped client whose requests go through the OMP gateway."""

    def __init__(self, gateway: Gateway):
        self.messages = _Messages(gateway)


_GATEWAY: Gateway | None = None


def client(log_path: Path) -> ClaudeClient:
    """The process's one gateway (started on first request), as an Anthropic-shaped client."""
    global _GATEWAY
    if _GATEWAY is None:
        _GATEWAY = Gateway(log_path)
    return ClaudeClient(_GATEWAY)
