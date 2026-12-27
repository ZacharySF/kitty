"""`kitty rika`: what Rika may read on this computer."""

from __future__ import annotations

from typing import Annotated

import typer

from kitty.cli.common import _settings, console
from kitty.cli.root import app

rika_app = typer.Typer(no_args_is_help=True, help="Rika, rika!'s own agent: what she may read on this computer.")
app.add_typer(rika_app, name="rika")


@rika_app.callback()
def _group() -> None:
    """Keeps `files-and-omp` a command of its own while it is the only one."""


@rika_app.command("files-and-omp")
def files_and_omp(
    choice: Annotated[str, typer.Argument(help="on or off; without it, says which it is.")] = "",
) -> None:
    """Let Rika read your files and your chats with omp, Claude Code and Codex, as Settings → Rika does."""
    from kitty.core.rika import reach

    if choice not in ("", "on", "off"):
        raise typer.BadParameter("Say on or off")
    settings = _settings()
    if choice:
        reach.allow(settings, choice == "on")
    if reach.allowed(settings):
        console.print("Rika may read your files and agent chats. What she reads goes to the model she talks on.")
    else:
        console.print("Rika may not read your files and agent chats.")
