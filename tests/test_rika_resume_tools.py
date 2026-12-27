"""Rika's resume tools: what she reads, what she never sees, and that only the person changes a line."""
from __future__ import annotations

import dataclasses
import json
import threading
from types import SimpleNamespace

import pytest

from kitty import web_resume
from kitty.core import applications
from kitty.core.resume import library
from kitty.core.rika import resume_tools, tools
from kitty.core.rika.tools import Context, ToolError, validate
from test_resume_library import VOCABULARY, filed, job
from test_resume_studio import folder, lines  # noqa: F401 — two resumes and a fact file

TOOLS = {tool.name: tool for tool in resume_tools.TOOLS}
SENSOR = "Built a pressure sensor board"


@pytest.fixture
def ctx(workspace, folder):  # noqa: F811
    said = []
    app = SimpleNamespace(settings=workspace.settings, config=dataclasses.replace(workspace.config, resume_terms=VOCABULARY),
                          modules=("applyai", "resume"), mutation_lock=threading.Lock(), live=SimpleNamespace(broadcast=said.append, said=said))
    web_resume.start(app)
    library.move(workspace.conn, str(folder))
    library.show_to_rika(workspace.conn, True)
    yield Context(app, workspace.conn)
    web_resume.stop(app)


def run(ctx, name, /, **args):
    validate(TOOLS[name].parameters, args)
    return TOOLS[name].run(ctx, args)


def desk(ctx):
    return ctx.app.resume.studio(ctx.conn)


def printed(answer):
    """Every line of `read_resume` by its text."""
    return {line["text"]: line for section in answer.data["sections"] for entry in section.get("entries", ()) for line in entry["lines"]}


def key(ctx, text=SENSOR):
    return printed(run(ctx, "read_resume", resume_id="first.yaml"))[text]["key"]


# ---- when they answer ---------------------------------------------------------------------------------

def test_they_belong_to_the_resumes_module_and_only_the_opt_in_waits_for_a_tap():
    assert {name: (tool.effect, tool.reversible) for name, tool in TOOLS.items()} == {
        "list_resumes": ("read", False), "read_resume": ("read", False), "suggest_resume_line": ("change", True),
        "tailor_resume": ("change", False), "enable_resume_help": ("outward", False)}
    assert set(TOOLS) <= set(tools.available(SimpleNamespace(settings=SimpleNamespace(demo=True), modules=("resume",))))
    assert not set(TOOLS) & set(tools.available(SimpleNamespace(settings=SimpleNamespace(demo=True), modules=("applyai",))))


@pytest.mark.parametrize("name, args", [
    ("list_resumes", {}), ("read_resume", {"resume_id": "first.yaml"}), ("tailor_resume", {"job_id": 1}),
    ("suggest_resume_line", {"resume_id": "first.yaml", "line": "s0.e0.b0", "text": "Built a board", "why": "Shorter"})])
def test_without_the_opt_in_or_a_resume_they_say_so(ctx, workspace, tmp_path, name, args):
    library.show_to_rika(ctx.conn, False)
    with pytest.raises(ToolError, match="enable_resume_help"):
        run(ctx, name, **args)
    library.show_to_rika(ctx.conn, True)
    library.move(ctx.conn, "")
    with pytest.raises(ToolError, match="no resume yet"):
        run(ctx, name, **args)


def test_the_opt_in_card_says_what_leaves_and_how_to_turn_it_off(ctx):
    library.show_to_rika(ctx.conn, False)
    summary, detail = TOOLS["enable_resume_help"].describe(ctx, {})
    assert summary == "Let Rika read your resumes"
    assert "never your name or contact details" in detail and "model provider" in detail and "Resumes page" in detail
    assert library.shown_to_rika(ctx.conn) is False
    run(ctx, "enable_resume_help")
    assert library.shown_to_rika(ctx.conn) is True


# ---- reading ------------------------------------------------------------------------------------------

def test_the_list_says_what_each_is_for_and_how_it_did(ctx, workspace):
    sent = applications.record_application(ctx.conn, job(ctx.conn, "Firmware Intern").id, resume_id=filed(workspace))
    applications.set_status(ctx.conn, sent.id, "interview")
    found = run(ctx, "list_resumes")
    assert found.data["resumes"] == [
        {"id": "first.yaml", "title": "first", "for": "Boats and buoys", "pdf_current": False, "sent": 1, "answered": 1},
        {"id": "second.yaml", "title": "second", "for": "", "pdf_current": False, "sent": 0, "answered": 0}]
    assert found.summary == "Found 2 resumes"


def test_a_resume_that_cannot_be_read_is_listed_without_quoting_it(ctx, folder):  # noqa: F811
    (folder / "second.yaml").write_text("sections: [Call 361-555-0142\n")
    broken = run(ctx, "list_resumes").data["resumes"][1]
    assert "Resumes page" in broken["problem"] and "0142" not in json.dumps(broken)


def test_reading_one_gives_its_lines_their_facts_and_what_is_unused(ctx):
    answer = run(ctx, "read_resume", resume_id="first.yaml")
    projects, experience, skills = answer.data["sections"]
    gauge = projects["entries"][0]
    assert (gauge["title"], gauge["dates"], gauge["tags"]) == ("Tide Gauge", "2026-05 to 2026-08", ["C", "STM32"])
    assert gauge["lines"][0] == {"key": "s0.e0.b0", "text": SENSOR, "facts": [{"id": "gauge.sensor", "text": SENSOR}]}
    assert [line["text"] for line in gauge["lines"]] == [SENSOR, "Cut drift from 9 mm to 2 mm"]  # what it prints
    assert gauge["careful"] == "The case was a friend's work"
    assert experience["entries"][0]["org"] == "Example State University"
    assert skills["groups"] == [{"label": "Languages", "items": ["C", "Python"]}]
    spare = run(ctx, "read_resume", resume_id="second.yaml").data["sections"][1]["entries"][0]
    assert "unused_facts" not in spare  # every fact of the lab has a line


def test_a_fact_that_no_line_uses_is_offered(ctx, folder):  # noqa: F811
    bank = folder.parent / "bank.yaml"
    bank.write_text(bank.read_text().replace("      limits:", '      hours: {fact: "Ran for 300 hours", source: log}\n      limits:'))
    gauge = run(ctx, "read_resume", resume_id="first.yaml").data["sections"][0]["entries"][0]
    assert gauge["unused_facts"] == [{"id": "gauge.hours", "text": "Ran for 300 hours"}]


def test_the_person_stays_out_of_everything_she_reads(ctx, folder):  # noqa: F811
    common, first, bank = folder / "common.yaml", folder / "first.yaml", folder.parent / "bank.yaml"
    common.write_text(common.read_text().replace("Keep the repair log", "Keep the Lee repair log, jordan.lee@example.com or (361) 555-0142")
                      .replace("  - jordan.lee@example.com", '  - jordan.lee@example.com\n  - "github.com/buoys"'))
    first.write_text(first.read_text().replace("Boats and buoys", "Boats, by Jordan Lee").replace("Drew the time on e-paper", "Drew github.com/buoys/clock on e-paper in Austin, TX"))
    bank.write_text(bank.read_text().replace("Keeps the repair log", "Jordan Avery Lee keeps the log; call +1 361 555 0142")
                    .replace('sensor: {fact: "Built a pressure sensor board",', 'sensor: {fact: "Secret buyer paid for it", confidential: true,'))
    (folder / "Jordan_Lee.yaml").write_text(first.read_text())
    told = json.dumps([run(ctx, "read_resume", resume_id="first.yaml").data, run(ctx, "list_resumes").data], ensure_ascii=False)
    for hidden in ("Jordan", "Lee", "Avery", "example.com", "555", "Austin", "github.com/buoys", "Secret buyer"):
        assert hidden not in told, hidden
    assert "Keep the [name] repair log, [email] or [phone]" in told and "9 mm to 2 mm" in told and "2026-05 to 2026-08" in told
    masked = next(one["id"] for one in run(ctx, "list_resumes").data["resumes"] if "[name]" in one["id"])
    answer = run(ctx, "read_resume", resume_id=masked)
    assert answer.data["title"] == "[name]" and "Lee" not in answer.summary


def test_what_a_coding_agent_just_wrote_is_read_and_told_to_the_page(ctx, folder):  # noqa: F811
    run(ctx, "list_resumes")
    (folder / "first.yaml").write_text((folder / "first.yaml").read_text().replace("Boats and buoys", "Buoys"))
    assert run(ctx, "list_resumes").data["resumes"][0]["for"] == "Buoys"
    assert {"type": "resume", "files": ["first.yaml"], "window": ""} in ctx.app.live.said


def test_an_unknown_resume_is_refused(ctx):
    for name in ("missing.yaml", "../bank.yaml", "common.yaml"):
        with pytest.raises(ToolError, match="no resume"):
            run(ctx, "read_resume", resume_id=name)


# ---- suggesting ---------------------------------------------------------------------------------------

def test_a_suggestion_waits_beside_the_line_and_undo_dismisses_it(ctx, folder):  # noqa: F811
    before = (folder / "common.yaml").read_text()
    made = run(ctx, "suggest_resume_line", resume_id="first.yaml", line=key(ctx), text="Built the pressure sensor board", why="Names the one board")
    idea, = lines(desk(ctx).open("first.yaml"))[SENSOR]["ideas"]
    assert (idea["text"], idea["why"]) == ("Built the pressure sensor board", "Names the one board")
    assert (folder / "common.yaml").read_text() == before and ctx.app.live.said[-1]["type"] == "resume"
    TOOLS["suggest_resume_line"].undo(ctx, made.undo)
    assert lines(desk(ctx).open("first.yaml"))[SENSOR]["ideas"] == []
    assert ctx.conn.execute("SELECT count(*) FROM resume_answers").fetchone()[0] == 0  # Rika's own step back teaches nothing
    with pytest.raises(ToolError, match="gone"):
        TOOLS["suggest_resume_line"].undo(ctx, made.undo)


def test_a_claim_without_a_fact_is_refused_with_the_reason(ctx):
    with pytest.raises(ToolError, match="no fact supports.*40"):
        run(ctx, "suggest_resume_line", resume_id="first.yaml", line=key(ctx), text="Built 40 pressure sensor boards", why="Bigger")
    with pytest.raises(ToolError, match="prints no line"):
        run(ctx, "suggest_resume_line", resume_id="first.yaml", line="s9.e0.b0", text="Built a board", why="Shorter")
    for bad in ({"why": ""}, {"why": "x" * 201}, {"text": " "}):
        with pytest.raises(ToolError):
            run(ctx, "suggest_resume_line", **{"resume_id": "first.yaml", "line": key(ctx), "text": "Built a board", "why": "Shorter"} | bad)


def test_hidden_words_come_back_in_a_suggestion_and_never_reach_the_page_as_marks(ctx, folder):  # noqa: F811
    common = folder / "common.yaml"
    common.write_text(common.read_text().replace("Keep the repair log", "Keep the Lee repair log"))
    line = printed(run(ctx, "read_resume", resume_id="first.yaml"))["Keep the [name] repair log"]["key"]
    run(ctx, "suggest_resume_line", resume_id="first.yaml", line=line, text="Keep up the [name] repair log", why="Active")
    assert lines(desk(ctx).open("first.yaml"))["Keep the Lee repair log"]["ideas"][0]["text"] == "Keep up the Lee repair log"
    with pytest.raises(ToolError, match=r"\[email\]"):
        run(ctx, "suggest_resume_line", resume_id="first.yaml", line=line, text="Keep the repair log at [email]", why="Active")


# ---- tailoring ----------------------------------------------------------------------------------------

def test_tailoring_makes_the_jobs_own_copy_once_and_says_where_it_stands(ctx, folder):  # noqa: F811
    made = job(ctx.conn, "Clock Intern", company="Acme", text="Requirements\n- Python and C\n- LoRa radio\n- Kubernetes")
    answer = run(ctx, "tailor_resume", job_id=made.id)
    assert answer.data["resume"] == {"id": "Acme_Clock_Intern.yaml", "title": "Acme Clock Intern"} and (folder / "Acme_Clock_Intern.yaml").is_file()
    assert answer.client == {"type": "navigate", "view": "workshop", "params": {"id": "Acme_Clock_Intern.yaml"}}
    assert "Python" in answer.data["shows"] and "Kubernetes" in answer.data["lacks"] and answer.data["only_lists"] == []
    assert answer.data["could_show"] == [{"term": "LoRa", "fact": "gauge: Tide Gauge"}]
    assert answer.summary.startswith("Copied first for Clock Intern at Acme")
    again = run(ctx, "tailor_resume", job_id=made.id, resume_id="second.yaml")
    assert again.data["resume"] == answer.data["resume"] and "already" in again.summary
    assert len(list(folder.glob("Acme*.yaml"))) == 1


def test_tailoring_can_start_from_a_named_resume(ctx):
    made = job(ctx.conn, "Clock Intern", company="Acme", text="Python")
    assert run(ctx, "tailor_resume", job_id=made.id, resume_id="second.yaml").data["lacks"] == [] and "Copied second" in run(
        ctx, "tailor_resume", job_id=job(ctx.conn, "Other Intern", company="Acme", text="Python").id, resume_id="second.yaml").summary


def test_tailoring_needs_a_job_with_a_description_and_applyai(ctx, folder):  # noqa: F811
    bare = job(ctx.conn, "Mystery", text="  ")
    for ident, message in ((bare.id, "description"), (99999, "No job")):
        with pytest.raises(ToolError, match=message):
            run(ctx, "tailor_resume", job_id=ident)
    ctx.app.modules = ("resume",)
    with pytest.raises(ToolError, match="applyai"):
        run(ctx, "tailor_resume", job_id=bare.id)
    assert sorted(path.name for path in folder.glob("*.yaml")) == ["common.yaml", "first.yaml", "second.yaml"]
