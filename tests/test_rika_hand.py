"""Handwriting is read (kitty.core.rika.hand, kitty.web_rika_hand) and kept (server/src/notes/hand.rs): with a stand-in for
the models, on made-up strokes only."""
from __future__ import annotations

import base64
import json
import stat
import threading
import time
from types import SimpleNamespace

import pytest
from test_notes import document, element, front  # noqa: F401 - fixture and helpers
from test_rika_loop import no_network  # noqa: F401 - fixture
from test_rika_pictures import png

from kitty import web_rika_hand as web
from kitty.core.rika import brain, hand, hand_ask, llm, omp
from kitty.web_server import APIError
from kitty.web_tasks import TaskRunner

HAIKU, OPUS, FABLE = "anthropic/claude-haiku-5-5", "anthropic/claude-opus-5-5", "anthropic/claude-fable-5-2"


def listed(*models, blind=()):
    return [{"id": model, "label": model, "pictures": model not in blind, "thinking": ["off"]} for model in models]


@pytest.fixture
def models(workspace, monkeypatch, no_network):  # noqa: F811
    """omp as Rika's brain with three models; `answers` by model, `asked` in the order they were sent."""
    brain.save(workspace.settings, "omp", {})
    monkeypatch.setattr(omp, "program", lambda: "/stand-in/omp")
    fake = SimpleNamespace(asked=[], answers={}, catalog=listed(HAIKU, "anthropic/claude-sonnet-5-5", OPUS, "anthropic/claude-fable-5", FABLE, "openrouter/x/claude-fable-9"))
    monkeypatch.setattr(brain, "_omp_catalog", lambda reused=0: fake.catalog)
    lock = threading.Lock()

    def complete(body, *, timeout=0):
        with lock:
            fake.asked.append(body)
            answer = fake.answers[body["model"]]
            if isinstance(answer, list):
                answer = answer.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return {"choices": [{"message": {"content": answer}, "finish_reason": "stop"}], "usage": {}}

    monkeypatch.setattr(omp, "complete", complete)
    return fake


@pytest.fixture
def app(workspace):
    made = SimpleNamespace(settings=workspace.settings, tasks=TaskRunner(), _no_query=lambda query: None)
    yield made
    made.tasks.close()


def lines(*formulas):
    return [{"n": n, "formula": formula} for n, formula in enumerate(formulas, 1)]


def asked(models):
    return sorted((body["model"], body["messages"][1]["content"][0]["text"]) for body in models.asked)


def test_words_are_read_once_and_a_formula_by_two_strong_models_that_know_nothing_of_each_other(workspace, app, models):
    models.answers = {HAIKU: "1 words late credit\n2 formula F=m a\n3 nothing", OPUS: "2 $F = m\\nabla a$", FABLE: "Here it is:\n2. F=ma"}
    assert hand.read(app, workspace.conn, png(), lines(False, True, False)) == [
        {"n": 1, "text": "late credit", "readings": []}, {"n": 2, "text": "F=m a", "readings": ["F = m\\nabla a", "F=ma"]}, {"n": 3, "text": "", "readings": []}]
    assert asked(models) == [(FABLE, "Numbers: 2"), (HAIKU, "Numbers: 1, 2, 3"), (OPUS, "Numbers: 2")]
    for body in models.asked:
        [said, picture] = body["messages"][1]["content"]
        assert picture["image_url"]["url"].startswith("data:image/png;base64,") and "reasoning_effort" not in body
        assert "late" not in json.dumps(body["messages"][0]) and len(body["messages"]) == 2
    states = [row["state"] for row in workspace.conn.execute("SELECT state FROM ai_reviews")]
    assert states == ["completed"] * 3


def test_a_line_keeps_the_sign_it_begins_with(workspace, app, models):
    models.answers = {HAIKU: "**1.** formula = J\n2) formula - a", OPUS: "1 = J\n2 -a", FABLE: "1: = J\n2 - a"}
    assert [line["readings"] for line in hand.read(app, workspace.conn, png(), lines(True, True))] == [["= J", "= J"], ["-a", "- a"]]


def test_a_formula_the_page_took_for_words_is_looked_at_once_more(workspace, app, models):
    models.answers = {HAIKU: "1 formula \\Omega(n)", OPUS: "1 \\Omega(n)", FABLE: "1 \\Omega(h)"}
    assert hand.read(app, workspace.conn, png(), lines(False))[0]["readings"] == ["\\Omega(n)", "\\Omega(h)"]
    assert [body["model"] for body in models.asked][0] == HAIKU and len(models.asked) == 3


def test_one_model_twice_is_no_second_opinion(workspace, app, models):
    brain.save(workspace.settings, "omp", dict.fromkeys(("fast", "standard", "deep"), OPUS))
    models.catalog = listed(OPUS)
    models.answers = {OPUS: ["1 formula x+1", "1 x+1"]}
    assert hand.read(app, workspace.conn, png(), lines(True))[0]["readings"] == ["x+1"]
    assert brain.readers(app, workspace.conn) == (OPUS, [OPUS])


def test_the_readers_are_of_one_sign_in_read_pictures_and_are_not_the_one_pinned_for_her_chat(workspace, app, models):
    assert brain.readers(app, workspace.conn) == (HAIKU, [OPUS, FABLE])
    brain.save(workspace.settings, "omp", {}, model="anthropic/claude-sonnet-5-5")
    assert brain.readers(app, workspace.conn)[0] == HAIKU
    models.catalog = listed(HAIKU, "anthropic/claude-sonnet-5-5", OPUS, FABLE, blind=(HAIKU, FABLE))
    assert brain.readers(app, workspace.conn) == ("anthropic/claude-sonnet-5-5", [OPUS, "anthropic/claude-sonnet-5-5"])


def test_a_reader_that_fails_is_done_without_and_nothing_at_all_is_said_as_that(workspace, app, models):
    models.answers = {HAIKU: "1 formula x", OPUS: "1 x", FABLE: omp.OmpFailed("busy")}
    assert hand.read(app, workspace.conn, png(), lines(True))[0]["readings"] == ["x"]
    models.answers[HAIKU] = omp.OmpFailed("signed out")
    with pytest.raises(hand.NotRead):
        hand.read(app, workspace.conn, png(), lines(True))


def test_a_budget_that_is_used_up_sends_nothing(workspace, app, models, monkeypatch):
    monkeypatch.setattr(llm, "fits_budget", lambda conn, call: False)
    with pytest.raises(hand.NotRead):
        hand.read(app, workspace.conn, png(), lines(True))
    assert models.asked == []


def finished(app, started):
    for _ in range(200):
        task = app.tasks.snapshot(started["task"]["id"])
        if task["status"] != "running":
            return task
        time.sleep(0.01)
    raise AssertionError("it is still reading")


def test_off_means_nothing_is_sent(workspace, app, models, monkeypatch):
    from typer.testing import CliRunner

    from kitty.cli import app as cli

    body = {"picture": base64.b64encode(png()).decode(), "lines": lines(False), "quiet": False}
    assert web.get(app, workspace.conn, web.PREFIX, {}) == {"handwriting": False}
    with pytest.raises(APIError) as refused:
        web.post(app, workspace.conn, web.PREFIX + "/read", body)
    assert refused.value.status == 403 and models.asked == []
    monkeypatch.setenv("KITTY_HOME", str(workspace.settings.root))
    monkeypatch.chdir(workspace.settings.root)
    said = CliRunner().invoke(cli, ["rika", "handwriting", "on"])
    assert said.exit_code == 0 and web.get(app, workspace.conn, web.PREFIX, {}) == {"handwriting": True}
    assert stat.S_IMODE((workspace.settings.root / ".private/rika/hand.json").stat().st_mode) == 0o600
    models.answers = {HAIKU: "1 words late credit"}
    task = finished(app, web.post(app, workspace.conn, web.PREFIX + "/read", body))
    assert task["result"] == {"lines": [{"n": 1, "text": "late credit", "readings": []}]}
    models.answers = {HAIKU: omp.OmpFailed("signed out")}
    assert finished(app, web.post(app, workspace.conn, web.PREFIX + "/read", body))["status"] == "failed"
    for bad in ({**body, "lines": []}, {**body, "picture": "x"}, {**body, "lines": [{"n": 1}]}, {**body, "lines": lines(*[False] * 25)}, {"lines": lines(False)}):
        with pytest.raises(APIError) as refused:
            web.post(app, workspace.conn, web.PREFIX + "/read", bad)
        assert refused.value.status == 400
    assert web.post(app, workspace.conn, web.PREFIX, {"handwriting": False}) == {"handwriting": False}


def test_one_request_is_under_way_and_beside_it_one_for_an_old_page(workspace, app, models, monkeypatch):
    hand.allow(workspace.settings, True)
    gate = threading.Event()
    monkeypatch.setattr(hand, "read", lambda *given: gate.wait(5) and [])
    body = {"picture": base64.b64encode(png()).decode(), "lines": lines(False), "quiet": False}
    first, quiet = (web.post(app, workspace.conn, web.PREFIX + "/read", {**body, "quiet": quiet}) for quiet in (False, True))
    with pytest.raises(APIError) as refused:
        web.post(app, workspace.conn, web.PREFIX + "/read", body)
    assert refused.value.status == 409
    gate.set()
    assert {finished(app, started)["status"] for started in (first, quiet)} == {"completed"}


# What is kept ------------------------------------------------------------------------------

def said(*strokes, text="late credit", latex=None, unsure=()):
    return {"strokes": list(strokes), "text": text, "latex": latex, "unsure": list(unsure)}


@pytest.fixture
def page(workspace, front):  # noqa: F811
    """A page with two strokes and the switch on."""
    hand.allow(workspace.settings, True)
    book = front("/api/notes/notebooks", {"title": "Notes"})["id"]
    number = front("/api/notes/pages", {"notebook_id": book, "title": "Monday"})["id"]
    at = SimpleNamespace(number=number, path=f"/api/notes/pages/{number}", revision=1, book=book)

    def save(*elements):
        at.revision = front(at.path, {"revision": at.revision, "title": "Monday", "document": document(*elements)})["revision"]

    at.save = save
    at.hand = lambda: front(at.path + "/hand")
    at.found = lambda text: front(f"/api/search?q={text}&once=1").get("hand")
    save(element(eid="a"), element(eid="b", x=0))
    return at


def test_a_reading_holds_as_long_as_its_ink_is_what_was_read(workspace, front, page):  # noqa: F811
    kept = front(page.path + "/hand", {"lines": [said("a", "b")], "revision": page.revision})["lines"]
    assert [(line["strokes"], line["text"], line["latex"]) for line in kept] == [(["a", "b"], "late credit", None)]
    assert page.hand()["done"] and front("/api/notes/hand/next") == {"page": None}
    texts = lambda: [line["text"] for line in page.hand()["lines"]]
    page.save(element(eid="a", x=500, y=900), element(eid="b", x=650))
    assert texts() == ["late credit"], "moved ink is the same ink"
    assert not page.hand()["done"] and front("/api/notes/hand/next") == {"page": page.number}
    page.save(element(eid="a", x=500))
    assert texts() == [] and page.found("late") == []
    page.save(element(eid="a", x=500), element(eid="b", x=650))
    assert texts() == ["late credit"], "an Undo brings the reading back"
    page.save(element(eid="a", points=[[0, 0, .5], [90, 50, .9]]), element(eid="b"))
    assert texts() == [] and page.found("late") == []


def test_a_line_that_was_read_anew_takes_the_place_of_what_it_was(front, page):  # noqa: F811
    first = front(page.path + "/hand", {"lines": [said("a", text="late")], "revision": None})["lines"]
    assert not page.hand()["done"]
    second = front(page.path + "/hand", {"lines": [said("a", "b", text="late credit"), said("c", text="not there any more")], "revision": None})["lines"]
    assert [line["text"] for line in second] == ["late credit"] and second[0]["id"] != first[0]["id"]


def test_what_was_written_is_found_beside_the_titles_one_line_a_page(front, page):  # noqa: F811
    front(page.path + "/hand", {"lines": [said("a", text="late credit 3 pm"), said("b", text="late again")], "revision": None})
    other = front("/api/notes/pages", {"notebook_id": page.book, "title": "Late pages"})["id"]
    [hit] = page.found("late")
    assert (hit["page"], hit["title"], hit["text"]) == (page.number, "Monday", "late credit 3 pm")
    found = front("/api/search?q=late&once=1")
    assert [item["id"] for item in found["hits"] if item["kind"] == "note_page"] == [other]
    assert "hand" not in front("/api/search?q=late") and page.found("fee") == [] and page.found("cred%20la")
    spot = front(f"/api/notes/hand/spot?line={hit['line']}")
    assert spot["strokes"] == ["a"] and [item["id"] for item in spot["elements"]] == ["a", "b"]
    front("/api/notes/trash", {"items": [{"kind": "page", "id": page.number}]})
    assert page.found("late") == []


def test_a_settled_sign_is_kept_with_its_shape(front, page):  # noqa: F811
    doubt = {"at": 0, "to": 1, "choices": ["9", "q"], "strokes": ["a"]}
    [line] = front(page.path + "/hand", {"lines": [said("a", "b", text="9=x", latex="9=x", unsure=[doubt])], "revision": None})["lines"]
    assert line["unsure"] == [doubt]
    body = {"id": line["id"], "latex": "q=x", "text": "q=x", "unsure": [], "sign": {"shape": "AbCd", "choices": ["q", "9"], "chosen": "q"}}
    front(page.path + "/hand/settle", body)
    now = page.hand()
    assert [(one["latex"], one["unsure"]) for one in now["lines"]] == [("q=x", [])]
    assert now["signs"] == [{"shape": "AbCd", "choices": ["9", "q"], "chosen": "q"}]
    for bad, status in (({**body, "id": 999}, 404), ({**body, "sign": {**body["sign"], "chosen": "g"}}, 400)):
        with pytest.raises(APIError) as refused:
            front(page.path + "/hand/settle", bad)
        assert refused.value.status == status


def test_a_line_under_a_date_knows_its_entry_for_as_long_as_that_stands(front, page):  # noqa: F811
    task = front("/api/calendar/tasks", {"title": "Review", "description": "", "due": "2026-12-30", "timezone": "UTC", "priority": "normal", "status": "todo", "tags": [],
                                         "project": "", "subject_id": None, "calendar_id": "personal", "repeat_frequency": "", "repeat_interval": 1, "repeat_until": ""})
    given = {"stroke": "b", "kind": "task", "item": task["id"]}
    entry = {**given, "start": "2026-12-30"}
    assert front(page.path + "/hand/date", given) == {"dates": [entry]} and page.hand()["dates"] == [entry]
    front("/api/calendar/undo", {"id": task["undo_id"]})
    assert page.hand()["dates"] == []
    assert front(page.path + "/hand/date", {"stroke": "b"}) == {"dates": []}
    with pytest.raises(APIError):
        front(page.path + "/hand/date", {"stroke": "b", "kind": "goal", "item": "x"})


def test_his_letters_are_taken_from_sure_lines_and_are_gone_with_their_ink_their_page_and_the_switch(workspace, front, page):  # noqa: F811
    doubt = {"at": 0, "to": 1, "choices": ["9", "q"], "strokes": ["c"]}
    page.save(element(eid="a"), element(eid="b", x=0), element(eid="c", x=300))
    front(page.path + "/hand", {"lines": [said("a", text="late"), said("b", text="x", latex="x"), said("c", text="9", latex="9", unsure=[doubt])], "revision": None})
    lines = lambda: [(line["text"], line["latex"], [item["id"] for item in line["elements"]]) for line in front("/api/notes/hand/letters")["lines"]]
    assert lines() == [("x", "x", ["b"]), ("late", None, ["a"])]
    page.save(element(eid="b", x=0), element(eid="c", x=300))
    assert lines() == [("x", "x", ["b"])]
    front("/api/notes/trash", {"items": [{"kind": "page", "id": page.number}]})
    assert lines() == []
    front("/api/notes/trash/restore", {"items": [{"kind": "page", "id": page.number}]})
    hand.allow(workspace.settings, False)
    with pytest.raises(APIError) as refused:
        front("/api/notes/hand/letters")
    assert refused.value.status == 403


def test_what_rika_wrote_says_so_and_is_in_no_file_that_leaves_the_app(front, page):  # noqa: F811
    hers = element(eid="r", x=500, color="#beafea", by="rika")
    page.save(element(eid="a"), hers)
    assert [item.get("by") for item in front(page.path)["document"]["elements"]] == [None, "rika"]
    assert [item["id"] for item in front(page.path + "/export")["document"]["elements"]] == ["a"]
    for bad in ({**hers, "by": "him"}, {**element(kind="text", eid="t"), "by": "rika"}):
        with pytest.raises(APIError) as refused:
            page.save(element(eid="a"), bad)
        assert refused.value.status == 400


def test_while_it_is_off_there_is_nothing_of_it(workspace, front, page):  # noqa: F811
    front(page.path + "/hand", {"lines": [said("a")], "revision": None})
    hand.allow(workspace.settings, False)
    assert page.hand() == {"on": False, "done": True, "lines": [], "dates": [], "signs": []}
    assert page.found("late") is None and front("/api/notes/hand/next") == {"page": None}
    for path, body in ((page.path + "/hand", {"lines": [said("a")], "revision": None}), ("/api/notes/hand/spot?line=1", None), (page.path + "/hand/date", {"stroke": "a"})):
        with pytest.raises(APIError) as refused:
            front(path, body)
        assert refused.value.status == 403


# What Rika says about a spot --------------------------------------------------------------

def asks(page, spot="a" * 16, reading="\\int_{0}^{\\infty}\\frac{\\sin(x)}{x}dx"):
    return {"page": page.number, "spot": spot, "picture": base64.b64encode(png()).decode(), "reading": reading}


def test_a_spot_is_asked_about_once_with_its_picture_its_reading_the_title_and_the_class_and_nothing_else(workspace, app, models, front, page):  # noqa: F811
    subject = front("/api/study/subjects", {"action": "save", "name": "MATH 152", "color": "#4c9be8"})["item"]["id"]
    front(page.path + "/organize", {"subject_id": subject})
    front(page.path + "/hand", {"lines": [said("a", text="a secret beside it")], "revision": None})
    models.answers = {OPUS: "RESULT: $\\frac{\\pi}{2}$\nSAYS: The Dirichlet integral. No elementary antiderivative."}
    task = finished(app, web.post(app, workspace.conn, web.PREFIX + "/ask", asks(page)))
    answer = {"result": "\\frac{\\pi}{2}", "says": "The Dirichlet integral. No elementary antiderivative."}
    assert task["result"] == {"answer": answer}
    [body] = models.asked
    system, user = body["messages"]
    assert user["content"][0]["text"] == "Class: MATH 152\nPage: Monday\nRead there: \\int_{0}^{\\infty}\\frac{\\sin(x)}{x}dx"
    assert [part["type"] for part in user["content"]] == ["text", "image_url"] and "secret" not in json.dumps(system) + user["content"][0]["text"]
    assert [row["state"] for row in workspace.conn.execute("SELECT state FROM ai_reviews")] == ["completed"]
    # The same ink again: at once, and nobody is asked. Other ink is another question.
    assert web.post(app, workspace.conn, web.PREFIX + "/ask", asks(page)) == {"answer": answer} and len(models.asked) == 1
    finished(app, web.post(app, workspace.conn, web.PREFIX + "/ask", asks(page, spot="b" * 16)))
    assert len(models.asked) == 2


def test_the_model_pinned_for_her_chat_answers(workspace, app, models, page):
    brain.save(workspace.settings, "omp", {}, model="anthropic/claude-sonnet-5-5")
    models.answers = {"anthropic/claude-sonnet-5-5": "RESULT: -\nSAYS: A free body diagram."}
    assert hand_ask.ask(app, workspace.conn, page.number, "c" * 16, png(), "") == {"result": "", "says": "A free body diagram."}
    assert "Nothing was read" in models.asked[0]["messages"][1]["content"][0]["text"]


@pytest.mark.parametrize(("said", "result", "says"), [
    ("RESULT: -\nSAYS: Newton's second law.", "", "Newton's second law."),
    ("Sure!\n**RESULT:** `x = 4`\n**SAYS:** Two roots,\nalso $x=-10$.", "x = 4", "Two roots, also $x=-10$."),
    ("result: none\nsays: " + "word " * 60, "", "word " * 31 + "word\u2026"),
    ("RESULT: 1\nSAYS: " + "a " * 70 + "$" + "x+" * 40 + "x$", "1", "a " * 69 + "a\u2026"),
    ("I think it is a rocket.", "", ""),
])
def test_an_answer_is_a_result_and_two_lines(said, result, says):
    assert hand_ask.answer_in(said) == {"result": result, "says": says}


def test_a_failure_is_one_line_and_is_not_kept(workspace, app, models, page, monkeypatch):
    def line():
        return finished(app, web.post(app, workspace.conn, web.PREFIX + "/ask", asks(page)))["error"]

    models.answers = {OPUS: omp.OmpFailed("signed out of /home/someone")}
    assert line() == hand_ask.FAILED
    models.answers = {OPUS: "no idea"}
    assert line() == hand_ask.FAILED
    models.answers = {OPUS: "RESULT: -\nSAYS: I can\u2019t read this."}
    assert finished(app, web.post(app, workspace.conn, web.PREFIX + "/ask", asks(page)))["result"]["answer"]["says"] == "I can\u2019t read this."
    assert workspace.conn.execute("SELECT COUNT(*) FROM hand_answers").fetchone()[0] == 0
    count = len(models.asked)
    monkeypatch.setattr(llm, "fits_budget", lambda conn, call: False)
    assert line() == hand_ask.SPENT
    models.catalog = listed(HAIKU, "anthropic/claude-sonnet-5-5", OPUS, blind=(HAIKU, "anthropic/claude-sonnet-5-5", OPUS))
    assert line() == hand_ask.NOBODY and len(models.asked) == count
    hand.allow(workspace.settings, False)
    for body, status in ((asks(page), 403), ({**asks(page), "spot": "x"}, 400), ({**asks(page), "page": 0}, 400), ({**asks(page), "title": "no"}, 400), ({**asks(page), "picture": "x"}, 403)):
        with pytest.raises(APIError) as refused:
            web.post(app, workspace.conn, web.PREFIX + "/ask", body)
        assert refused.value.status == status
