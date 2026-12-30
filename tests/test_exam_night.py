"""The night before an exam: which pages it gets, and what was erased on them and written again (server/src/notes/exam.rs)."""
from __future__ import annotations

import pytest
from test_notes import document, element, front  # noqa: F401 - fixture and helpers

from kitty.core import notes
from kitty.core.rika import hand
from kitty.web_server import APIError

DAY = 86_400_000
TODAY = 1_800_000_000_000


@pytest.fixture
def course(front):  # noqa: F811
    """`write(title, subject, *elements)` makes a drawing page; `pages(…)` asks for the exam's."""
    subjects = {name: front("/api/study/subjects", {"action": "save", "name": name, "color": "#4c9be8"})["item"]["id"] for name in ("MATH 152", "MATH 152 lab", "PHYS 206")}
    book = front("/api/notes/notebooks", {"title": "Notes"})["id"]

    class Course:
        ids = subjects

        def write(self, title, subject, *elements):
            made = front("/api/notes/pages", {"notebook_id": book, "title": title, "subject_id": subjects[subject]})
            front(f"/api/notes/pages/{made['id']}", {"revision": made.get("revision", 1), "title": title, "document": document(*elements)})
            return made["id"]

        def pages(self, *names, since=TODAY - 30 * DAY, until=TODAY):
            asked = ",".join(str(subjects[name]) for name in names or ("MATH 152", "MATH 152 lab"))
            return front(f"/api/notes/exam?subjects={asked}&from={since}&to={until}")

    return Course()


def test_the_pages_of_the_course_and_its_lab_written_in_that_time_come_in_their_order(course):
    course.write("Late", "MATH 152", element(eid="a", at=TODAY - DAY))
    course.write("Before the last exam", "MATH 152", element(eid="a", at=TODAY - 40 * DAY))
    course.write("Corrected since", "MATH 152", element(eid="a", at=TODAY - 40 * DAY), element(eid="b", at=TODAY - 40 * DAY), element(eid="c", at=TODAY - DAY))
    course.write("Lab", "MATH 152 lab", element(eid="a", at=TODAY - 5 * DAY))
    course.write("Physics", "PHYS 206", element(eid="a", at=TODAY - DAY))
    course.write("After the exam", "MATH 152", element(eid="a", at=TODAY + DAY))
    course.write("Only typed", "MATH 152", element("text", "word"))
    found = course.pages()
    assert [page["title"] for page in found["pages"]] == ["Lab", "Late"] and found["hand"] is False
    assert found["pages"][0]["elements"][0]["at"] == TODAY - 5 * DAY


def test_what_rika_wrote_is_none_of_his_and_a_hidden_layer_stays_hidden(front, course):  # noqa: F811
    number = course.write("Page", "MATH 152", element(eid="a", at=TODAY - DAY), element(eid="r", at=TODAY - DAY, by="rika"))
    page = front(f"/api/notes/pages/{number}")
    page["document"]["layers"].append({"id": "away", "name": "Away", "visible": False, "locked": False})
    page["document"]["elements"].append(element(eid="h", layer="away", at=TODAY - DAY))
    front(f"/api/notes/pages/{number}", {"revision": page["revision"], "title": "Page", "document": page["document"]})
    assert [item["id"] for item in course.pages()["pages"][0]["elements"]] == ["a"]


def test_readings_come_only_while_handwriting_is_on(workspace, front, course):  # noqa: F811
    hand.allow(workspace.settings, True)
    number = course.write("Page", "MATH 152", element(eid="a", at=TODAY - DAY))
    front(f"/api/notes/pages/{number}/hand", {"lines": [{"strokes": ["a"], "text": "F=ma", "latex": "F=ma", "unsure": []}], "revision": None})
    workspace.conn.execute("INSERT INTO hand_problems SELECT id,'0123456789abcdef','[{},{}]','now' FROM blocks WHERE type='page' AND parent_id IS NULL AND text='Page'")
    workspace.conn.commit()
    [page] = course.pages()["pages"]
    assert [line["latex"] for line in page["lines"]] == ["F=ma"] and page["asked"] == {"0123456789abcdef": 2}
    hand.allow(workspace.settings, False)
    [page] = course.pages()["pages"]
    assert page["lines"] == [] and page["asked"] == {}


def test_what_he_erased_and_wrote_again_is_kept_with_the_page_and_nowhere_else(workspace, front, course):  # noqa: F811
    number = course.write("Page", "MATH 152", element(eid="new", at=TODAY - DAY))
    path = f"/api/notes/pages/{number}"
    gone = element(eid="old", at=TODAY - DAY - 9000)
    assert front(path + "/rewritten", {"at": TODAY - DAY - 5000, "strokes": [gone]}) == {"ok": True}
    [page] = course.pages()["pages"]
    assert [(one["at"], [item["id"] for item in one["strokes"]]) for one in page["rewritten"]] == [(TODAY - DAY - 5000, ["old"])]
    for other in (path, path + "/export"):
        assert [item["id"] for item in front(other)["document"]["elements"]] == ["new"]
    for bad in ({"at": 1, "strokes": []}, {"at": 0, "strokes": [gone]}, {"at": 1, "strokes": [element("text", "t")]}, {"at": 1, "strokes": [{**gone, "x": "left"}]}):
        with pytest.raises(APIError) as refused:
            front(path + "/rewritten", bad)
        assert refused.value.status == 400
    workspace.conn.execute("INSERT INTO hand_rewritten(page_id,at,strokes) VALUES('gone for good',1,'[]')")
    assert notes.sweep_hand(workspace.conn) == 1
    assert workspace.conn.execute("SELECT COUNT(*) FROM hand_rewritten").fetchone()[0] == 1


def test_only_classes_and_times_are_asked_for(front, course):  # noqa: F811
    for query in ("subjects=none&from=0&to=9", "subjects=1,x&from=0&to=9", "subjects=1&from=x&to=9", "subjects=1&from=0"):
        with pytest.raises(APIError) as refused:
            front("/api/notes/exam?" + query)
        assert refused.value.status == 400
