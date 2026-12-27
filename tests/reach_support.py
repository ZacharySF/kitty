"""A made-up home folder with files, keys and a made-up ~/.omp, for Rika's reading of this computer."""
from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

#: Synthetic, split so that no scanner takes them for real ones.
KEY = "sk-ant-" + "api03-" + "Zx9" * 12
PRIVATE_KEY = "-----BEGIN OPENSSH " + "PRIVATE KEY-----\n" + "b3BlbnNzaC1rZXktdjEAAAAA\n" * 6 + "-----END OPENSSH " + "PRIVATE KEY-----\n"
YESTERDAY = (datetime.now(timezone.utc) - timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)


def put(path: Path, text: str | bytes, *, age: int = 0) -> Path:
    """A file, last changed `age` seconds ago."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text if isinstance(text, bytes) else text.encode())
    if age:
        os.utime(path, (path.stat().st_mtime - age,) * 2)
    return path


class Chat:
    """One made-up omp session, line by line, as omp writes it."""

    def __init__(self, home: Path, ident: str, title: str, folder: str, at: datetime = YESTERDAY):
        self.at, self.ident = at, ident
        self.path = home / ".omp/agent/sessions" / ("-" + folder.replace("/", "-")) / f"{at:%Y-%m-%dT%H-%M-%S}-000Z_{ident}.jsonl"
        self.lines: list[dict] = [{"type": "title", "v": 1, "title": title, "source": "auto", "pad": " " * 40},
                                  {"type": "session", "version": 3, "id": ident, "timestamp": self._now(), "cwd": str(home / folder), "title": title}]

    def _now(self) -> str:
        self.at += timedelta(seconds=30)
        return self.at.isoformat(timespec="milliseconds").replace("+00:00", "Z")

    def _message(self, **message) -> "Chat":
        self.lines.append({"type": "message", "id": f"{len(self.lines):08x}", "parentId": None, "timestamp": self._now(), "message": message})
        return self

    def user(self, text: str) -> "Chat":
        return self._message(role="user", attribution="user", content=[{"type": "text", "text": text}])

    def agent(self, text: str = "", *tools: tuple[str, dict, str]) -> "Chat":
        blocks = [{"type": "thinking", "thinking": "private thought"}] + ([{"type": "text", "text": text}] if text else [])
        blocks += [{"type": "toolCall", "id": "t1", "name": name, "arguments": arguments, "intent": note} for name, arguments, note in tools]
        return self._message(role="assistant", model="claude-opus", content=blocks,
                             usage={"input": 100, "output": 50, "cacheRead": 1000, "cacheWrite": 10, "cost": {"total": 0.25}})

    def output(self, text: str) -> "Chat":
        return self._message(role="toolResult", toolName="bash", content=[{"type": "text", "text": text}])

    def changed(self, path: str) -> "Chat":
        self.lines.append({"type": "change", "at": int(self.at.timestamp() * 1000), "agent": "Main", "tool": "edit", "path": path, "edit": [[1, 2]], "sum": "ab"})
        return self

    def save(self, *, sub: str = "", of: "Chat | None" = None) -> "Chat":
        path = of.path.with_suffix("") / f"{sub}.jsonl" if of else self.path
        put(path, "".join(json.dumps(line, ensure_ascii=False, separators=(",", ":")) + "\n" for line in self.lines))
        os.utime(path, (self.at.timestamp(),) * 2)
        return self


CALENDAR, CRAM, OLD = ("0199aaaa-0000-7000-8000-000000000001", "0199bbbb-0000-7000-8000-000000000002", "0199cccc-0000-7000-8000-000000000003")


def omp(home: Path) -> None:
    """Three chats: yesterday's about the calendar and in cram (with a subagent), and an old one."""
    Chat(home, CALENDAR, "Fix the month view", "projects/planner").user("The calendar shows the wrong week, fix it").agent(
        "The week began on Sunday.", ("edit", {"input": "@@:open web/month.ts\n@@:find\n0\n@@:rep\n1"}, "Starting weeks on Monday"),
        ("bash", {"command": "npm test"}, "Running the tests")).output("12 passed, zebra stripes").agent("Fixed: weeks start on Monday now.").save()
    cram = Chat(home, CRAM, "Quicker reviews", "projects/cram", YESTERDAY + timedelta(hours=2)).user("Make reviews open faster").agent(
        "I will cache the queue.", ("write", {"path": "src/queue.py", "content": "x"}, "Writing the queue")).changed(str(home / "projects/cram/src/cache.py"))
    cram.agent(f"Done. The key {KEY} was in the log.").save()
    Chat(home, "sub", "", "projects/cram", YESTERDAY + timedelta(hours=2)).user("Write a test for the queue").agent(
        "Written.", ("write", {"path": "tests/test_queue.py", "content": "x"}, "")).save(sub="Tester", of=cram)
    Chat(home, OLD, "Choose a guitar", "music", YESTERDAY - timedelta(days=40)).user("Which guitar for a beginner?").agent("A classical one.").save()
    with sqlite3.connect(home / ".omp/agent/history.db") as conn:
        conn.execute("CREATE TABLE history (id INTEGER PRIMARY KEY, prompt TEXT, created_at INTEGER, cwd TEXT, session_id TEXT, use_count INTEGER)")
        conn.executemany("INSERT INTO history(prompt, created_at, cwd, session_id) VALUES(?,?,?,?)", [
            ("The calendar shows the wrong week, fix it", int(YESTERDAY.timestamp()), str(home / "projects/planner"), CALENDAR),
            (f"use {KEY} for this", int(YESTERDAY.timestamp()) - 60, str(home / "projects/cram"), CRAM)])
    conn.close()
    put(home / ".omp/agent/config.yml", f"theme: dark\nhindsight:\n  apiToken: {KEY}\n")
    put(home / ".omp/agent/AGENTS.md", "Prefer boring code.\n")
    put(home / ".omp/agent/memories/planner/MEMORY.md", "Weeks start on Monday.\n")
    put(home / ".omp/agent/skills/school/SKILL.md", "---\nname: school\ndescription: Coursework.\n---\nBody\n")


#: Every kind of locked file, by a path below the home folder and what is in it.
LOCKED = {
    ".ssh/id_ed25519": PRIVATE_KEY, ".ssh/work": "anything", ".gnupg/private-keys-v1.d/a.key": "x", ".aws/credentials": "aws_secret = marker",
    "app/.env": "TOKEN=marker", "app/.env.local": "TOKEN=marker", "app/server.pem": "marker", "app/tls.key": "marker", "backup/id_rsa": "marker",
    ".local/share/keyrings/login.keyring": "marker", ".mozilla/firefox/a.default/prefs.js": "marker", ".config/chromium/Default/Preferences": "marker",
    "portable/profile/cookies.sqlite": "marker", "portable/profile/notes.txt": "marker", ".password-store/mail.gpg": "marker",
    ".omp/agent/agent.db": "marker", ".omp/agent/auth.json": "marker", ".claude/.credentials.json": "marker", ".claude.json": "marker",
    ".codex/auth.json": "marker", ".netrc": "marker", "app/client_secret_1.json": "marker", "app/gmail_token.json": "marker", ".config/gh/hosts.yml": "marker",
    # Only their content says what they are.
    "notes/harmless.txt": PRIVATE_KEY, "notes/session.json": '{"user": "a", "refresh_token": "marker-marker"}', "notes/jar.txt": "# Netscape HTTP Cookie File\nmarker",
}
