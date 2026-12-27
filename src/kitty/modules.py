"""Built-in feature modules: which of them a workspace has switched on.

Nine independent modules sit on top of an always-on core (shell, settings, AI
provider and budget, Rika's text chat):

* ``applyai``   - jobs, discovery, sources, companies, profile, resumes, questions,
  preparation, recovery, applications, follow-ups, mail and career reports;
* ``resume``    - writing resumes from one set of facts, drawn by Typst;
* ``workspace`` - notes, documents, canvas, schema, backlinks, study, calendar, tasks
  and opportunities;
* ``flashcards`` - decks, cards and their review schedule (FSRS); part of ``workspace``
  until migration 101, whose workspaces keep it on (kitty.core.builds.project.keep_flashcards);
* ``math``      - topics, lessons, sprints and answer checking (SymPy);
* ``learnharness`` - the LearnHarness study app;
* ``terminal``  - rika!'s own pinned herdr session (kitty.core.terminal). Off means no
  herdr process, socket or terminal route exists;
* ``voice``     - Rika's on-device speech to text (faster-whisper);
* ``brain``     - every record and edit as a point in a 3D brain.

Every module but ``workspace`` and ``flashcards`` needs a pack, a download (docs/rust-core-design.md,
milestone 3): the Brain's web code, or the Python libraries and programs kitty.packs
loads. A module can be on while its pack is missing (a workspace from before packs):
its routes then answer 409 and its views say how to download it.

The registry itself, ids, labels, descriptions, the packs each module needs and the
default selection, is ``modules.json`` beside this file; rika-server
(server/src/modules.rs) compiles the same file in, so the two never drift.

The selection is the ``modules`` list of the workspace's build file,
``config/build.json`` (kitty.core.builds; docs/platform-design.md, Q8)::

    {"schema": 1, "modules": ["applyai", "workspace", "terminal"]}

A build without the key keeps every module rika! had before packs (existing installs are
unchanged; the Brain, new with packs, is off); ``kitty init`` writes ``"modules": []``. Before builds the selection lived in
``config/modules.yaml``; a workspace that still has only that file is read from it
until the first open writes the build file (kitty.core.builds.store.ensure). A
process reads the selection once at start-up and treats it as frozen: edits are
persisted but only take effect in the next process. Nothing is unloaded at run time.

Every function here takes the config directory, never a ``Settings``, so the
registry stays importable by the CLI, TUI, MCP server and web server alike.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, ConfigDict, StrictStr, ValidationError, field_validator

#: The registry shared with rika-server: ``{"modules": [...], "packs": [...]}``.
REGISTRY: dict[str, Any] = json.loads((Path(__file__).with_name("modules.json")).read_text(encoding="utf-8"))
MODULE_IDS: tuple[str, ...] = tuple(item["id"] for item in REGISTRY["modules"])
#: The packs (large downloads) each module needs before it can be turned on.
MODULE_PACKS: dict[str, tuple[str, ...]] = {item["id"]: tuple(item["packs"]) for item in REGISTRY["modules"]}
#: A workspace without a selection: every module rika! had before packs (the Brain is off).
DEFAULT_MODULES: tuple[str, ...] = tuple(key for key in MODULE_IDS if key in REGISTRY["default"])
#: Where the selection lives (inside the build) and where it lived before builds.
BUILD_FILE = "build.json"
LEGACY_MODULES_FILE = "modules.yaml"


class ModuleDisabledError(RuntimeError):
    """A feature of a module that this process does not have enabled was invoked."""

    def __init__(self, module: str):
        self.module = module
        super().__init__(
            f"The '{module}' module is disabled. Enable it in Settings or list it under "
            f"\"modules\" in config/{BUILD_FILE}, then restart rika! (changes apply on the next start)."
        )


def available_modules() -> list[dict[str, Any]]:
    """Every module as ``{id, label, description, packs}``, in canonical order."""
    return [{"id": item["id"], "label": item["label"], "description": item["description"],
             "packs": list(item["packs"])} for item in REGISTRY["modules"]]


def normalize_modules(selection: Iterable[Any]) -> tuple[str, ...]:
    """Validate a selection and return it in canonical order.

    Rejects anything that is not exactly a known module id, and duplicates.
    """
    chosen: list[str] = []
    for item in selection:
        if not isinstance(item, str) or item not in MODULE_IDS:
            raise ValueError(f"unknown module {item!r}; use {list(MODULE_IDS)}")
        if item in chosen:
            raise ValueError(f"duplicate module {item!r}")
        chosen.append(item)
    return tuple(key for key in MODULE_IDS if key in chosen)


class ModulesFile(BaseModel):
    """A pre-build config/modules.yaml. Unknown keys, unknown ids and duplicates are errors."""

    model_config = ConfigDict(extra="forbid")

    enabled: list[StrictStr]

    @field_validator("enabled")
    @classmethod
    def _known_unique(cls, enabled: list[str]) -> list[str]:
        normalize_modules(enabled)
        return enabled


def _duplicate_key_problems(path: Path, node: Any) -> list[Any]:
    from kitty.config import ConfigProblem

    problems: list[ConfigProblem] = []
    if isinstance(node, yaml.MappingNode):
        seen: set[str] = set()
        for key, _value in node.value:
            if key.value in seen:
                problems.append(ConfigProblem(
                    file=str(path), line=key.start_mark.line + 1, location=str(key.value),
                    message="duplicate key", hint="each key may appear once",
                ))
            seen.add(key.value)
    return problems


def with_flashcards(selection: Iterable[str]) -> tuple[str, ...]:
    """A selection from when Workspace held Flashcards, with the module it is now."""
    chosen = set(selection)
    return normalize_modules(chosen | {"flashcards"} if "workspace" in chosen else chosen)


def parse_legacy_modules(path: Path) -> tuple[str, ...]:
    """The selection in a pre-build config/modules.yaml (kept only to migrate it)."""
    from kitty.config import ConfigError, ConfigProblem, _hint_for, _yaml_line, load_yaml

    data, node = load_yaml(path)
    duplicates = _duplicate_key_problems(path, node)
    if duplicates:
        raise ConfigError(duplicates)
    try:
        parsed = ModulesFile.model_validate(data)
    except ValidationError as exc:
        raise ConfigError([
            ConfigProblem(
                file=str(path), line=_yaml_line(node, error["loc"]),
                location=".".join(str(part) for part in error["loc"]),
                message=error["msg"].removeprefix("Value error, "),
                hint=_hint_for(dict(error)) or f"use a list of {list(MODULE_IDS)}",
            )
            for error in exc.errors()
        ]) from exc
    return with_flashcards(parsed.enabled)


def load_modules(config_dir: Path) -> tuple[str, ...]:
    """The selection persisted in the build file (canonical order).

    No build file and no legacy modules.yaml means a pre-module workspace: every
    module. A build with an error raises ``ConfigError`` pointing at the offending
    line. Process start-up calls this once; later edits are only a pending
    selection until restart.
    """
    from kitty.config import ConfigError, ConfigProblem
    from kitty.core.builds import document, store

    root = Path(config_dir).parent
    path = Path(config_dir) / BUILD_FILE
    try:
        text = store.read_text(root)
    except store.BuildStoreError as exc:
        raise ConfigError([ConfigProblem(file=str(path), line=None, location="", message=str(exc),
                                         hint="replace it with a regular file")]) from exc
    if text is None:
        legacy = Path(config_dir) / LEGACY_MODULES_FILE
        if legacy.exists() or legacy.is_symlink():
            return parse_legacy_modules(legacy)
        return DEFAULT_MODULES
    checked = document.check(text)
    if not checked.ok:
        raise ConfigError([
            ConfigProblem(file=str(path), line=problem.line, location=problem.path, message=problem.message,
                          hint="fix it in Settings > Advanced or any editor; rika! checks every save")
            for problem in checked.errors
        ])
    return tuple(checked.build["modules"])  # type: ignore[index]


def require_module(config_dir: Path, module: str) -> None:
    """Raise ``ModuleDisabledError`` unless `module` is in the persisted selection."""
    if module not in MODULE_IDS:
        raise ValueError(f"unknown module {module!r}")
    if module not in load_modules(config_dir):
        raise ModuleDisabledError(module)


def save_modules(config_dir: Path, enabled: Sequence[str]) -> tuple[str, ...]:
    """Persist a pending selection in the build file; return it in canonical order.

    Only validated ids reach the file, which is written atomically and owner-only
    (kitty.core.builds.store). A build file with an error, or a symbolic link, is
    refused rather than overwritten.
    """
    from kitty.core.builds import store

    if isinstance(enabled, (str, bytes)):
        raise ValueError("modules must be a list of module ids")
    selection = normalize_modules(enabled)

    def choose(build: dict[str, Any]) -> None:
        build["modules"] = list(selection)

    try:
        store.edit(Path(config_dir).parent, choose)
    except store.BuildStoreError as exc:
        raise ValueError(str(exc)) from None
    return selection


def modules_state(active: Sequence[str], config_dir: Path) -> dict[str, Any]:
    """The ``modules`` object shared by bootstrap and ``/api/modules``.

    ``enabled`` is this process's frozen snapshot; ``configured`` is what the build
    file selects now (applied on restart). An unreadable file never hides the core: the
    pending selection falls back to the active one and ``error`` says why. ``missing``
    lists the packs active modules need that this process lacks (kitty.packs).
    """
    from kitty import packs
    from kitty.config import ConfigError

    enabled = list(active)
    state: dict[str, Any] = {"enabled": enabled, "available": available_modules()}
    try:
        configured = list(load_modules(config_dir))
    except ConfigError as exc:
        configured = list(enabled)
        state["error"] = str(exc)
    state["configured"] = configured
    state["restart_required"] = configured != enabled
    state["missing"] = packs.missing(enabled)
    return state
