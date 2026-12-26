"""Registering a finished PDF that applications can send as it is.

The resumes themselves are kitty.web_resume's; rika-server lists the registered PDFs
(``GET /api/resumes``, server/src/jobs/resumes.rs).
"""
from __future__ import annotations

import base64
import binascii
import hashlib
from pathlib import Path
import tempfile

from kitty.core import resumes

MAX_UPLOAD = 8 * 1024 * 1024


def _keys(body, allowed):
    from kitty.web_server import APIError
    if set(body) - set(allowed):
        raise APIError(400, "Unknown resume request fields")


def _text(body, key, *, optional=False, maximum=4096):
    from kitty.web_server import APIError
    value = body.get(key)
    if optional and value in (None, ""):
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > maximum or "\x00" in value:
        raise APIError(400, f"Invalid {key}")
    return value.strip()


def _confirmed(body):
    from kitty.web_server import APIError
    if body.get("confirm") is not True:
        raise APIError(400, "Explicit confirmation is required")


def get(app, conn, path, query):
    return None


def post(app, conn, path, body):
    from kitty.web_server import APIError
    if path == "/api/resumes/register":
        _keys(body, ("label", "description", "path", "upload", "filename", "confirm"))
        _confirmed(body)
        label = _text(body, "label", maximum=200)
        description = _text(body, "description", optional=True)
        local = _text(body, "path", optional=True)
        upload = body.get("upload")
        if bool(local) == (upload is not None):
            raise APIError(400, "Choose exactly one local PDF path or PDF upload")
        try:
            if local:
                source = Path(local).expanduser()
                if not source.is_absolute():
                    source = app.settings.root / source
                if source.suffix.lower() != ".pdf" or not source.is_file() or source.stat().st_size > MAX_UPLOAD:
                    raise APIError(400, "Choose an existing PDF of at most 8 MiB")
                with source.open("rb") as stream:
                    if stream.read(5) != b"%PDF-":
                        raise APIError(400, "Selected file is not a PDF")
                item = resumes.import_resume(conn, app.settings.root, source, label, description=description)
            else:
                if not isinstance(upload, str) or len(upload) > ((MAX_UPLOAD + 2) // 3) * 4:
                    raise APIError(400, "PDF upload exceeds 8 MiB")
                try:
                    data = base64.b64decode(upload, validate=True)
                except (ValueError, binascii.Error) as exc:
                    raise APIError(400, "Invalid PDF upload encoding") from exc
                if len(data) > MAX_UPLOAD or not data.startswith(b"%PDF-"):
                    raise APIError(400, "Upload must be a PDF of at most 8 MiB")
                with tempfile.TemporaryDirectory(prefix="kitty-resume-") as folder:
                    source = Path(folder) / (hashlib.sha256(data).hexdigest() + ".pdf")
                    source.write_bytes(data)
                    item = resumes.import_resume(conn, app.settings.root, source, label, description=description)
            return {"resume": {"id": item.id, "label": item.label}}
        except ValueError as exc:
            raise APIError(409, str(exc)) from exc
        except OSError as exc:
            raise APIError(400, "Cannot read or import the selected local PDF") from exc
    return None
