"""The résumé engine stands on its own: copied out of rika!, it still reads, draws and answers the page (scripts/export-resume-editor.py)."""
from __future__ import annotations

import ast
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from kitty.core.resume import requests, studio
from kitty.core.resume.build import BuildError
from test_resume_studio import folder  # noqa: F401 (fixture: an invented person's resumes and facts)

ENGINE = Path(studio.__file__).parent
#: How the résumés meet the rest of rika!; it stays there.
RIKA = {"library.py"}


def test_nothing_in_it_needs_the_rest_of_rika():
    outside = {}
    for path in ENGINE.glob("*.py"):
        if path.name in RIKA:
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            names = [node.module or ""] if isinstance(node, ast.ImportFrom) and not node.level else [one.name for one in node.names] if isinstance(node, ast.Import) else []
            own = [one.name for one in node.names] if isinstance(node, ast.ImportFrom) and node.level and node.module is None else []
            if bad := [name for name in names if name.split(".")[0] == "kitty"] + [name for name in own if f"{name}.py" in RIKA]:
                outside.setdefault(path.name, []).extend(bad)
    assert outside == {}, "the editor that runs alone would miss these"


def test_copied_out_it_answers_the_page(folder, tmp_path):  # noqa: F811
    alone = tmp_path / "alone"
    shutil.copytree(ENGINE, alone / "engine", ignore=shutil.ignore_patterns("__pycache__", *RIKA))
    said = subprocess.run([sys.executable, "-c", f"""
import sys, json
sys.modules["kitty"] = None   # as on a computer without rika!
sys.path.insert(0, {str(alone)!r})
from pathlib import Path
from engine import requests, studio
desk = studio.Studio(Path({str(folder)!r}))
print(json.dumps([len(requests.get(desk, "open", {{"id": "first.yaml"}})["doc"]["sections"]), len(requests.get(desk, "page", {{"id": "first.yaml"}})["pages"])]))
"""], capture_output=True, text=True, timeout=120)
    assert said.returncode == 0, said.stderr[-1500:]
    sections, pages = json.loads(said.stdout)
    assert sections >= 3 and pages == 1


def test_what_changed_and_who_did_it_come_with_the_answer(folder):  # noqa: F811
    desk = studio.Studio(folder)
    line = next(line for section in requests.get(desk, "open", {"id": "first.yaml"})["doc"]["sections"] for entry in section["entries"] for line in entry["lines"] if line["on"])
    done = requests.change(desk, "do", {"id": "first.yaml", "step": {"do": "set", "at": line["at"], "value": "Built a better board"}, "window": "w1"})
    assert (done.files, done.window) == (["common.yaml"], "w1") and done.answer["undo"]
    assert "Built a better board" in (folder / "common.yaml").read_text(encoding="utf-8")
    assert requests.change(desk, "use", {}) is None and requests.get(desk, "jobs", {}) is None, "those are for whoever has jobs"


@pytest.mark.parametrize(("name", "body", "status"), [
    ("do", {"id": "first.yaml"}, 400), ("do", {"id": "first.yaml", "step": {}, "more": 1}, 400), ("do", {"id": 3, "step": {}}, 400),
    ("undo", {"id": "first.yaml", "window": "x" * 41}, 400), ("copy", {"id": "first.yaml", "title": "second"}, 422),
])
def test_a_request_that_makes_no_sense_is_refused(folder, name, body, status):  # noqa: F811
    with pytest.raises(requests.Refused) as refused:
        requests.change(studio.Studio(folder), name, body)
    assert refused.value.status == status


def test_a_page_that_cannot_be_drawn_says_why(folder, monkeypatch):  # noqa: F811
    def broken(*_):
        raise BuildError("no Typst")
    monkeypatch.setattr(studio.Studio, "page", broken)
    with pytest.raises(requests.Refused) as refused:
        requests.get(studio.Studio(folder), "page", {"id": "first.yaml"})
    assert (refused.value.status, str(refused.value)) == (409, "no Typst")
