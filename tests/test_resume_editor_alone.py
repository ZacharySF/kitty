"""The résumé editor that runs without rika! (editor/), as scripts/export_resume_editor.py writes it into another repository."""
from __future__ import annotations

import ast
import http.client
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    made = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(made)
    return made


export = _module("export_resume_editor", ROOT / "scripts/export_resume_editor.py")


@pytest.fixture(scope="module")
def checkout(tmp_path_factory):
    """A repository with the reviewer's rules in it, and the editor written into it."""
    root = tmp_path_factory.mktemp("internships")
    for name, text in {"site/reviewer/skills.js": "export const SKILLS = {};", "posting.js": "export const verify = 1;", "worker.js": "secret", "site/index.html": "<h1>"}.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    page = root / "built"
    (page / "assets").mkdir(parents=True)
    (page / "index.html").write_text('<!doctype html><title>Resumes</title><script type="module" src="/assets/editor.js"></script>')
    (page / "assets/editor.js").write_text("export {};")
    export.write(root, page, "0" * 40)
    return root


class Open:
    """The editor, started as a person starts it, and the page's way to talk to it."""

    def __init__(self, checkout: Path, *args: str):
        self.run = subprocess.Popen([sys.executable, checkout / "packages/resume-editor/edit.py", "--no-browser", *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        said = []
        for line in self.run.stdout:
            said.append(line)
            if found := re.search(r"http://127\.0\.0\.1:(\d+)/\?code=([0-9a-f]+)", line):
                break
        assert found, "".join(said)
        self.port, self.code = int(found[1]), found[2]
        self.secret = self.ask("/api/session", {"code": self.code}, secret=False)[1]["secret"]

    def raw(self, path: str, body: dict | None = None, *, secret: bool | str = True, **headers: str):
        link = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        sent = {"Host": f"127.0.0.1:{self.port}", **({"X-Kitty-Secret": self.secret if secret is True else secret} if secret else {}), **headers}
        if body is not None:
            sent |= {"Content-Type": "application/json", "X-Kitty-Request": "1", "Origin": headers.get("Origin", f"http://127.0.0.1:{self.port}")}
        link.request("GET" if body is None else "POST", path, json.dumps(body) if body is not None else None, sent)
        answer = link.getresponse()
        return answer.status, dict(answer.getheaders()), answer.read()

    def ask(self, path: str, body: dict | None = None, **given):
        status, _, data = self.raw(path, body, **given)
        return status, json.loads(data)

    def close(self) -> None:
        self.run.terminate()
        self.run.wait(20)


@pytest.fixture
def editor(checkout, tmp_path):
    shutil.copytree(checkout / "packages/resume-editor/engine/assets/demo", tmp_path / "mine")
    opened = Open(checkout, str(tmp_path / "mine/sources"))
    opened.folder = tmp_path / "mine/sources"
    yield opened
    opened.close()


def test_it_opens_the_folder_it_is_given(editor):
    status, headers, page = editor.raw("/", secret=False)
    assert status == 200 and b"<title>Resumes</title>" in page and "default-src 'self'" in headers["Content-Security-Policy"]
    status, start = editor.ask("/api/resume")
    assert status == 200 and start["folder"] == str(editor.folder.resolve()) and start["versions"]
    assert start["tracks"] is None and start["rika"] is None, "there are no jobs and no Rika here"
    first = start["versions"][0]["id"]
    assert editor.ask(f"/api/resume/page?id={first}")[1]["pages"][0].startswith("<svg")


def test_only_its_own_page_may_ask(editor):
    assert editor.ask("/api/resume", secret=False)[0] == 401
    assert editor.ask("/api/resume", secret="wrong")[0] == 401
    assert editor.ask("/api/session", {"code": "0" * 32}, secret=False)[0] == 403
    assert editor.ask("/api/resume", Host="evil.example")[0] == 403, "a name that only points at this computer"
    assert editor.ask("/api/resume/undo", {"id": "x"}, Origin="https://evil.example")[0] == 403
    status, headers, _ = editor.raw("/api/resume", Origin="https://evil.example")
    assert status == 403 and "Access-Control-Allow-Origin" not in headers


def test_a_change_is_written_and_every_other_window_hears_of_it(editor):
    version = editor.ask("/api/resume")[1]["versions"][0]["id"]
    now = editor.ask("/api/news?after=-1")[1]["at"]
    doc = editor.ask(f"/api/resume/open?id={version}")[1]["doc"]
    line = next(line for section in doc["sections"] for entry in section["entries"] for line in entry["lines"] if line["on"])
    status, answer = editor.ask("/api/resume/do", {"id": version, "step": {"do": "set", "at": line["at"], "value": "Built a better one"}, "window": "w1"})
    assert status == 200 and answer["undo"]
    assert any("Built a better one" in path.read_text(encoding="utf-8") for path in editor.folder.glob("*.yaml"))
    news = editor.ask(f"/api/news?after={now}")[1]
    assert [(one["type"], one["window"]) for one in news["said"]] == [("resume", "w1")] and news["said"][0]["files"]


def test_a_change_from_a_text_editor_shows_up(editor):
    editor.ask("/api/resume")
    now = editor.ask("/api/news?after=-1")[1]["at"]
    path = next(iter(sorted(editor.folder.glob("*.yaml"))))
    path.write_text(path.read_text(encoding="utf-8") + "\n# a note\n", encoding="utf-8")
    began = time.monotonic()
    news = editor.ask(f"/api/news?after={now}")[1]
    assert news["said"][0]["files"] == [path.name] and time.monotonic() - began < 10


def test_a_pdf_opens_through_a_link_that_works_once(editor):
    version = editor.ask("/api/resume")[1]["versions"][0]["id"]
    assert editor.ask("/api/resume/save", {"ids": [version]})[1]["saved"][0]["id"] == version
    link = editor.ask("/api/session/link", {"path": f"/api/resume/pdf?id={version}"})[1]["url"]
    status, headers, data = editor.raw(link, secret=False)
    assert (status, headers["Content-Type"], data[:5]) == (200, "application/pdf", b"%PDF-")
    assert editor.raw(link, secret=False)[0] == 401


def test_the_rules_come_from_the_repository_and_nothing_else_does(editor):
    status, headers, text = editor.raw("/repo/site/reviewer/skills.js", secret=False)
    assert (status, headers["Content-Type"].split(";")[0], text) == (200, "text/javascript", b"export const SKILLS = {};")
    assert editor.raw("/repo/posting.js", secret=False)[0] == 200
    for path in ("/repo/worker.js", "/repo/site/index.html", "/repo/site/reviewer/../../worker.js", "/repo/site/reviewer/%2e%2e/%2e%2e/worker.js", "/assets/../edit.py", "/../edit.py"):
        assert editor.raw(path, secret=False)[0] == 404, path


def test_an_empty_folder_starts_with_the_persons_own_file_or_an_empty_page(checkout, tmp_path):
    opened = Open(checkout, str(tmp_path / "new"))
    try:
        assert opened.ask("/api/resume")[1]["versions"] == []
        assert opened.ask("/api/resume/open?id=x")[0] == 409
        assert opened.ask("/api/resume/start", {"title": "Resume", "person": "Devon Lee"})[1] == {"id": "Resume.yaml"}
        assert [one["title"] for one in opened.ask("/api/resume")[1]["versions"]] == ["Resume"]
    finally:
        opened.close()


def test_the_sample_is_a_copy_to_play_with(checkout):
    sample = checkout / "packages/resume-editor/engine/assets/demo"
    before = {path.name: path.read_text() for path in sample.rglob("*.yaml")}
    opened = Open(checkout, "--sample")
    try:
        start = opened.ask("/api/resume")[1]
        assert start["versions"] and not start["folder"].startswith(str(checkout))
        opened.ask("/api/resume/remove", {"id": start["versions"][0]["id"]})
    finally:
        opened.close()
    assert {path.name: path.read_text() for path in sample.rglob("*.yaml")} == before


def test_the_export_is_whole_and_says_where_it_comes_from(checkout):
    folder = checkout / "packages/resume-editor"
    assert {"README.md", "edit.py", "serve.py", "requirements.txt", "score.js", "SOURCE.txt", "LICENSE", "engine", "page"} <= {path.name for path in folder.iterdir()}
    assert "0" * 40 in (folder / "SOURCE.txt").read_text() and not (folder / "engine/library.py").exists()
    assert not list(folder.rglob("__pycache__"))



def test_only_what_is_public_goes_out(tmp_path):
    """It is written into a public repository, and a branch can hold files that are not public."""
    def git(*args):
        subprocess.run(["git", "-C", tmp_path, "-c", "user.name=A", "-c", "user.email=a@example.com", *args], check=True, capture_output=True)
    git("init", "-q")
    git("commit", "-q", "--allow-empty", "-m", "merged")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    assert export.public(tmp_path)
    git("commit", "-q", "--allow-empty", "-m", "a branch's own")
    assert not export.public(tmp_path)


def test_it_fetches_the_same_typst_as_rika():
    pins = lambda path, name: next(ast.literal_eval(node.value) for node in ast.parse(path.read_text()).body if isinstance(node, (ast.Assign, ast.AnnAssign)) and getattr(node.targets[0] if isinstance(node, ast.Assign) else node.target, "id", "") == name)
    editor, rika = ROOT / "editor/edit.py", ROOT / "desktop/fetch_typst.py"
    assert pins(editor, "TYPST") == pins(rika, "TYPST_VERSION")
    ours = {asset: digest for asset, digest in pins(editor, "ASSETS").values()}
    assert {asset: digest for asset, digest, _ in pins(rika, "PINS").values()}.items() <= ours.items()


def test_what_it_installs_is_what_rika_runs_on():
    wanted = dict(re.findall(r"^([\w.-]+)==([\w.]+)", (ROOT / "editor/requirements.txt").read_text(), re.M))
    lock = (ROOT / "uv.lock").read_text()
    assert {"pymupdf", "pyyaml", "ruamel-yaml", "pyspellchecker"} <= wanted.keys()
    for name, version in wanted.items():
        assert f'name = "{name}"\nversion = "{version}"' in lock, name
