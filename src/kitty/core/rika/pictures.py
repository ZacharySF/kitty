"""The pictures sent to Rika with a message, and how a model receives one.

The page shrinks a picture before it sends it (web/src/lib/rika/pictures.ts), so here it is only
checked and kept: owner-only files in ``data/rika-pictures``, named in the message that carries them
(``images_json``, migration 100). They are not Notes' references: Notes removes a reference no page
shows, and holds a thousand at most. A picture is there for as long as a message carries it
(:func:`sweep`). rika-server shows them (``GET /api/rika/pictures/<name>``).
"""
from __future__ import annotations

import base64
import binascii
import json
import logging
import os
import re
import secrets
import sqlite3
import time
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

#: The longest side, in pixels: more is scaled down by the models, and costs the same.
SIDE = 1568
#: Pictures in one message, and bytes in one picture.
MOST = 8
BYTES_MAX = 4 * 1024 * 1024
#: Of the pictures of earlier turns, how many go along with a new request.
EARLIER = 4
#: More input tokens than a picture of this size takes on any family OpenRouter lists, except the one
#: that counts a picture many times over (:func:`tokens`).
TOKENS = 5_000
#: How long a file may stand without its message, in seconds: one is stored before the other.
ALONE = 86_400
_NAME = re.compile(r"[0-9a-f]{32}\.(?:png|jpg)")
_KINDS = ((b"\x89PNG\r\n\x1a\n", "png"), (b"\xff\xd8\xff", "jpeg"))


class PictureError(ValueError):
    """Not a picture Rika takes; the message is safe to show."""


def tokens(model: str) -> int:
    """The most input tokens one picture takes on `model`."""
    return 40_000 if "gpt-4o-mini" in model else TOKENS


def _kind(data: bytes) -> str:
    kind = next((kind for magic, kind in _KINDS if data.startswith(magic)), None)
    if kind is None or len(data) > BYTES_MAX:
        raise PictureError(f"A picture is a PNG or JPEG of at most {BYTES_MAX // 1024 // 1024} MB")
    return kind


def content_part(data: bytes) -> dict:
    """PNG or JPEG bytes as one part of a Chat Completions message."""
    return {"type": "image_url",
            "image_url": {"url": f"data:image/{_kind(data)};base64,{base64.b64encode(data).decode('ascii')}"}}


def in_messages(messages: list[dict]) -> list[str]:
    """The address of every picture in chat messages."""
    return [part["image_url"]["url"] for message in messages if isinstance(message.get("content"), list)
            for part in message["content"] if part["type"] == "image_url"]


def check(given: Any) -> list[tuple[bytes, dict]]:
    """A message's pictures ``[{data, width, height, drawn?}]`` as sent by the page: their bytes, and what the message says of
    them; PictureError otherwise. ``drawn``: he drew it in her field (dark on white; the page shows it as he saw it)."""
    if not isinstance(given, list) or len(given) > MOST:
        raise PictureError(f"Send at most {MOST} pictures at once")
    found = []
    for item in given:
        if not isinstance(item, dict) or set(item) - {"drawn"} != {"data", "width", "height"} or not isinstance(item["data"], str) \
                or item.get("drawn", True) is not True \
                or any(type(item[side]) is not int or not 1 <= item[side] <= SIDE for side in ("width", "height")):
            raise PictureError(f"A picture is its data and a size of at most {SIDE} pixels a side")
        try:
            data = base64.b64decode(item["data"], validate=True)
        except (ValueError, binascii.Error):
            raise PictureError("A picture must be base64") from None
        _kind(data)
        found.append((data, {key: value for key, value in item.items() if key != "data"}))
    return found


def _folder(data_dir: Path) -> Path:
    folder = data_dir / "rika-pictures"
    if folder.is_symlink():
        raise PictureError("Rika's picture folder cannot be a symbolic link")
    return folder


def keep(data_dir: Path, checked: list[tuple[bytes, dict]]) -> list[dict]:
    """Stores the pictures, all or none, and returns them as a message names them."""
    folder, kept = _folder(data_dir), []
    try:
        for data, said in checked:
            folder.mkdir(parents=True, exist_ok=True, mode=0o700)
            name = f"{secrets.token_hex(16)}.{'png' if _kind(data) == 'png' else 'jpg'}"
            with os.fdopen(os.open(folder / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as stream:
                kept.append({"name": name, **said})
                stream.write(data)
    except OSError:
        drop(data_dir, kept)
        raise PictureError("The picture could not be stored on this computer") from None
    return kept


def drop(data_dir: Path, images: list[dict]) -> None:
    """Takes back pictures whose message was not saved."""
    for image in images:
        (_folder(data_dir) / image["name"]).unlink(missing_ok=True)


def sweep(conn: sqlite3.Connection, settings) -> None:
    """Removes the pictures no message carries that are older than a day: left by a message that was never
    saved. Only the workspace's own database knows which are carried; the demo and $KITTY_DB share its folder."""
    if settings.demo or settings.db_path.resolve() != (settings.data_dir / "apply.db").resolve():
        return
    try:
        folder = _folder(settings.data_dir)
        if not folder.is_dir():
            return
        carried = {image["name"] for row in conn.execute("SELECT images_json FROM rika_messages WHERE images_json<>'[]'")
                   for image in json.loads(row["images_json"])}
        for entry in os.scandir(folder):
            if _NAME.fullmatch(entry.name) and entry.name not in carried and entry.is_file(follow_symlinks=False) \
                    and entry.stat(follow_symlinks=False).st_mtime < time.time() - ALONE:
                os.unlink(entry.path)
    except (OSError, PictureError):
        log.warning("Rika's pictures without a message could not be removed", exc_info=True)


def content(data_dir: Path, text: str, images: list[dict], *, room: int = MOST) -> str | list[dict]:
    """A message's words and its last `room` pictures as chat content; the others are only mentioned."""
    parts = []
    for image in images[len(images) - min(room, len(images)):]:
        try:
            parts.append(content_part((_folder(data_dir) / image["name"]).read_bytes()))
        except (OSError, PictureError):
            continue  # removed by hand: the words still count
    if len(parts) < len(images):
        text = f"{text}\n[A picture was here]".strip()
    if not parts:
        return text
    return [{"type": "text", "text": text}, *parts] if text else parts
