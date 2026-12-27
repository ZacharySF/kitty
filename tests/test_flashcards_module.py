"""Flashcards as a module of its own: who has it on after the update, and a rika! with neither
Flashcards nor Math, which keeps their rows and says nothing of them."""
from __future__ import annotations

import json
import re
from contextlib import closing
from types import SimpleNamespace

import pytest

from kitty import web_brain
from kitty.core import flashcards, goals, notes
from kitty.core.bootstrap import configure_modules, initialize_modules
from kitty.core.builds import project
from kitty.core.rika import dumps, loop, tools
from kitty.core.rika.tools import Context, ToolError
from kitty.core.workspace import open_workspace
from kitty.db import connect
from kitty.modules import DEFAULT_MODULES, MODULE_IDS, load_modules
from kitty.settings import Settings
from terminal_support import front_site
from test_web_modules import make_root, refused

BOTH_OFF = tuple(module for module in MODULE_IDS if module not in ("flashcards", "math"))
#: What either module goes by.
WORDS = re.compile(r"flash|\bcards?\b|\bdecks?\b|\bmaths?\b|\blessons?\b|\bsprints?\b|\bdrills?\b", re.I)


def before_the_update(settings: Settings, build: dict | None) -> None:
    """A workspace rika! opened before migration 101, with this build file."""
    path = settings.config_dir / "build.json"
    with open_workspace(settings):
        pass
    with closing(connect(settings.db_path)) as conn:
        conn.execute("ALTER TABLE build_state DROP COLUMN keep_flashcards")
        conn.execute("DELETE FROM schema_version WHERE version=101")
        conn.commit()
    if build is None:
        path.unlink()
    else:
        path.write_text(json.dumps(build), encoding="utf-8")


def built(settings: Settings) -> dict:
    return json.loads((settings.config_dir / "build.json").read_text(encoding="utf-8"))


def test_a_workspace_that_had_cards_keeps_them_and_can_turn_them_off(tmp_path):
    settings = make_root(tmp_path, ("workspace", "terminal"))
    before_the_update(settings, {"schema": 1, "name": "Mine", "modules": ["workspace", "terminal"]})
    with front_site(settings) as site:
        modules = site.request("/api/modules")[1]
        assert modules["enabled"] == modules["configured"] == ["workspace", "flashcards", "terminal"]
        assert modules["restart_required"] is False
        assert site.request("/api/flashcards")[0] == 200
        status, saved = site.request("/api/modules", {"enabled": ["workspace", "terminal"]})
        assert status == 200 and saved["configured"] == ["workspace", "terminal"] and saved["restart_required"] is True
        assert site.request("/api/flashcards")[0] == 200, "it is off from the next start"
    assert built(settings)["name"] == "Mine"
    # Once: off stays off, for the server and for the command line.
    with front_site(settings) as site:
        assert site.request("/api/modules")[1]["enabled"] == ["workspace", "terminal"]
        assert refused(*site.request("/api/flashcards"))
    with open_workspace(settings) as workspace:
        assert workspace.config.modules == ("workspace", "terminal")


@pytest.mark.parametrize("build, after", [
    ({"schema": 1, "modules": ["terminal"]}, ("terminal",)),
    ({"schema": 1, "modules": []}, ()),
    ({"schema": 1, "modules": ["workspace"]}, ("workspace", "flashcards")),
])
def test_the_command_line_moves_the_selection_as_the_server_does(tmp_path, build, after):
    settings = make_root(tmp_path, ())
    before_the_update(settings, build)
    with open_workspace(settings) as workspace:
        assert workspace.config.modules == after
    assert load_modules(settings.config_dir) == after


def test_a_workspace_without_a_selection_keeps_every_module(tmp_path):
    settings = make_root(tmp_path, None)
    before_the_update(settings, None)
    with open_workspace(settings) as workspace:
        assert workspace.config.modules == DEFAULT_MODULES and "flashcards" in DEFAULT_MODULES


def test_a_build_with_an_error_waits_and_the_last_good_one_has_cards(tmp_path):
    settings = make_root(tmp_path, ("workspace",))
    before_the_update(settings, {"schema": 1, "modules": ["workspace"]})
    path = settings.config_dir / "build.json"
    path.write_text('{"schema": 1, "modules": ["workspace"', encoding="utf-8")
    with front_site(settings) as site:
        assert site.request("/api/bootstrap")[1]["modules"]["enabled"] == ["workspace", "flashcards"]
    path.write_text('{"schema": 1, "modules": ["workspace"]}', encoding="utf-8")
    assert project.startup_modules(settings) == ("workspace", "flashcards")


def test_a_new_workspace_starts_without_flashcards_and_math(tmp_path):
    settings = make_root(tmp_path, None, careers=False)
    assert initialize_modules(settings) == ()
    configure_modules(settings.config_dir, ["workspace"])
    with front_site(settings) as site:
        assert site.request("/api/modules")[1]["enabled"] == ["workspace"]
    assert "ui" not in built(settings) or "home" not in built(settings)["ui"]


def test_the_card_on_a_board_nobody_arranged_is_given_the_place_it_has(tmp_path):
    settings = make_root(tmp_path, ("workspace",))
    arranged = {"id": "a", "name": "A", "cards": ["flashcards", "goals"], "places": {"goals": [0, 13, 16, 14]}}
    other = {"id": "b", "name": "B", "cards": ["flashcards", "page-3"]}
    none = {"id": "c", "name": "C", "cards": ["today"]}
    before_the_update(settings, {"schema": 1, "modules": ["workspace"], "ui": {"home": {"mode": "a", "modes": [
        {"id": "s", "name": "S", "cards": ["today", "flashcards", "goals"]}, arranged, other, none]}}})
    project.startup_modules(settings)
    open_workspace(settings).close()
    home = built(settings)["ui"]["home"]
    assert home == {"mode": "a", "modes": [
        {"id": "s", "name": "S", "cards": ["today", "flashcards", "goals"], "places": {"flashcards": [16, 13, 16, 14]}},
        arranged, other, none]}


@pytest.fixture
def seeded(tmp_path):
    """A workspace with a deck, a card and math practice, both modules off."""
    settings = make_root(tmp_path, BOTH_OFF)
    with open_workspace(settings) as workspace:
        conn = workspace.conn
        flashcards.bootstrap(conn)
        deck = flashcards.save_deck(conn, {"name": "Zygomorphic deck"})
        basic = conn.execute("SELECT id FROM flash_types WHERE kind='basic'").fetchone()[0]
        flashcards.save_note(conn, {"deck_id": deck["id"], "type_id": basic, "tags": [],
                                    "fields": {"Front": "Zygomorphic flower", "Back": "One plane of symmetry"}})
        page = notes.create_page(conn, notes.create_notebook(conn, "Botany")["id"], "Zygomorphic flower")
        goal = goals.create(conn, {"title": "Learn botany"})
        conn.commit()
    return SimpleNamespace(settings=settings, page=page, goal=goal)


def test_with_both_off_nothing_answers_or_finds_them_and_their_rows_stay(seeded):
    settings = seeded.settings
    with front_site(settings) as site:
        for path in ("/api/flashcards", "/api/flashcards/browser", "/api/flashcards/stats", "/api/math/next", "/api/math/topics",
                     "/api/atlas/sections/flashcards"):
            assert refused(*site.request(path)), path
        for path in ("/api/flashcards/note", "/api/flashcards/review", "/api/math/problems", "/api/math/sprints", "/api/math/explain"):
            assert refused(*site.request(path, {})), path
        assert refused(*site.request("/api/ai/preview", {"purpose": "flashcards", "text": "Zygomorphic"}))
        found = site.request("/api/search?q=zygomorphic")[1]["hits"]
        assert [hit["kind"] for hit in found] == ["note_page"]
        related = site.request("/api/backlinks/related", {"text": "A zygomorphic flower"})[1]
        assert {item["kind"] for group in related.values() for item in group} == {"note_page"}
        mentions = site.request("/api/schema/backlinks?term=zygomorphic")[1]
        assert {item["kind"] for item in mentions["references"]} == {"note_page"} and "flashcard_deck" not in mentions["scanned"]
        assert "deck" not in {section["kind"] for section in site.request("/api/atlas")[1]["sections"]}
        assert "math_topic" not in {item["kind"] for item in site.request("/api/goals/linkable?q=")[1]["items"]}
        linking = site.request(f"/api/goals/{seeded.goal['id']}/links", {"kind": "math_topic", "ref": "fractions"})
        assert linking[0] == 403 and "math module" in linking[1]["error"]
    configure_modules(settings.config_dir, MODULE_IDS)
    with front_site(settings) as site:
        overview = site.request("/api/flashcards")[1]
        assert "Zygomorphic deck" in [deck["name"] for deck in overview["decks"]] and overview["stats"]["total"] == 1
        assert {hit["kind"] for hit in site.request("/api/search?q=zygomorphic")[1]["hits"]} == {"note_page", "flashcard_deck", "flashcard_note"}
        assert site.request("/api/math/next")[0] == 200


def test_with_both_off_rika_hears_of_neither(seeded):
    app = SimpleNamespace(modules=BOTH_OFF, settings=seeded.settings)
    available = tools.available(app)
    # Turning a module on is Rika's to offer, so set_modules still lists them all.
    told = json.dumps([tool.spec(app.modules) for name, tool in available.items() if name != "set_modules"])
    assert not WORDS.search(told), WORDS.search(told)
    assert not WORDS.search(loop.instructions(app.modules).replace("approval card", ""))
    prompt = dumps.prompt("Friday", "UTC", available)
    assert not WORDS.search(prompt), WORDS.search(prompt)
    with closing(connect(seeded.settings.db_path)) as conn:
        ctx = Context(app, conn)
        assert not WORDS.search(json.dumps(available["search"].run(ctx, {"query": "deck"}).data))
        assert "cards" not in available["search"].run(ctx, {"query": "zygomorphic"}).data
        for view in ("flashcards", "math"):
            with pytest.raises(ToolError, match=f"{view} module, which is off"):
                available["open_view"].run(ctx, {"view": view})
        assert not [node for node in web_brain.brain(conn, modules=app.modules)["nodes"] if node["section"] == "flashcards"]


def test_with_both_on_rika_is_told_what_she_was():
    app = SimpleNamespace(modules=MODULE_IDS, settings=SimpleNamespace(demo=True))
    available = tools.available(app)
    assert {"add_card", "list_decks", "quiz_cards", "edit_card", "math_progress", "find_math_topics"} <= set(available)
    assert loop.instructions(MODULE_IDS) == loop.SYSTEM and " flashcards," in loop.SYSTEM
    prompt = dumps.prompt("Friday", "UTC", available)
    assert '"calendar"|"cards"|"jobs"' in prompt and "\n- cards: flashcards to make: add_card" in prompt and "study, flashcards, job" in prompt
    views = available["open_view"].spec(MODULE_IDS)["function"]["parameters"]["properties"]["view"]["enum"]
    assert {"flashcards", "math"} <= set(views)
