"""Aspire (kitty.core.aspire, /api/aspire): want-to-do thoughts as blocks of one note page, and their node map."""
from __future__ import annotations

import dataclasses

import pytest

from kitty.core import aspire, block_api, demo, goals
from kitty.core.blocks import BlockError
from kitty.web_server import APIError, WebApplication


def _nodes(result):
    return {node["id"]: node for node in result["nodes"]}


def _edges(result):
    return {(link["source"], link["target"], link["kind"]) for link in result["links"]}


def test_a_capture_appends_a_block_to_the_one_aspire_page_and_the_map_lists_it_newest_first(workspace):
    conn = workspace.conn
    assert aspire.graph(conn) == {"page": None, "nodes": [], "links": []}

    first = aspire.capture(conn, "  Learn to juggle  ")
    second = aspire.capture(conn, "Visit Lisbon")
    assert first["page"] == second["page"], "every capture lands on the same page"
    page = block_api.get_page(conn, first["page"]["id"])
    assert page["page"]["title"] == "Aspire" and page["page"]["number"] == first["page"]["number"]
    assert [block["text"] for block in page["blocks"]] == ["Learn to juggle", "Visit Lisbon"]
    assert [block["id"] for block in page["blocks"]] == [first["id"], second["id"]]

    result = aspire.graph(conn)
    assert result["page"] == first["page"]
    assert [node["id"] for node in result["nodes"]] == [f"aspiration:{second['id']}", f"aspiration:{first['id']}"]
    node = _nodes(result)[f"aspiration:{first['id']}"]
    assert node["kind"] == "aspiration" and node["label"] == "Learn to juggle" and node["text"] == "Learn to juggle"
    assert node["ref"] == first["id"] and node["created_at"]
    assert result["links"] == []


def test_a_capture_is_a_block_transaction_search_and_history_see(workspace):
    conn = workspace.conn
    made = aspire.capture(conn, "Learn to sail")
    assert made["seq"] == conn.execute("SELECT MAX(seq) FROM op_log").fetchone()[0]
    hits = block_api.search_blocks(conn, "sail")["hits"]
    assert [hit["block_id"] for hit in hits] == [made["id"]]


@pytest.mark.parametrize("text", ["", "   ", None, 7, "a\x00b", "x" * (aspire.MAX_TEXT + 1)])
def test_a_capture_refuses_empty_or_invalid_text(workspace, text):
    with pytest.raises(BlockError):
        aspire.capture(workspace.conn, text)
    assert aspire.graph(workspace.conn)["page"] is None


def test_a_page_link_connects_the_note_and_an_unknown_title_is_a_shared_topic(workspace):
    conn = workspace.conn
    note = block_api.create_page(conn, "Clair de Lune", blocks=["Bars 1-26 hands apart"])
    piano = aspire.capture(conn, "Play [[clair de lune|the Debussy]] on piano")
    tokyo = aspire.capture(conn, "See [[Kyoto]] in spring")
    temples = aspire.capture(conn, "Sketch the temples of [[ kyoto ]]")
    result = aspire.graph(conn)
    nodes = _nodes(result)
    page = nodes[f"page:{note['page_id']}"]
    assert page == {"id": f"page:{note['page_id']}", "kind": "note", "label": "Clair de Lune", "ref": note["page_id"],
                    "number": note["number"], "type": "page"}
    assert nodes[f"aspiration:{piano['id']}"]["label"] == "Play the Debussy on piano"
    assert nodes["topic:kyoto"] == {"id": "topic:kyoto", "kind": "topic", "label": "Kyoto", "ref": None}
    assert _edges(result) == {
        (f"aspiration:{piano['id']}", f"page:{note['page_id']}", "link"),
        (f"aspiration:{tokyo['id']}", "topic:kyoto", "link"),
        (f"aspiration:{temples['id']}", "topic:kyoto", "link"),
    }


def test_tags_typed_or_attached_join_aspirations_through_one_tag_node(workspace):
    conn = workspace.conn
    synth = aspire.capture(conn, "Build a pocket synth #Music #hardware")
    choir = aspire.capture(conn, "Join a choir #music")
    block_api.tag_block(conn, choir["id"], "Weekend", create=True)
    result = aspire.graph(conn)
    nodes = _nodes(result)
    assert nodes["tag:music"]["label"] == "#Music" and nodes["tag:music"]["kind"] == "tag"
    assert nodes["tag:weekend"]["label"] == "#Weekend"
    assert _edges(result) == {
        (f"aspiration:{synth['id']}", "tag:music", "tag"),
        (f"aspiration:{synth['id']}", "tag:hardware", "tag"),
        (f"aspiration:{choir['id']}", "tag:music", "tag"),
        (f"aspiration:{choir['id']}", "tag:weekend", "tag"),
    }


def test_goals_connect_by_their_title_or_by_linking_the_aspiration(workspace):
    conn = workspace.conn
    deck = goals.create(conn, {"title": "Finish the interview deck"})
    internship = goals.create(conn, {"title": "Land an internship"})
    mock = aspire.capture(conn, "Mock interview for [[Finish the interview deck]]")
    site = aspire.capture(conn, "Ship a portfolio site")
    goals.link(conn, internship["id"], "block", site["id"])
    result = aspire.graph(conn)
    nodes = _nodes(result)
    assert nodes[f"goal:{deck['id']}"] == {"id": f"goal:{deck['id']}", "kind": "goal", "label": "Finish the interview deck",
                                          "ref": deck["id"]}
    assert _edges(result) == {
        (f"aspiration:{mock['id']}", f"goal:{deck['id']}", "link"),
        (f"goal:{internship['id']}", f"aspiration:{site['id']}", "goal"),
    }


def test_notes_pointing_at_an_aspiration_show_as_backlinks(workspace):
    conn = workspace.conn
    synth = aspire.capture(conn, "Build a pocket synth")
    weekend = block_api.create_page(conn, "Weekend ideas", blocks=[f"Saturday: start (({synth['id']}))"])
    plans = block_api.create_page(conn, "Plans", blocks=["Maybe [[Build a pocket synth]] with Ana"])
    result = aspire.graph(conn)
    nodes = _nodes(result)
    assert nodes[f"page:{weekend['page_id']}"]["label"] == "Weekend ideas"
    assert _edges(result) == {
        (f"page:{weekend['page_id']}", f"aspiration:{synth['id']}", "backlink"),
        (f"page:{plans['page_id']}", f"aspiration:{synth['id']}", "backlink"),
    }


def test_aspirations_link_each_other_by_reference_and_details_nested_under_one_count_as_its_own(workspace):
    conn = workspace.conn
    run = aspire.capture(conn, "Run a half marathon")
    shoes = aspire.capture(conn, f"Buy trail shoes for (({run['id']}))")
    note = block_api.create_page(conn, "Training plan", blocks=["Week 1"])
    block_api.insert_blocks(conn, [{"text": "Follow the [[Training plan]] #fitness"}], parent=run["id"])
    result = aspire.graph(conn)
    assert len([node for node in result["nodes"] if node["kind"] == "aspiration"]) == 2, "a nested detail is not an aspiration"
    assert _edges(result) == {
        (f"aspiration:{shoes['id']}", f"aspiration:{run['id']}", "ref"),
        (f"aspiration:{run['id']}", f"page:{note['page_id']}", "link"),
        (f"aspiration:{run['id']}", "tag:fitness", "tag"),
    }
    assert _nodes(result)[f"aspiration:{shoes['id']}"]["label"] == "Buy trail shoes for Run a half marathon"


def test_edits_and_trash_in_the_block_editor_show_on_the_map(workspace):
    conn = workspace.conn
    kept = aspire.capture(conn, "Learn to juggle")
    gone = aspire.capture(conn, "Learn to unicycle")
    block_api.update_block(conn, kept["id"], text="Learn to juggle #circus")
    block_api.delete_block(conn, gone["id"])
    result = aspire.graph(conn)
    assert [node["id"] for node in result["nodes"] if node["kind"] == "aspiration"] == [f"aspiration:{kept['id']}"]
    assert _edges(result) == {(f"aspiration:{kept['id']}", "tag:circus", "tag")}


def test_an_edit_rewrites_one_aspiration_and_refuses_any_other_block(workspace):
    conn = workspace.conn
    run = aspire.capture(conn, "Run a half marathon")
    note = block_api.create_page(conn, "Training plan", blocks=["Week 1"])
    detail = block_api.insert_blocks(conn, [{"text": "Buy shoes"}], parent=run["id"])["blocks"][0]["id"]
    edited = aspire.edit(conn, run["id"], "  Run a half marathon [[Training plan]]  ")
    assert edited == {"id": run["id"], "seq": conn.execute("SELECT MAX(seq) FROM op_log").fetchone()[0]}
    result = aspire.graph(conn)
    assert _nodes(result)[f"aspiration:{run['id']}"]["text"] == "Run a half marathon [[Training plan]]"
    assert _edges(result) == {(f"aspiration:{run['id']}", f"page:{note['page_id']}", "link")}
    page_block = block_api.get_page(conn, note["page_id"])["blocks"][0]["id"]
    for other in (page_block, detail, note["page_id"], result["page"]["id"], "not-a-block"):
        with pytest.raises(BlockError) as refused:
            aspire.edit(conn, other, "Hijack")
        assert refused.value.status == 404
    with pytest.raises(BlockError):
        aspire.edit(conn, run["id"], "   ")
    block_api.delete_block(conn, run["id"])
    with pytest.raises(BlockError) as gone:
        aspire.edit(conn, run["id"], "Back again")
    assert gone.value.status == 404


def test_demo_seed_holds_linked_and_fresh_aspirations_once(workspace):
    conn = workspace.conn
    goals.demo_seed(conn)
    demo.seed_aspirations(conn)
    demo.seed_aspirations(conn)
    result = aspire.graph(conn)
    nodes = _nodes(result)
    aspirations = [node for node in result["nodes"] if node["kind"] == "aspiration"]
    assert len(aspirations) == 7
    kinds = {node["kind"] for node in result["nodes"]}
    assert kinds == {"aspiration", "note", "goal", "tag"}
    linked = {end for link in result["links"] for end in (link["source"], link["target"])}
    assert any(node["id"] not in linked for node in aspirations), "the demo keeps a fresh, unlinked aspiration"
    piano = next(node for node in aspirations if node["label"] == "Learn Clair de Lune on piano #music")
    note = next(node for node in result["nodes"] if node["kind"] == "note" and node["label"] == "Clair de Lune")
    assert (piano["id"], note["id"], "link") in _edges(result)
    assert {kind for _s, _t, kind in _edges(result)} == {"link", "tag", "goal", "backlink"}
    assert linked <= set(nodes), "every edge end is a listed node"


@pytest.fixture
def app(workspace, tmp_path):
    config = dataclasses.replace(workspace.config, modules=tuple(dict.fromkeys((*workspace.config.modules, "workspace"))))
    application = WebApplication(workspace.settings, config, tmp_path, ui_session="ui-test")
    yield application
    application.close()


def test_the_route_captures_and_answers_the_map(app, workspace):
    conn = workspace.conn
    made = app.mutate(conn, "/api/aspire", {"text": "Learn [[Spanish]]"})
    assert set(made) == {"id", "page", "seq"}
    result = app.get_json(conn, "/api/aspire", {})
    assert _edges(result) == {(f"aspiration:{made['id']}", "topic:spanish", "link")}
    with pytest.raises(APIError) as refused:
        app.mutate(conn, "/api/aspire", {"text": "  "})
    assert refused.value.status == 400
    with pytest.raises(APIError) as unexpected:
        app.mutate(conn, "/api/aspire", {"text": "x", "tint": "rose"})
    assert unexpected.value.status == 400
    with pytest.raises(APIError) as query:
        app.get_json(conn, "/api/aspire", {"limit": "3"})
    assert query.value.status == 400


def test_the_route_edits_one_aspiration_by_its_block_id(app, workspace):
    conn = workspace.conn
    made = app.mutate(conn, "/api/aspire", {"text": "Learn Spanish"})
    edited = app.mutate(conn, f"/api/aspire/{made['id']}", {"text": "Learn Spanish #travel"})
    assert edited["id"] == made["id"]
    assert _edges(app.get_json(conn, "/api/aspire", {})) == {(f"aspiration:{made['id']}", "tag:travel", "tag")}
    with pytest.raises(APIError) as missing:
        app.mutate(conn, f"/api/aspire/{made['page']['id']}", {"text": "x"})
    assert missing.value.status == 404
    with pytest.raises(APIError) as unexpected:
        app.mutate(conn, f"/api/aspire/{made['id']}", {"text": "x", "tint": "rose"})
    assert unexpected.value.status == 400


def test_the_route_belongs_to_the_workspace_module(workspace, tmp_path):
    config = dataclasses.replace(workspace.config, modules=tuple(m for m in workspace.config.modules if m != "workspace"))
    application = WebApplication(workspace.settings, config, tmp_path, ui_session="ui-test")
    try:
        with pytest.raises(APIError) as refused:
            application.get_json(workspace.conn, "/api/aspire", {})
        assert refused.value.status == 403
    finally:
        application.close()


def test_linking_one_aspiration_to_another_node_writes_the_link_into_its_text(workspace):
    conn = workspace.conn
    marathon = aspire.capture(conn, "project marathon")
    portfolio = aspire.capture(conn, "portfolio")
    note = block_api.create_page(conn, "Training log", blocks=["Week 1"])
    goal = goals.create(conn, {"title": "Run a sub-4 marathon"})
    aspire.capture(conn, "stretch daily #health")
    me = f"aspiration:{portfolio['id']}"

    made = aspire.link(conn, portfolio["id"], f"aspiration:{marathon['id']}")
    assert made["id"] == portfolio["id"] and made["seq"]
    aspire.link(conn, portfolio["id"], f"page:{note['page_id']}")
    aspire.link(conn, portfolio["id"], "tag:health")
    result = aspire.graph(conn)
    edges = _edges(result)
    assert (me, f"aspiration:{marathon['id']}", "ref") in edges
    assert (me, f"page:{note['page_id']}", "ref") in edges
    assert (me, "tag:health", "tag") in edges
    # A link connects without renaming: the label and text stay what was typed; each link is a block under it.
    assert _nodes(result)[me]["label"] == "portfolio" and _nodes(result)[me]["text"] == "portfolio"
    children = conn.execute("SELECT COUNT(*) FROM blocks WHERE parent_id=? AND deleted_at IS NULL", (portfolio["id"],)).fetchone()[0]
    assert children == 3
    aspire.link(conn, portfolio["id"], f"goal:{goal['id']}")
    assert (me, f"goal:{goal['id']}", "link") in _edges(aspire.graph(conn))


def test_linking_twice_or_to_itself_changes_nothing_and_unknown_targets_are_refused(workspace):
    conn = workspace.conn
    a = aspire.capture(conn, "a thing")
    b = aspire.capture(conn, "b thing")
    aspire.link(conn, a["id"], f"aspiration:{b['id']}")
    text = aspire.graph(conn)
    again = aspire.link(conn, a["id"], f"aspiration:{b['id']}")
    assert again["seq"] is None and aspire.graph(conn) == text
    for target, status in ((f"aspiration:{a['id']}", 400), ("aspiration:nope", 404), ("page:nope", 404), ("goal:999999", 404), ("weird", 400)):
        with pytest.raises(BlockError) as refused:
            aspire.link(conn, a["id"], target)
        assert refused.value.status == status, target
    with pytest.raises(BlockError) as missing:
        aspire.link(conn, "not-a-block", f"aspiration:{b['id']}")
    assert missing.value.status == 404


def test_the_route_links_two_nodes(app, workspace):
    conn = workspace.conn
    a = app.mutate(conn, "/api/aspire", {"text": "a thing"})
    b = app.mutate(conn, "/api/aspire", {"text": "b thing"})
    linked = app.mutate(conn, f"/api/aspire/{a['id']}/link", {"target": f"aspiration:{b['id']}"})
    assert linked["id"] == a["id"]
    assert (f"aspiration:{a['id']}", f"aspiration:{b['id']}", "ref") in _edges(app.get_json(conn, "/api/aspire", {}))
    with pytest.raises(APIError) as unexpected:
        app.mutate(conn, f"/api/aspire/{a['id']}/link", {"target": "x", "text": "y"})
    assert unexpected.value.status == 400
