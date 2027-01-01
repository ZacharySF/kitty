"""The Resumes page's routes: what they answer, what they refuse, and who hears of a change."""
from __future__ import annotations

import base64
import dataclasses
import json
import time
from pathlib import Path
from types import SimpleNamespace

import pymupdf
import pytest

from kitty import web_resume
from kitty.core import favorites, resumes
from kitty.core.resume import build, library, studio
from kitty.web_server import APIError, route_module, route_pack
from kitty.web_tasks import TaskRunner
from test_resume_library import VOCABULARY, job
from test_resume_start import LETTER
from test_resume_studio import folder, lines  # noqa: F401


@pytest.fixture
def app(workspace):
    said = []
    made = SimpleNamespace(settings=workspace.settings, config=dataclasses.replace(workspace.config, resume_terms=VOCABULARY), modules=("applyai", "resume"),
                           live=SimpleNamespace(broadcast=said.append, said=said), tasks=TaskRunner())
    web_resume.start(made)
    yield made
    web_resume.stop(made)
    made.tasks.close()


@pytest.fixture
def here(app, workspace, folder):  # noqa: F811
    library.move(workspace.conn, str(folder))
    return app


def get(app, space, route, **query):
    return web_resume.get(app, space.conn, f"/api/resume{route}", {key: str(value) for key, value in query.items()})


def post(app, space, route, **body):
    return web_resume.post(app, space.conn, f"/api/resume{route}", body)


def test_the_page_belongs_to_its_own_module_and_needs_typst():
    assert route_module("/api/resume/do") == "resume" and route_pack("/api/resume") == "typst"
    assert route_module("/api/resumes") == "applyai" and route_pack("/api/resumes") is None


def test_other_routes_are_left_alone(app, workspace):
    assert web_resume.get(app, workspace.conn, "/api/resumes", {}) is None and web_resume.post(app, workspace.conn, "/api/resumes/register", {}) is None
    for path in ("/nothing", "/do"):
        with pytest.raises(APIError) as refused:
            get(app, workspace, path)
        assert refused.value.status in (404, 409)


def test_a_workspace_without_resumes_can_start_from_a_file(app, workspace):
    first = get(app, workspace, "")
    assert first["versions"] == [] and first["folder"].endswith("resumes/sources")
    with pytest.raises(APIError, match="no resume yet"):
        get(app, workspace, "/open", id="x.yaml")
    made = post(app, workspace, "/start", title="Software", name="devon.txt", data=base64.b64encode(LETTER.encode()).decode())
    assert made == {"id": "Software.yaml"} and get(app, workspace, "/open", id="Software.yaml")["doc"]["name"] == "Devon Lee"
    assert [card["title"] for card in get(app, workspace, "")["versions"]] == ["Software"]


def test_the_window_with_only_the_resumes_has_the_recruiter_lists_rika_has(here, workspace, tmp_path, monkeypatch):
    lists = tmp_path / "rika" / "data" / studio.LISTS
    lists.parent.mkdir(parents=True)
    panel = {"title": "What I look for", "url": "https://example.org", "date": "2026-01-01", "asks": ["Knives"]}
    lists.write_text(json.dumps({"roles": [{"role": "Cook", "aliases": [], "intern": False, "videos": 1, "latest": panel, "repeated": []}]}))
    assert get(here, workspace, "")["roles"] == []
    monkeypatch.setenv(library.OF, str(tmp_path / "rika"))
    web_resume.stop(here)
    web_resume.start(here)  # as in that window's own program
    assert get(here, workspace, "")["roles"] == ["Cook"]


def test_or_from_an_empty_page(app, workspace):
    assert post(app, workspace, "/start", title="Software", person="Devon Lee") == {"id": "Software.yaml"}
    assert get(app, workspace, "/open", id="Software.yaml")["doc"]["name"] == "Devon Lee"


@pytest.mark.parametrize("body", [{}, {"title": "A"}, {"title": 3, "person": "B"}, {"title": "A", "name": "x.pdf", "data": "!!"}, {"title": "A", "person": "B", "extra": 1}])
def test_a_wrong_request_is_named_and_writes_nothing(app, workspace, body):
    with pytest.raises(APIError) as refused:
        post(app, workspace, "/start", **body)
    assert refused.value.status == 400 and not (workspace.settings.root / "resumes" / "sources").exists()


def test_a_change_answers_the_window_that_made_it_and_tells_the_others(here, workspace):
    at = lines(get(here, workspace, "/open", id="first.yaml"))["Built a pressure sensor board"]["at"]
    after = post(here, workspace, "/do", id="first.yaml", step={"do": "set", "at": at, "value": "Made a pressure sensor board"}, window="w1")
    assert "Made a pressure sensor board" in lines(after) and "page" not in after
    assert here.live.said == [{"type": "resume", "files": ["common.yaml"], "window": "w1"}]
    post(here, workspace, "/undo", id="first.yaml", window="w1")
    assert "Built a pressure sensor board" in lines(get(here, workspace, "/open", id="first.yaml")) and len(here.live.said) == 2


def test_a_resume_can_be_taken_away(here, workspace, folder):  # noqa: F811
    assert [card["id"] for card in post(here, workspace, "/remove", id="second.yaml", window="w1")["versions"]] == ["first.yaml"]
    assert here.live.said == [{"type": "resume", "files": ["second.yaml"], "window": "w1"}] and not (folder / "second.yaml").exists()


def test_a_change_by_another_program_reaches_every_window(here, workspace, folder):  # noqa: F811
    get(here, workspace, "/open", id="first.yaml")
    (folder / "first.yaml").write_text((folder / "first.yaml").read_text().replace("Boats and buoys", "Buoys"))
    for _ in range(100):
        if here.live.said:
            break
        time.sleep(0.05)
    assert here.live.said == [{"type": "resume", "files": ["first.yaml"], "window": ""}]


def test_the_page_is_a_read_of_its_own(here, workspace):
    page = get(here, workspace, "/page", id="first.yaml")
    assert page["mark"] == get(here, workspace, "/open", id="first.yaml")["mark"] and page["spans"][0][0][0] == "Jordan"
    assert get(here, workspace, "/status", id="first.yaml")["fits"] is True


@pytest.mark.parametrize("path, body, status, message", [
    ("/do", {"id": "first.yaml", "step": {"do": "fly", "at": ["first.yaml", "about"]}, "window": ""}, 422, "no such change"),
    ("/do", {"id": "first.yaml", "step": {"do": "set", "at": ["../bank.yaml", "person"], "value": "x"}, "window": ""}, 422, "not a file"),
    ("/do", {"id": "first.yaml"}, 400, "step"), ("/restore", {"id": "first.yaml", "moment": "../../x", "window": ""}, 422, "no longer kept"),
    ("/copy", {"id": "first.yaml", "title": "!!!", "window": ""}, 422, "letters"), ("/nothing", {}, 404, ""),
])
def test_refusals_are_plain(here, workspace, path, body, status, message):
    with pytest.raises(APIError) as refused:
        post(here, workspace, path, **body)
    assert refused.value.status == status and message in str(refused.value)


def test_exporting_writes_the_pdf_and_files_it_with_applyai(here, workspace, folder):  # noqa: F811
    made = post(here, workspace, "/save", ids=["first.yaml"], window="")
    assert [one["id"] for one in made["saved"]] == ["first.yaml"] and (folder.parent / "Jordan_Lee_first_Resume.pdf").is_file()
    filed = resumes.get_resume_by_label(workspace.conn, "first")
    assert filed.active and get(here, workspace, "")["filed"] == {"first.yaml": filed.id}
    data, kind, name = web_resume.download(here, workspace.conn, "/api/resume/pdf", {"id": "first.yaml"})
    assert data.startswith(b"%PDF-") and kind == "application/pdf" and name is None
    assert web_resume.download(here, workspace.conn, "/api/resume", {}) is None
    with pytest.raises(APIError, match="Export"):
        web_resume.download(here, workspace.conn, "/api/resume/pdf", {"id": "second.yaml"})


def test_without_applyai_exporting_writes_only_the_pdf(here, workspace):
    here.modules = ("resume",)
    post(here, workspace, "/save", ids=["first.yaml"], window="")
    assert resumes.list_resumes(workspace.conn) == [] and get(here, workspace, "")["tracks"] is None


def test_a_pdf_exported_in_the_window_alone_is_filed_when_the_page_opens(here, workspace, folder):  # noqa: F811
    (folder.parent / "Jordan_Lee_second_Resume.pdf").write_bytes(b"%PDF-1.7 the person's own")
    modules, here.modules = here.modules, ("resume",)
    post(here, workspace, "/save", ids=["first.yaml"], window="")
    here.modules = modules
    filed = get(here, workspace, "")["filed"]
    assert list(filed) == ["first.yaml"], "and a file nobody exported is left alone"
    assert get(here, workspace, "")["filed"] == filed and len(resumes.list_resumes(workspace.conn)) == 1
    # Exported there again after a change, it is the new one that is sent.
    here.modules = ("resume",)
    post(here, workspace, "/do", id="first.yaml", step={"do": "set", "at": ["first.yaml", "about"], "value": "Buoys"}, window="")
    line = get(here, workspace, "/open", id="first.yaml")["doc"]["sections"][0]["entries"][0]["lines"][0]
    post(here, workspace, "/do", id="first.yaml", step={"do": "set", "at": line["at"], "value": "Built another board"}, window="")
    post(here, workspace, "/save", ids=["first.yaml"], window="")
    here.modules = modules
    assert get(here, workspace, "")["filed"] == filed
    sent = Path(resumes.get_resume(workspace.conn, filed["first.yaml"]).file_path).read_bytes()
    assert sent == (folder.parent / "Jordan_Lee_first_Resume.pdf").read_bytes()


def test_an_exported_resume_can_be_sent_for_a_track(here, workspace):
    post(here, workspace, "/save", ids=["first.yaml"], window="")
    first = get(here, workspace, "")["filed"]["first.yaml"]
    assert {one["name"]: one["resume"] for one in post(here, workspace, "/use", resume=first, track="embedded")["tracks"]}["embedded"] == first
    assert get(here, workspace, "")["pdfs"] == [{"id": first, "label": "first"}]
    for wrong, said in ((first + 1, "no such PDF"), ("first", "resume")):
        with pytest.raises(APIError, match=said):
            post(here, workspace, "/use", resume=wrong, track="embedded")


def test_a_job_from_the_list_is_held_against_the_page_and_can_have_its_own_copy(here, workspace):
    made = job(workspace.conn, "Firmware Intern", company="Acme", text="Requirements\n- C and Rust\n- Experience with Acme boards")
    favorites.favorite(workspace.conn, [made.id])
    assert [one["title"] for one in get(here, workspace, "/jobs", q="")["jobs"]] == ["Firmware Intern"] and get(here, workspace, "/jobs", q="zebra")["jobs"] == []
    found = get(here, workspace, "/match", id="first.yaml", job=made.id)
    assert found["job"] == {"id": made.id, "company": "Acme", "title": "Firmware Intern"} and {term["name"] for line in found["lines"] for term in line["terms"]} == {"C", "Rust"}
    assert post(here, workspace, "/match", id="first.yaml", posting="Requirements\n- Python")["lines"][0]["terms"][0]["state"] == "shown"
    tailored = post(here, workspace, "/tailor", job=made.id, window="")
    assert tailored == {"id": "first.yaml", "copy": False}
    assert post(here, workspace, "/tailor", job=made.id, id="first.yaml", window="") == {"id": "Acme_Firmware_Intern.yaml", "copy": True}
    assert post(here, workspace, "/tailor", job=made.id, window="") == {"id": "Acme_Firmware_Intern.yaml", "copy": True}
    assert get(here, workspace, "")["copies"] == {"Acme_Firmware_Intern.yaml": {"id": made.id, "company": "Acme", "title": "Firmware Intern"}}


def test_what_a_track_asks_for(here, workspace):
    job(workspace.conn, "One", text="Python and SQL", tracks=["software"])
    found = get(here, workspace, "/demand", id="first.yaml", track="software")
    assert found["postings"] == 1 and {one["name"]: one["state"] for one in found["terms"]} == {"Python": "shown", "SQL": "gap"}


def test_what_the_person_does_with_a_suggestion_is_remembered_by_its_reason(here, workspace):
    line = lines(get(here, workspace, "/open", id="first.yaml"))["Built a pressure sensor board"]
    for used, why in ((True, "names the language"), (False, "shorter"), (True, "")):
        idea = here.resume.studio(workspace.conn).suggest("first.yaml", line["key"], f"Built a pressure sensor board in C{'' if used else ' '}" + ("" if why else ", tested"), why)
        post(here, workspace, "/answer", id="first.yaml", idea=idea["id"], yes=used, window="")
    assert [tuple(row) for row in workspace.conn.execute("SELECT why, used FROM resume_answers ORDER BY id")] == [("names the language", 1), ("shorter", 0)]


def test_another_folder_and_rika_are_the_persons_choice(app, workspace, folder):  # noqa: F811
    assert get(app, workspace, "")["rika"] is False and post(app, workspace, "/rika", on=True)["rika"] is True
    moved = post(app, workspace, "/folder", path=str(folder))
    assert moved["folder"] == str(folder) and len(moved["versions"]) == 2
    with pytest.raises(APIError, match="no such folder"):
        post(app, workspace, "/folder", path="/nowhere")
    assert post(app, workspace, "/folder", path="")["versions"] == []


def test_the_facts_that_may_be_printed_are_there_for_the_score(here, workspace):
    found = get(here, workspace, "/facts", id="first.yaml")["facts"]
    assert {"id": "gauge.radio", "about": "Tide Gauge", "text": "Sent readings over LoRa every ten minutes"} in found


def test_the_feedback_on_a_page_is_a_pdf_with_the_page_and_numbers_where_to_look(here, workspace):
    board = lines(get(here, workspace, "/open", id="first.yaml"))["Built a pressure sensor board"]["key"]
    told = {
        "heading": "Embedded #software", "said": "What 137 postings ask for", "brief": ["Fit 37%, likely between 32% and 53%."], "heat": [],
        "scores": [{"name": "Fit", "value": 0.371, "low": 0.32, "high": 0.53, "beside": "Over 95% score lower",
                    "bars": [{"name": "Skills asked for", "share": 0.6, "why": "Of the 12 skills"}, {"name": "Work of this kind", "share": None, "why": ""}]}],
        "todo": [{"title": "True, but not on the page", "rows": [{"name": "Kalman filter", "text": "Tide Gauge: Tuned the loop", "gain": "+4", "key": board},
                                                                 {"name": "Code review", "text": "Two of them", "gain": "", "key": None}]},
                 {"title": "Worth a look", "rows": [{"name": "Tide Gauge", "text": "One more thing there", "gain": "", "key": board}]}],
        "rest": [{"title": "Missing", "text": "Rust 12%"}],
    }
    answer = post(here, workspace, "/feedback", id="first.yaml", **told)
    assert answer["filename"] == "Feedback on first.pdf" and here.live.said == []
    with pymupdf.open(stream=base64.b64decode(answer["data"])) as doc:
        text, foot = doc[0].get_text(), doc[0].rect.height - 60
        words = [word[4] for word in doc[0].get_text("words") if word[1] < foot]
    for said in ("Feedback on first", "Embedded #software", "What 137 postings ask for", "likely between 32% and 53%.", "37", "Likely 32 to 53", "Skills asked for", "Kalman filter", "+4", "One more thing there", "Rust 12%"):
        assert said in text, said
    assert "Work of this kind" not in text  # there was nothing to judge
    assert words.count("1") == 3 and "2" not in words  # two rows about one line share its number, which also stands on the picture


def test_the_feedback_ends_with_where_recruiters_look(here, workspace):
    seen = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 8, 10), True)
    seen.clear_with(120)
    told = {"heading": "", "said": "", "brief": [], "scores": [], "todo": [], "rest": [], "heat": [base64.b64encode(seen.tobytes("png")).decode()]}
    with pymupdf.open(stream=base64.b64decode(post(here, workspace, "/feedback", id="first.yaml", **told)["data"])) as doc:
        assert "Where recruiters look" in doc[-1].get_text() and doc[-1].get_images()
    for wrong in ("%%%", base64.b64encode(b"GIF89a").decode(), 3):
        with pytest.raises(APIError) as refused:
            post(here, workspace, "/feedback", id="first.yaml", **told | {"heat": [wrong]})
        assert refused.value.status == 400


def test_the_pages_typeface_is_served_and_nothing_else(here, workspace):
    page = get(here, workspace, "/page", id="first.yaml")
    for font in {*page["faces"].values(), *page["hand"]}:
        assert web_resume.download(here, workspace.conn, f"/api/resume/paper/{font}", {})[1] in ("font/otf", "font/ttf")
    with pytest.raises(APIError) as absent:
        web_resume.download(here, workspace.conn, "/api/resume/paper/../../model.py", {})
    assert absent.value.status == 404


def test_a_computer_without_typst_says_where_to_get_it(here, workspace, monkeypatch):
    def none():
        raise build.BuildError("Typst isn't installed: download it in Settings > Modules")
    monkeypatch.setattr(build, "program", none)
    with pytest.raises(APIError, match="Settings > Modules") as refused:
        get(here, workspace, "/page", id="first.yaml")
    assert refused.value.status == 409
