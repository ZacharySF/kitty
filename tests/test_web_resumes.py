"""Registering a finished PDF: what is accepted, and that it is kept as it is."""
from __future__ import annotations

import base64
from pathlib import Path
from types import SimpleNamespace

import pytest

from kitty import web_resumes
from kitty.core import resumes
from kitty.web_server import APIError


@pytest.fixture
def app(workspace):
    return SimpleNamespace(settings=workspace.settings, config=workspace.config)


def test_registration_requires_confirmation_and_retains_identity(app, workspace):
    payload = {"label": "Synthetic web resume", "upload": base64.b64encode(b"%PDF-1.4\nsynthetic").decode()}
    with pytest.raises(APIError, match="confirmation"):
        web_resumes.post(app, workspace.conn, "/api/resumes/register", payload)
    result = web_resumes.post(app, workspace.conn, "/api/resumes/register", {**payload, "confirm": True})
    stored = resumes.get_resume(workspace.conn, result["resume"]["id"])
    assert Path(stored.file_path).read_bytes() == b"%PDF-1.4\nsynthetic"
    assert resumes.file_hash(Path(stored.file_path)) == stored.file_hash
    assert stored.label == "Synthetic web resume" and stored.default_tracks == []


@pytest.mark.parametrize("extra", [
    {"upload": "!!!"}, {"upload": base64.b64encode(b"not pdf").decode()},
    {"upload": 42}, {"path": "absent.pdf"}, {"upload": "", "path": "also.pdf"},
    {"upload": "", "unexpected": True},
])
def test_registration_rejects_bad_inputs(app, workspace, extra):
    with pytest.raises(APIError):
        web_resumes.post(app, workspace.conn, "/api/resumes/register",
                         {"label": "Synthetic", "confirm": True, **extra})
    assert not resumes.list_resumes(workspace.conn)


def test_registration_validates_size_before_decode(app, workspace, monkeypatch):
    monkeypatch.setattr(web_resumes, "MAX_UPLOAD", 8)
    with pytest.raises(APIError, match="exceeds"):
        web_resumes.post(app, workspace.conn, "/api/resumes/register", {
            "label": "Synthetic", "confirm": True, "upload": "A" * 20})


def test_a_pdf_on_this_computer_can_be_registered(app, workspace):
    path = workspace.settings.root / "synthetic.pdf"
    path.write_bytes(b"%PDF-1.4\nsynthetic")
    result = web_resumes.post(app, workspace.conn, "/api/resumes/register",
                              {"label": "Local", "path": str(path), "confirm": True})
    assert result["resume"]["label"] == "Local"
