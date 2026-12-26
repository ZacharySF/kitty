"""The Typst pack's binary comes out of the pinned release archive, verified by SHA-256."""
from __future__ import annotations

import hashlib
import io
import runpy
import stat
import tarfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PROGRAM = b"pinned typst"


def release(program: bytes = PROGRAM, *, link: bool = False) -> bytes:
    """An archive laid out as Typst's releases are: one folder with the program and its papers."""
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w:xz") as tar:
        for name, content in (("README.md", b"synthetic"), ("typst", program)):
            info = tarfile.TarInfo(f"typst-test/{name}")
            if link and name == "typst":
                info.type, info.linkname = tarfile.SYMTYPE, "/bin/sh"
                tar.addfile(info)
                continue
            info.size = len(content)
            tar.addfile(info, io.BytesIO(content))
    return data.getvalue()


@pytest.fixture
def fetcher(monkeypatch):
    # `python desktop/fetch_typst.py` finds its neighbour the same way.
    monkeypatch.syspath_prepend(str(ROOT / "desktop"))
    return runpy.run_path(str(ROOT / "desktop" / "fetch_typst.py"))


def pin(fetcher, archive: bytes, program: bytes = PROGRAM) -> None:
    pins = fetcher["PINS"]
    pins.clear()
    pins["test-linux-gnu"] = ("typst-test.tar.xz", hashlib.sha256(archive).hexdigest(), hashlib.sha256(program).hexdigest())


def test_only_the_program_leaves_the_verified_archive(fetcher, tmp_path):
    archive, requested = release(), []
    pin(fetcher, archive)
    target = fetcher["install"]("test-linux-gnu", tmp_path, lambda url: requested.append(url) or archive)
    assert target == tmp_path / "typst" and list(tmp_path.iterdir()) == [target]
    assert target.read_bytes() == PROGRAM
    assert stat.S_IMODE(target.stat().st_mode) == 0o755
    assert requested == ["https://github.com/typst/typst/releases/download/v0.15.1/typst-test.tar.xz"]

    def offline(url):
        raise AssertionError("an already verified program is not downloaded again")

    assert fetcher["install"]("test-linux-gnu", tmp_path, offline) == target
    target.write_bytes(b"locally modified")
    fetcher["install"]("test-linux-gnu", tmp_path, lambda url: archive)
    assert target.read_bytes() == PROGRAM


def test_an_archive_that_is_not_the_pinned_one_is_refused_before_it_is_opened(fetcher, tmp_path):
    pin(fetcher, release())
    with pytest.raises(SystemExit, match="SHA-256"):
        fetcher["install"]("test-linux-gnu", tmp_path, lambda url: release(b"tampered typst"))
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("archive", [release(b"another program"), release(link=True)], ids=["other bytes", "a link"])
def test_a_program_that_is_not_the_pinned_one_is_refused(fetcher, tmp_path, archive):
    pin(fetcher, archive)
    with pytest.raises(SystemExit, match="typst"):
        fetcher["install"]("test-linux-gnu", tmp_path, lambda url: archive)
    assert list(tmp_path.iterdir()) == []


def test_targets_without_a_pinned_release_are_refused(fetcher, tmp_path):
    with pytest.raises(SystemExit, match="no pinned Typst"):
        fetcher["install"]("riscv64-unknown-linux-gnu", tmp_path, lambda url: release())
