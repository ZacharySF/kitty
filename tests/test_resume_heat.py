"""The reading simulation is fetched whole and unchanged, or not at all."""
from __future__ import annotations

import pytest

from kitty.core.resume import heat, model


@pytest.fixture
def nowhere(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "data"))
    return tmp_path / "data"


def test_a_file_that_is_not_the_one_that_was_checked_is_refused(nowhere, monkeypatch):
    monkeypatch.setattr(heat, "_bundler", lambda: ["true"])
    monkeypatch.setattr(heat, "_fetch", lambda name: b"export const changed = 1;")
    with pytest.raises(model.ResumeError, match="not the version this was checked with"):
        heat.install()
    assert not heat.ready() and not nowhere.exists()


def test_without_a_connection_nothing_is_kept(nowhere, monkeypatch):
    def offline(name):
        raise OSError("no route")

    monkeypatch.setattr(heat, "_bundler", lambda: ["true"])
    monkeypatch.setattr(heat, "_fetch", offline)
    with pytest.raises(model.ResumeError, match="could not reach github.com"):
        heat.install()
    assert not heat.ready()


def test_it_is_offered_where_it_is_or_can_be_prepared(nowhere, monkeypatch):
    monkeypatch.setattr(heat.shutil, "which", lambda name: None)
    assert not heat.possible()
    with pytest.raises(model.ResumeError, match="Bun or Node.js"):
        heat.install()
    heat.script().parent.mkdir(parents=True)
    heat.script().write_text("export {}")
    assert heat.possible() and heat.install() == {"ready": True}
