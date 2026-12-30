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
    """What she may read, one switch a command."""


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


@rika_app.command("handwriting")
def handwriting(
    choice: Annotated[str, typer.Argument(help="on or off; without it, says which it is.")] = "",
) -> None:
    """Let the model read what you write by hand on drawing pages, as Settings → Rika does."""
    from kitty.core.rika import hand

    if choice not in ("", "on", "off"):
        raise typer.BadParameter("Say on or off")
    settings = _settings()
    if choice:
        hand.allow(settings, choice == "on")
    if hand.allowed(settings):
        console.print("What you write by hand is read. It goes to the model that reads it.")
    else:
        console.print("What you write by hand is not read.")
