#!/usr/bin/env python3
"""Write the résumé editor that runs without rika! into a checkout of github.com/kalebtkim/internships.

    npm --prefix web run build:editor
    python3 scripts/export_resume_editor.py ~/projects/internships

It lands in packages/resume-editor (and one test in tests/): the résumé engine (src/kitty/core/resume), the built page
(web/dist-editor) and the files in editor/. That folder is made here and only here, so change it here and export it again.
The score stays that repository's own: the page reads its site/reviewer as it is.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "src/kitty/core/resume"
#: How the résumés meet the rest of rika!.
STAYS = shutil.ignore_patterns("library.py", "__pycache__")
PACKAGE = Path("packages/resume-editor")
TEST = "test_resume_editor.mjs"
IGNORED = ".venv/\n.typst/\n"


def public(root: Path) -> bool:
    """Whether the commit checked out in `root` is in the public main. A private branch keeps files of its own beside the engine's."""
    return subprocess.run(["git", "-C", str(root), "merge-base", "--is-ancestor", "HEAD", "origin/main"], capture_output=True).returncode == 0


def write(checkout: Path, page: Path, commit: str) -> Path:
    """The folder as it is in `commit`, instead of the one that is there."""
    folder = checkout / PACKAGE
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True)
    for file in sorted((ROOT / "editor").iterdir()):
        if file.is_file() and file.name != TEST:
            shutil.copy2(file, folder)
    shutil.copy2(ROOT / "LICENSE", folder)
    shutil.copytree(ENGINE, folder / "engine", ignore=STAYS)
    shutil.copytree(page, folder / "page")
    (folder / ".gitignore").write_text(IGNORED, encoding="utf-8")
    (folder / "SOURCE.txt").write_text(f"""The resume editor of https://github.com/ZacharySF/kitty (MIT, see LICENSE)
commit {commit}

Written by its scripts/export_resume_editor.py. engine/ and page/ are made there, so a change belongs there too.
The score is not part of the copy: score.js reads it from site/reviewer in this repository.
""", encoding="utf-8")
    (checkout / "tests").mkdir(exist_ok=True)
    shutil.copy2(ROOT / "editor" / TEST, checkout / "tests")
    return folder


def main() -> None:
    asked = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    asked.add_argument("checkout", type=Path, help="a checkout of kalebtkim/internships")
    given = asked.parse_args()
    page = ROOT / "web/dist-editor"
    if not (page / "index.html").is_file():
        raise SystemExit("Build the page first: npm --prefix web run build:editor")
    if not (given.checkout / "site/reviewer/score.js").is_file():
        raise SystemExit(f"{given.checkout} is not a checkout of kalebtkim/internships")
    said = lambda *args: subprocess.run(["git", "-C", str(ROOT), *args], check=True, capture_output=True, text=True).stdout.strip()
    if said("status", "--porcelain", "--", "editor", "src/kitty/core/resume", "web/src", "LICENSE"):
        raise SystemExit("Commit first: SOURCE.txt names the commit this is made from.")
    if not public(ROOT):
        raise SystemExit("Merge first: only what is in the public main goes out.")
    print(write(given.checkout.resolve(), page, said("rev-parse", "HEAD")))


if __name__ == "__main__":
    main()
