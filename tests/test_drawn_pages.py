"""The drawn pages with their pictures, for finding one along the edge, and which class has begun (server/src/notes/drawn.rs)."""
from __future__ import annotations

import base64

import pytest
from test_notes import document, element, front, image_data  # noqa: F401

from kitty.web_server import APIError

AT = "2027-01-28T20:20:00.000Z"


@pytest.fixture
def pages(front):  # noqa: F811
    subject = front("/api/study/subjects", {"action": "save", "name": "MATH 152", "color": "#8ab4f8"})["item"]["id"]
    book = front("/api/notes/notebooks", {"title": "Notes"})["id"]
    made = lambda title, **more: front("/api/notes/pages", {"notebook_id": book, "title": title, **more})["id"]
    lecture, sketch, typed = made("MATH 152, Jan 28", subject_id=subject, meeting=AT), made("Sketch"), made("Only words")
    front(f"/api/notes/pages/{lecture}", {"revision": 1, "title": "MATH 152, Jan 28", "document": document(element(), element(eid="b"), element(eid="c"))})
    front(f"/api/notes/pages/{sketch}", {"revision": 1, "title": "Sketch", "document": document(element())})
    front(f"/api/notes/pages/{typed}", {"revision": 1, "title": "Only words", "document": document(element("text", "t"))})
    return subject, lecture, sketch


def test_every_page_with_ink_is_listed_with_how_much_and_what_it_was_written_in(front, pages):  # noqa: F811
    subject, lecture, sketch = pages
    listed = {page["id"]: page for page in front("/api/notes/drawn")["pages"]}
    assert set(listed) == {lecture, sketch}
    assert listed[lecture]["ink"] > listed[sketch]["ink"] > 0
    assert (listed[lecture]["subject_id"], listed[lecture]["meeting"], listed[lecture]["revision"], listed[lecture]["picture"]) == (subject, AT, 2, None)
    assert (listed[sketch]["subject_id"], listed[sketch]["meeting"]) == (None, None) and listed[sketch]["created_at"]
    front(f"/api/notes/pages/{lecture}", {"revision": 2, "title": "MATH 152, Jan 28", "document": document()})
    assert [(page["id"], page["ink"]) for page in front("/api/notes/drawn")["pages"]] == [(lecture, 0), (sketch, listed[sketch]["ink"])], "he may have typed on it"
    for wrong in ("yesterday", "2027-01-28", 5):
        with pytest.raises(APIError):
            front("/api/notes/pages", {"notebook_id": 1, "title": "x", "meeting": wrong})


def test_a_pages_picture_is_kept_on_this_computer_and_goes_with_the_page(workspace, front, pages):  # noqa: F811
    _, lecture, _ = pages
    folder, png = workspace.settings.data_dir / "notes-pictures", image_data()
    path = f"/api/notes/pages/{lecture}/picture"
    keep = lambda revision, look="000000", data=png: front(path, {"revision": revision, "look": look, "data": data})
    seen = lambda: next((page["picture"] for page in front("/api/notes/drawn")["pages"] if page["id"] == lecture), "gone")
    keep(1)
    keep(2)
    assert seen() == {"revision": 2, "look": "000000"}
    file, = folder.iterdir()
    assert file.stat().st_mode & 0o777 == 0o600 and file.read_bytes() == base64.b64decode(png)
    for wrong in ({"revision": 0}, {"revision": 2, "look": "../x"}, {"revision": 2, "data": "UklGRg=="}, {"revision": 2, "data": "?"}):
        with pytest.raises(APIError):
            keep(**wrong)
    front("/api/notes/trash", {"items": [{"kind": "page", "id": lecture}]})
    assert seen() == "gone" and list(folder.iterdir()) == []


def test_a_class_begins_once(front):  # noqa: F811
    begin = lambda meeting: front("/api/notes/begun", {"meeting": meeting})["first"]
    assert [begin("a 2:20"), begin("a 2:20"), begin("b 3:40"), begin("a 2:20")] == [True, False, True, False]
