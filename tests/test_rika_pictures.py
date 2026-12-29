"""Pictures and long texts sent to Rika: what a stand-in model receives, where the pictures are kept,
which model takes them, and what is refused before anything is sent."""
from __future__ import annotations

import base64
import dataclasses
import json
import os
import stat
import struct
import threading
import time
import zlib
from decimal import Decimal
from types import SimpleNamespace

import pytest
from test_rika_loop import (  # noqa: F401 - fixtures and helpers
    _text,
    build,
    finished,
    no_network,
    of,
    openrouter,
    until,
)
from test_rika_model_effort import OMP_MODELS, omp_with_catalog  # noqa: F401 - fixture
from test_rika_omp import _text as omp_text

from kitty.core.rika import brain, llm, pictures, store
from kitty.core.rika.loop import Rika, RikaError
from kitty.db import connect, migrate


def png(width=2, height=2, extra=b"") -> bytes:
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\0" + b"\x40\x80\xc0" * width for _ in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + (chunk(b"tEXt", b"note\0" + extra) if extra else b"") + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


JPEG = b"\xff\xd8\xff\xe0" + b"synthetic jpeg"


def given(data=None, width=2, height=2) -> dict:
    return {"data": base64.b64encode(data or png()).decode(), "width": width, "height": height}


def url(data: bytes, kind="png") -> str:
    return f"data:image/{kind};base64,{base64.b64encode(data).decode()}"


@pytest.fixture
def sighted(workspace, openrouter):  # noqa: F811 - the fixture
    """Only the standard tier's model reads pictures."""
    workspace.conn.execute("INSERT INTO ai_model_pictures(id,price) VALUES('synthetic/standard','0')")
    return openrouter


def asked(openrouter, index=-1):  # noqa: F811
    return openrouter.requests[index][1]


def test_the_model_receives_the_lines_and_the_pictures_and_they_are_kept(build, workspace, sighted):  # noqa: F811
    sighted.replies = [_text("A red square.")]
    app, events = build()
    text = "\n".join(f"line {number}" for number in range(30))
    sent = app.rika.submit(workspace.conn, text, images=[given(), given(JPEG, 1568, 900)])
    seen = until(events, finished)
    body = asked(sighted)
    assert body["model"] == "synthetic/standard"  # Auto: the deep tier it asks for reads no pictures
    assert body["messages"][-1] == {"role": "user", "content": [
        {"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": url(png())}},
        {"type": "image_url", "image_url": {"url": url(JPEG, "jpeg")}}]}
    message = of(seen, "message")[0]["message"]
    assert message["text"] == text and message["images"] == sent["images"]
    assert [(image["width"], image["height"]) for image in message["images"]] == [(2, 2), (1568, 900)]
    folder = workspace.settings.data_dir / "rika-pictures"
    assert [(folder / image["name"]).read_bytes() for image in message["images"]] == [png(), JPEG]
    assert {stat.S_IMODE(path.stat().st_mode) for path in folder.iterdir()} == {0o600}
    [first, _reply] = [item for item in store.history(workspace.conn)["items"] if item["kind"] == "message"]
    assert first["images"] == message["images"]


def test_a_picture_alone_is_a_message_and_the_next_question_still_sees_it(build, workspace, sighted):  # noqa: F811
    sighted.replies = [_text("A chart."), _text("Blue.")]
    app, events = build()
    app.rika.submit(workspace.conn, "", images=[given()])
    until(events, finished)
    assert asked(sighted)["messages"][-1]["content"] == [{"type": "image_url", "image_url": {"url": url(png())}}]
    app.rika.submit(workspace.conn, "which colour is it")
    until(events, finished)
    body = asked(sighted)
    assert body["model"] == "synthetic/standard" and body["messages"][-1]["content"] == "which colour is it"
    assert [part["type"] for message in body["messages"] if isinstance(message["content"], list) and message["role"] == "user"
            for part in message["content"]] == ["image_url"]


def test_a_picture_goes_to_the_model_even_with_words_that_are_a_phrase(build, workspace, sighted):  # noqa: F811
    sighted.replies = [_text("Read it.")]
    app, events = build()
    app.rika.submit(workspace.conn, "add a task Read chapter 3", images=[given()])
    seen = until(events, finished)
    assert not of(seen, "action") and len(sighted.requests) == 1


def test_a_pasted_text_that_begins_like_a_phrase_is_not_one(build, workspace, openrouter):  # noqa: F811
    openrouter.replies = [_text("Noted.")]
    app, events = build()
    app.rika.submit(workspace.conn, "Find the right person\nand ask about the plan\nfor professors")
    seen = until(events, finished)
    assert not of(seen, "action") and asked(openrouter)["messages"][-1]["content"].count("\n") == 2


def test_a_pinned_model_that_reads_no_pictures_is_said_before_anything_is_sent(build, workspace, sighted):  # noqa: F811
    app, events = build()
    brain.save(app.settings, "openrouter", {}, model="synthetic/deep", conn=workspace.conn)
    with pytest.raises(RikaError) as refused:
        app.rika.submit(workspace.conn, "what is this", images=[given()])
    assert refused.value.status == 409 and str(refused.value) == "deep can't read pictures. Choose Auto or another model."
    assert store.history(workspace.conn)["items"] == [] and sighted.requests == []
    assert not (workspace.settings.data_dir / "rika-pictures").exists()
    # An earlier picture does not keep it from answering words.
    brain.save(app.settings, "openrouter", {}, model="", conn=workspace.conn)
    sighted.replies = [_text("A chart."), _text("Hello.")]
    app.rika.submit(workspace.conn, "what is this", images=[given()])
    until(events, finished)
    brain.save(app.settings, "openrouter", {}, model="synthetic/deep", conn=workspace.conn)
    app.rika.submit(workspace.conn, "thanks for that")
    assert of(until(events, finished), "message")[-1]["message"]["text"] == "Hello."
    assert asked(sighted)["model"] == "synthetic/deep" and "image_url" not in json.dumps(asked(sighted))


def test_when_no_model_of_hers_reads_pictures_that_is_said(build, workspace, openrouter):  # noqa: F811
    app, _events = build()
    with pytest.raises(RikaError) as refused:
        app.rika.submit(workspace.conn, "", images=[given()])
    assert refused.value.status == 409 and "Settings → Rika" in str(refused.value)


def test_what_he_drew_in_her_field_is_a_picture_that_says_so(build, workspace, sighted):  # noqa: F811
    sighted.replies = [_text("A low-pass filter.")]
    app, events = build()
    sent = app.rika.submit(workspace.conn, "", images=[{**given(), "drawn": True}, given()])
    until(events, finished)
    assert [image.get("drawn") for image in sent["images"]] == [True, None]
    assert asked(sighted)["messages"][-1]["content"] == [{"type": "image_url", "image_url": {"url": url(png())}}] * 2
    [first, _reply] = [item for item in store.history(workspace.conn)["items"] if item["kind"] == "message"]
    assert first["images"] == sent["images"]


@pytest.mark.parametrize("images", [
    "x", [{"data": "!!", "width": 2, "height": 2}], [given(b"GIF89a...")], [{"data": given()["data"]}],
    [given(width=0)], [given(width=pictures.SIDE + 1)], [given(width=True)], [given()] * (pictures.MOST + 1),
    [given(png() + b"\0" * pictures.BYTES_MAX)], [{**given(), "name": "../x"}], [{**given(), "drawn": "yes"}]])
def test_what_is_no_shrunk_picture_is_refused_and_nothing_is_kept(build, workspace, sighted, images):  # noqa: F811
    app, _events = build()
    with pytest.raises(RikaError) as refused:
        app.rika.submit(workspace.conn, "look", images=images)
    assert refused.value.status == 400
    assert store.history(workspace.conn)["items"] == [] and not (workspace.settings.data_dir / "rika-pictures").exists()


def test_a_picture_is_reserved_by_its_tokens_not_its_bytes(build, workspace, sighted):  # noqa: F811
    app, _events = build()
    heavy = {"role": "user", "content": [pictures.content_part(png(extra=b"x" * 900_000))]}
    words = llm.prepare(app, workspace.conn, "synthetic/standard", [{"role": "user", "content": []}], [])
    call = llm.prepare(app, workspace.conn, "synthetic/standard", [heavy], [])  # 1.2 MB of body in a 200k context
    extra = call.maximum_cost - words.maximum_cost
    assert pictures.TOKENS * Decimal("0.000001") <= extra < (pictures.TOKENS + 200) * Decimal("0.000001")
    workspace.conn.execute("UPDATE ai_model_pictures SET price='0.01'")
    dearer = llm.prepare(app, workspace.conn, "synthetic/standard", [heavy], [])
    assert dearer.maximum_cost - call.maximum_cost == Decimal("0.01")


def test_omp_gets_the_same_parts_and_auto_passes_a_model_that_reads_none(build, workspace, omp_with_catalog, no_network):  # noqa: F811
    listing = {"models": [{**entry, "input": ["text"] if "haiku" in entry["id"] else ["text", "image"]} for entry in OMP_MODELS["models"]]}
    omp_with_catalog.catalog(listing)
    app, events = build()
    brain.save(app.settings, "omp", {})
    assert {entry["id"]: entry["pictures"] for entry in brain.catalog(app, workspace.conn)}["anthropic/claude-haiku-5-5"] is False
    omp_with_catalog.replies([omp_text("A chart.")])
    app.rika.submit(workspace.conn, "what is this", images=[given()])
    assert of(until(events, finished), "message")[-1]["message"]["text"] == "A chart."
    [request] = omp_with_catalog.requests
    assert request["body"]["model"] == "anthropic/claude-sonnet-5-5"  # Haiku, the quick one, reads none here
    assert request["body"]["messages"][-1]["content"][1]["image_url"]["url"] == url(png())
    brain.save(app.settings, "omp", {}, model="anthropic/claude-haiku-5-5")
    with pytest.raises(RikaError, match="Claude Haiku 5.5 can't read pictures"):
        app.rika.submit(workspace.conn, "", images=[given()])


def test_a_long_earlier_text_does_not_crowd_out_the_next_question(build, workspace, openrouter):  # noqa: F811
    openrouter.replies = [_text("Read."), _text("Yes.")]
    app, events = build()
    app.rika.submit(workspace.conn, "a" * 100_000)
    until(events, finished)
    app.rika.submit(workspace.conn, "is it long")
    until(events, finished)
    earlier = asked(openrouter)["messages"][1:-1]
    assert sum(len(message["content"]) for message in earlier) <= store.TRANSCRIPT_CHARS + 100
    with pytest.raises(RikaError, match="100,000"):
        app.rika.submit(workspace.conn, "a" * 100_001)


def test_the_demo_takes_a_picture_and_answers_with_its_script(build, workspace, no_network):  # noqa: F811
    app, events = build(demo=True)
    app.rika.submit(workspace.conn, "", images=[given()])
    seen = until(events, finished)
    assert len(of(seen, "message")[0]["message"]["images"]) == 1 and "demo" in of(seen, "message")[-1]["message"]["text"]


def _aged(workspace, images, *, days=2):
    """The images' files, as if they were stored that long ago."""
    files = [workspace.settings.data_dir / "rika-pictures" / image["name"] for image in images]
    for path in files:
        os.utime(path, (time.time() - days * 86_400,) * 2)
    return files


@pytest.fixture
def own(workspace, no_network):  # noqa: F811 - the fixture
    """The workspace's own database, data/apply.db, and a start of Rika on it."""
    settings = dataclasses.replace(workspace.settings, db_path=workspace.settings.data_dir / "apply.db")
    conn = connect(settings.db_path)
    migrate(conn)

    def start(**changed):
        Rika(SimpleNamespace(settings=dataclasses.replace(settings, **changed), modules=("workspace",),
                             mutation_lock=threading.Lock(), streams_closed=threading.Event())).close()

    yield conn, start
    conn.close()


def test_a_picture_no_message_carries_goes_after_a_day_at_the_next_start(workspace, own):
    conn, start = own
    shared, never_sent, just_now = (pictures.keep(workspace.settings.data_dir, pictures.check([given()])) for _ in range(3))
    messages = [store.add_message(conn, conversation_id=name, role="user", text="", images=shared)["id"] for name in "ab"]
    [kept], [gone], [fresh] = _aged(workspace, shared), _aged(workspace, never_sent), _aged(workspace, just_now, days=0.5)
    other = kept.parent / "notes.txt"
    other.write_text("not hers")
    _aged(workspace, [{"name": other.name}])
    start()
    assert (kept.exists(), gone.exists(), fresh.exists(), other.exists()) == (True, False, True, True)
    # One that two messages carry stays until neither is there.
    for message, left in zip(messages, (True, False), strict=True):
        conn.execute("DELETE FROM rika_messages WHERE id=?", (message,))
        conn.commit()
        start()
        assert kept.exists() is left


def test_a_demo_beside_the_workspace_leaves_its_pictures(workspace, own):
    """`--demo` and $KITTY_DB are databases of their own over the same data folder: they name none of them."""
    conn, start = own
    kept = pictures.keep(workspace.settings.data_dir, pictures.check([given()]))
    store.add_message(conn, conversation_id="a", role="user", text="", images=kept)
    [file] = _aged(workspace, kept)
    for name, demo in (("demo.db", True), ("other.db", False)):
        path = workspace.settings.data_dir / name
        another = connect(path)
        migrate(another)
        another.close()
        start(db_path=path, demo=demo)
        assert file.exists()


def test_a_folder_that_cannot_be_swept_does_not_keep_her_from_starting(workspace, own):
    _conn, start = own
    outside = workspace.settings.root / "outside"
    outside.mkdir()
    (outside / ("0" * 32 + ".png")).write_bytes(png())
    os.utime(outside / ("0" * 32 + ".png"), (0, 0))
    (workspace.settings.data_dir / "rika-pictures").symlink_to(outside)
    start()
    assert len(list(outside.iterdir())) == 1
