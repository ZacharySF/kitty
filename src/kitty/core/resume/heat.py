"""Where recruiters look on a page, simulated by github.com/kalebtkim/resume-heatmap.

That project has no licence, so its code is not part of rika!. When the person asks for the recruiter view, `install` fetches
the version that was read and checked, for this computer only, and the page loads it from there. Never add it to this repository.
"""
from __future__ import annotations

import hashlib
import os
import shutil
import ssl
import subprocess
import tempfile
import urllib.request
from pathlib import Path

from .model import ResumeError

REPO, COMMIT = "kalebtkim/resume-heatmap", "f2ef76ac58b7f5f9a3b0bdc83de3e2ec8cc3fdf7"
_FILES = {
    "src/layout.ts": "d70ad38da3328e9c25b3fe0a49bce2efa8cefb0683fc56a9d7e8a57f6cc27076",
    "src/simulate.ts": "7079c900b590cea769b574efe4ec8d8c6b01009aa398d6ed5b670cce96900ca2",
    "src/heat.ts": "39d327b11a09305825a42dfaf3331dbd530cb355a73d2ee9511c3340db6364f8",
    "src/score.ts": "473e3c28eaa8a2858f0e2f8f071383322049b84ee23e6e5fc369a01d5a5ec1d7",
    "src/model/reading.json": "82f7581ab4f6a8336801b7faffe7e60bf0862f14d65ba09337ef2db2dcfdbe28",
    "src/model/sections.json": "f132e8e1b92face5b073619df467fa35e7908df748c5c59a07f5e71ae1618393",
    "src/model/stopwords.json": "5629c32f21bfe9bbe44f0c41a928ef9de6768462b86b37fb9f0433a72f5d3115",
}
_ENTRY = '''export { buildLayout } from "./src/layout.ts";
export { simulate } from "./src/simulate.ts";
export { CELL, addFixation, colours, emptyHeat, heatmap, summarise, textMask } from "./src/heat.ts";
export { score } from "./src/score.ts";
'''


def script() -> Path:
    data = os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share"
    return Path(data) / "kitty" / "resume-heatmap" / COMMIT[:12] / "heatmap.js"


def ready() -> bool:
    return script().is_file()


def possible() -> bool:
    """Whether it is here, or can be prepared here."""
    return ready() or any(map(shutil.which, ("bun", "npx")))


def _trust() -> ssl.SSLContext:
    """The computer's own list of certificate authorities; a Python that uv installed may not know where it is."""
    context = ssl.create_default_context()
    if not context.cert_store_stats()["x509_ca"]:
        for path in (os.environ.get("NIX_SSL_CERT_FILE", ""), "/etc/ssl/certs/ca-certificates.crt", "/etc/ssl/certs/ca-bundle.crt", "/etc/pki/tls/certs/ca-bundle.crt"):
            if path and Path(path).is_file():
                context.load_verify_locations(path)
                break
    return context


def _fetch(name: str) -> bytes:
    with urllib.request.urlopen(f"https://raw.githubusercontent.com/{REPO}/{COMMIT}/{name}", timeout=30, context=_trust()) as answer:
        return answer.read()


def _bundler() -> list[str]:
    if shutil.which("bun"):
        return ["bun", "build", "entry.ts", "--target=browser", "--format=esm", "--outfile=heatmap.js"]
    if shutil.which("npx"):
        return ["npx", "--yes", "esbuild@0.25.0", "entry.ts", "--bundle", "--format=esm", "--outfile=heatmap.js"]
    raise ResumeError("the heatmap is written in TypeScript and needs Bun or Node.js to be prepared once; neither is installed")


def install() -> dict:
    """Fetch, check and bundle it. Nothing is kept unless every file is the one that was read."""
    if ready():
        return {"ready": True}
    command = _bundler()
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        for file, mark in _FILES.items():
            try:
                data = _fetch(file)
            except OSError as error:
                raise ResumeError(f"could not reach github.com/{REPO}: {error}") from None
            if hashlib.sha256(data).hexdigest() != mark:
                raise ResumeError(f"github.com/{REPO}: {file} is not the version this was checked with, so nothing was installed")
            (folder / file).parent.mkdir(parents=True, exist_ok=True)
            (folder / file).write_bytes(data)
        (folder / "entry.ts").write_text(_ENTRY, encoding="utf-8")
        done = subprocess.run(command, cwd=folder, capture_output=True, text=True, timeout=180)
        if done.returncode or not (folder / "heatmap.js").is_file():
            raise ResumeError(f"preparing the heatmap failed: {(done.stderr or done.stdout).strip()[-300:]}")
        script().parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(folder / "heatmap.js", script())
    return {"ready": True}
