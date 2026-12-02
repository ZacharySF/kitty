"""instagram_stories against synthetic app-API answers and a fake frame reader; no network."""

import json
import sys
import textwrap
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import instaloader
import pytest

from kitty.core.discovery import instagram_stories as stories
from kitty.core.discovery.context import DiscoverContext
from kitty.core.discovery.instagram_stories import (
    AccountProblem, InstagramStoriesAdapter, InstaloaderFeed, Opening, StopRun, story_items,
)
from kitty.core.discovery.pipeline import run_discover
from kitty.core.triage import omp as triage_omp

NOW = datetime(2026, 11, 28, 18, 0, tzinfo=timezone.utc)
TAKEN = int((NOW - timedelta(hours=2)).timestamp())
EXPIRES = int((NOW + timedelta(hours=22)).timestamp())
OPTIONS = {"accounts": ["examplecareers"], "session_user": "burner_example"}


def _item(pk: str, *, link: str | None = None, image: bool = True) -> dict:
    item = {"pk": pk, "id": f"{pk}_42", "taken_at": TAKEN, "expiring_at": EXPIRES, "media_type": 1}
    if image:
        item["image_versions2"] = {"candidates": [
            {"url": f"https://cdn.example/{pk}-1440.jpg", "width": 1440},
            {"url": f"https://cdn.example/{pk}-1080.jpg", "width": 1080},
            {"url": f"https://cdn.example/{pk}-640.jpg", "width": 640}]}
    if link:
        item["story_link_stickers"] = [{"story_link": {"url": link, "link_title": "Apply"}}]
    return item


class FakeFeed:
    def __init__(self, items: dict[str, list[dict]], problems: dict[str, Exception] | None = None):
        self.items = items
        self.problems = problems or {}
        self.lookups: list[str] = []

    def account_id(self, username):
        self.lookups.append(username)
        if username in self.problems:
            raise self.problems[username]
        return f"id-{username}"

    def stories(self, account_id):
        return self.items[account_id.removeprefix("id-")]


class FakeReader:
    def __init__(self, answers: dict[str, list[Opening] | Exception]):
        self.answers = answers
        self.read_pks: list[str] = []

    def read(self, image, media_type, story):
        assert image == f"bytes of {story.pk}".encode() and media_type == "image/jpeg"
        self.read_pks.append(story.pk)
        answer = self.answers[story.pk]
        if isinstance(answer, Exception):
            raise answer
        return answer


def _fetch(url):
    assert url.endswith("-1080.jpg")                              # the largest frame no wider than 1080 px
    return f"bytes of {url.split('/')[-1].split('-')[0]}".encode(), "image/jpeg"


def _ctx(workspace, options=None):
    object.__setattr__(workspace.config.sources.sources["instagram_stories"], "options", options or OPTIONS)
    return DiscoverContext(workspace.config, lambda name: None, {}, workspace.settings)


def _adapter(ctx, feed, reader, clock=lambda: NOW):
    return InstagramStoriesAdapter(ctx, feed=feed, reader=reader, fetch_image=_fetch, clock=clock)


SWE = Opening("Example Robotics", "Software Engineering Intern", "Austin, TX", "Summer 2027",
              "https://example.com/careers/printed", "Paid; rolling deadline.")


def test_story_openings_are_stored_with_the_link_sticker_as_the_application_url(workspace):
    wrapped = "https://l.instagram.com/?u=https%3A%2F%2Fjob-boards.greenhouse.io%2Fexample%2Fjobs%2F123&e=AT0"
    feed = FakeFeed({"examplecareers": [
        _item("100", link=wrapped),                               # sticker beats the printed URL
        _item("200"),                                             # printed URL only
        _item("300"),                                             # a personal update: no openings
    ]})
    second = Opening("Example Labs", "Hardware Engineering Intern", None, None, "https://example.org/apply", None)
    reader = FakeReader({"100": [SWE], "200": [second], "300": []})
    ctx = _ctx(workspace)
    assert workspace.config.sources.sources["instagram_stories"].enabled is False   # off unless named or enabled

    result = run_discover(workspace.settings, workspace.config, adapters={"instagram_stories": lambda c: _adapter(ctx, feed, reader)},
                          only=["instagram_stories"], http_factory=lambda name: None)

    assert result.sources["instagram_stories"].status == "ok"
    rows = {row["source_job_id"]: row for row in workspace.conn.execute(
        "SELECT s.source_job_id, j.url, c.display_name AS company, j.title FROM jobs j "
        "JOIN companies c ON c.id = j.company_id "
        "JOIN job_sources s ON s.job_id = j.id WHERE s.source = 'instagram_stories'")}
    assert set(rows) == {"examplecareers:100:0", "examplecareers:200:0"}
    assert rows["examplecareers:100:0"]["url"] == "https://job-boards.greenhouse.io/example/jobs/123"
    assert rows["examplecareers:200:0"]["url"] == "https://example.org/apply"
    assert (rows["examplecareers:100:0"]["company"], rows["examplecareers:100:0"]["title"]) == \
        ("Example Robotics", "Software Engineering Intern")


def test_an_opening_without_any_url_links_to_the_story(workspace):
    bare = Opening("Example Co", "Data Science Intern")
    result = _adapter(_ctx(workspace), FakeFeed({"examplecareers": [_item("400")]}),
                      FakeReader({"400": [bare]})).fetch(None)
    assert result.jobs[0].url == "https://www.instagram.com/stories/examplecareers/400/"
    assert result.jobs[0].apply_url is None


def test_each_story_is_read_once_and_forgotten_after_it_expires(workspace):
    feed = FakeFeed({"examplecareers": [_item("100")]})
    reader = FakeReader({"100": [SWE]})
    ctx = _ctx(workspace)

    first = _adapter(ctx, feed, reader).fetch(None)
    again = _adapter(ctx, feed, reader).fetch(None)

    assert reader.read_pks == ["100"]                             # one paid read across both runs
    assert again.stats["remembered"] == 1 and [j.title for j in again.jobs] == [j.title for j in first.jobs]
    assert feed.lookups == ["examplecareers"]                     # the account id is remembered too

    later = _adapter(ctx, FakeFeed({"examplecareers": []}), reader, clock=lambda: NOW + timedelta(days=2)).fetch(None)
    assert later.jobs == []
    saved = json.loads((workspace.settings.data_dir / stories.STATE_FILE).read_text())
    assert saved["stories"] == {}


def test_max_reads_leaves_the_rest_for_the_next_run(workspace):
    feed = FakeFeed({"examplecareers": [_item("1"), _item("2"), _item("3")]})
    reader = FakeReader({pk: [] for pk in "123"})
    ctx = _ctx(workspace, OPTIONS | {"max_reads": 2})

    first = _adapter(ctx, feed, reader).fetch(None)
    assert first.status == "partial" and first.stats["not_read"] == 1
    second = _adapter(ctx, feed, reader).fetch(None)
    assert second.status == "ok" and reader.read_pks == ["1", "2", "3"]


def test_a_refused_session_stops_the_run_and_keeps_what_was_read(workspace):
    feed = FakeFeed({"examplecareers": [_item("100")], "second": []},
                    problems={"second": StopRun("Instagram refused the session")})
    ctx = _ctx(workspace, OPTIONS | {"accounts": ["examplecareers", "second"]})
    result = _adapter(ctx, feed, FakeReader({"100": [SWE]})).fetch(None)
    assert result.status == "partial" and "refused the session" in result.error
    assert len(result.jobs) == 1


def test_one_account_failing_leaves_the_others(workspace):
    feed = FakeFeed({"examplecareers": [_item("100")]}, problems={"gone": AccountProblem("no such account")})
    ctx = _ctx(workspace, OPTIONS | {"accounts": ["gone", "examplecareers"]})
    result = _adapter(ctx, feed, FakeReader({"100": [SWE]})).fetch(None)
    assert result.status == "partial" and len(result.jobs) == 1
    assert {b.board: b.status for b in result.boards} == {"gone": "error", "examplecareers": "ok"}


def test_a_failed_read_stops_the_run_without_remembering_the_story(workspace):
    feed = FakeFeed({"examplecareers": [_item("100")]})
    ctx = _ctx(workspace)
    result = _adapter(ctx, feed, FakeReader({"100": RuntimeError("credit balance too low")})).fetch(None)
    assert result.status == "error" and "credit balance too low" in result.error
    retry = _adapter(ctx, feed, FakeReader({"100": [SWE]})).fetch(None)
    assert len(retry.jobs) == 1                                   # read again once Claude works


@pytest.mark.parametrize("options, message", [
    ({"session_user": "burner"}, "accounts"),
    ({"accounts": ["examplecareers"]}, "session_user"),
    (OPTIONS | {"max_reads": 0}, "max_reads"),
])
def test_bad_options_are_an_error_not_zero_jobs(workspace, options, message):
    result = _adapter(_ctx(workspace, options), FakeFeed({}), FakeReader({})).fetch(None)
    assert result.status == "error" and message in result.error


def test_no_live_stories_is_empty_but_an_unknown_answer_is_an_error():
    assert story_items({"reels": {}, "status": "ok"}, "7") == []
    assert story_items({"reels_media": [{"id": "7", "items": [{"pk": "1"}]}]}, "7") == [{"pk": "1"}]
    with pytest.raises(AccountProblem):
        story_items({"status": "ok"}, "7")


class FakeContext:
    def __init__(self, answers):
        self.answers = answers
        self.calls = []

    def get_iphone_json(self, path, params):
        self.calls.append((path, params))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def _feed(answers, sleeps):
    clock = iter(float(n) for n in range(100))
    feed = InstaloaderFeed("burner", stories.Path("/unused"), interval=5.0, sleep=sleeps.append, clock=lambda: next(clock))
    feed._context = FakeContext(answers)
    return feed


def test_instagram_requests_are_paced_and_reach_the_app_api():
    sleeps: list[float] = []
    feed = _feed([{"user": {"pk": 7}}, {"reels": {"7": {"items": [_item("1")]}}}], sleeps)
    assert feed.account_id("examplecareers") == "7"
    assert [item["pk"] for item in feed.stories("7")] == ["1"]
    assert [path for path, _ in feed._context.calls] == [
        "api/v1/users/examplecareers/usernameinfo/", stories.STORIES]
    assert feed._context.calls[1][1] == {"reel_ids": "7"}
    assert sleeps and all(wait > 0 for wait in sleeps)


@pytest.mark.parametrize("error, kind", [
    (instaloader.exceptions.QueryReturnedBadRequestException("400 feedback_required"), StopRun),
    (instaloader.exceptions.LoginRequiredException("login"), StopRun),
    (instaloader.exceptions.QueryReturnedNotFoundException("404"), AccountProblem),
])
def test_session_trouble_stops_the_run_but_a_missing_account_does_not(error, kind):
    with pytest.raises(kind):
        _feed([error], []).account_id("examplecareers")


def test_a_missing_session_file_says_how_to_make_one(tmp_path):
    with pytest.raises(StopRun, match="instaloader --login burner"):
        InstaloaderFeed("burner", tmp_path / "session-burner").stories("7")


def test_the_frame_goes_to_claude_as_an_image_with_the_sticker_and_a_schema():
    sent = {}

    class Messages:
        def create(self, **params):
            sent.update(params)
            answer = {"openings": [{"company": "Example Co", "role": "SWE Intern", "location": None, "season": None,
                                    "url": None, "details": None},
                                   {"company": "", "role": "unnamed", "location": None, "season": None,
                                    "url": None, "details": None}]}
            return SimpleNamespace(content=[SimpleNamespace(type="text", text=json.dumps(answer))])

    reader = stories.ClaudeFrameReader(SimpleNamespace(messages=Messages()), "claude-haiku-5-5", 900)
    story = stories.parse_story(_item("9", link="https://example.com/apply"), "examplecareers")
    found = reader.read(b"\x89PNG", "image/png", story)

    assert found == [Opening("Example Co", "SWE Intern")]         # an opening with no company is dropped
    image, note = sent["messages"][0]["content"]
    assert image["source"] == {"type": "base64", "media_type": "image/png", "data": "iVBORw=="}
    assert "https://example.com/apply" in note["text"]
    assert sent["output_config"]["format"]["schema"] == stories.SCHEMA and sent["model"] == "claude-haiku-5-5"


def test_openrouter_reads_the_frame_with_a_strict_schema_and_no_data_collection():
    sent = {}

    def post(url, headers, json):
        sent.update(url=url, headers=headers, body=json)
        content = '{"openings": [{"company": "Example Co", "role": "SWE Intern", "location": null, ' \
                  '"season": "Summer 2027", "url": null, "details": null}]}'
        return SimpleNamespace(status_code=200, json=lambda: {
            "choices": [{"finish_reason": "stop", "message": {"content": content}}]})

    reader = stories.OpenRouterFrameReader("or-test", "anthropic/claude-haiku-5.5", 900, post=post)
    found = reader.read(b"\xff\xd8", "image/jpeg", stories.parse_story(_item("9"), "examplecareers"))

    assert found == [Opening("Example Co", "SWE Intern", season="Summer 2027")]
    body = sent["body"]
    assert body["messages"][1]["content"][0]["image_url"]["url"] == "data:image/jpeg;base64,/9g="
    assert body["response_format"]["json_schema"]["strict"] is True
    assert body["provider"] == {"data_collection": "deny", "require_parameters": True, "allow_fallbacks": False}


def test_the_reader_follows_triage_provider_and_names_the_missing_key(workspace, monkeypatch):
    ctx = _ctx(workspace)
    monkeypatch.setattr(stories.keys, "read", lambda settings, name: "")
    object.__setattr__(workspace.config.triage, "provider", "openrouter")
    result = InstagramStoriesAdapter(ctx, feed=FakeFeed({"examplecareers": [_item("1")]}),
                                     fetch_image=_fetch, clock=lambda: NOW).fetch(None)
    assert result.status == "error" and "kitty keys set OPENROUTER" in result.error


def test_omp_is_a_provider_and_an_unknown_one_names_it():
    assert stories.read_options(OPTIONS | {"provider": "omp"}, None)["provider"] == "omp"
    with pytest.raises(ValueError, match="omp"):
        stories.read_options(OPTIONS | {"provider": "gemini"}, None)


@pytest.fixture
def no_gateway(monkeypatch):
    monkeypatch.setattr(triage_omp, "_GATEWAY", None)
    yield
    if triage_omp._GATEWAY is not None:
        triage_omp._GATEWAY.close()


@pytest.mark.parametrize("chosen", ["triage", "options"])
def test_on_omp_frames_go_through_omps_gateway_with_no_key(workspace, monkeypatch, no_gateway, chosen):
    monkeypatch.setattr(stories.keys, "read", lambda settings, name: pytest.fail(f"read the {name} key"))
    options = OPTIONS
    if chosen == "triage":
        object.__setattr__(workspace.config.triage, "provider", "omp")     # stories follow triage.yaml
    else:
        object.__setattr__(workspace.config.triage, "provider", "openrouter")
        options = OPTIONS | {"provider": "omp"}
    adapter = InstagramStoriesAdapter(_ctx(workspace, options), feed=FakeFeed({}), fetch_image=_fetch)
    reader = adapter._reader(stories.read_options(options, workspace.settings))
    assert isinstance(reader, stories.ClaudeFrameReader) and reader.model == "claude-haiku-5-5"
    assert isinstance(reader.client, triage_omp.ClaudeClient)
    assert reader.client.messages._gateway.log_path == workspace.settings.data_dir / "omp-gateway.log"


# A stand-in for `omp auth-gateway stdio` that answers the frame reader's forced tool call.
FAKE_GATEWAY = textwrap.dedent("""
    import json, sys
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        request = json.loads(line)
        with open(sys.argv[1], "a") as seen:
            seen.write(json.dumps(request) + "\\n")
        opening = {"company": "Example Co", "role": "SWE Intern", "location": None, "season": "Summer 2027",
                   "url": None, "details": None}
        print(json.dumps({"id": request["id"], "status": 200, "body": {"content": [
            {"type": "text", "text": "Reading the frame."},
            {"type": "tool_use", "name": "answer", "input": {"openings": [opening]}}], "usage": {}}}), flush=True)
""")


def test_the_frame_reaches_omps_gateway_as_the_same_image_block(tmp_path, monkeypatch, no_gateway):
    script, seen = tmp_path / "gateway.py", tmp_path / "seen.jsonl"
    script.write_text(FAKE_GATEWAY)
    monkeypatch.setattr(triage_omp, "COMMAND", [sys.executable, str(script), str(seen)])
    reader = stories.ClaudeFrameReader(triage_omp.client(tmp_path / "omp-gateway.log"), "claude-haiku-5-5", 900)
    found = reader.read(b"\x89PNG", "image/png", stories.parse_story(_item("9"), "examplecareers"))

    assert found == [Opening("Example Co", "SWE Intern", season="Summer 2027")]
    [request] = [json.loads(line) for line in seen.read_text().splitlines()]
    body = request["body"]
    assert request["path"] == "/v1/messages" and body["model"] == "anthropic/claude-haiku-5-5"
    image, note = body["messages"][0]["content"]
    assert image == {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "iVBORw=="}}
    assert note["type"] == "text" and body["system"] == stories.SYSTEM
    assert body["tools"][0]["input_schema"] == stories.SCHEMA and body["tool_choice"]["name"] == "answer"
def test_the_cost_bound_covers_every_read_at_list_price():
    model, bound = stories.cost_bound(OPTIONS | {"provider": "openrouter", "max_reads": 10}, None, "anthropic")
    assert model == "anthropic/claude-haiku-5.5"
    assert bound == pytest.approx(10 * (2500 * 0.1 + 1500 * 0.5) / 1e6)
    assert stories.cost_bound(OPTIONS | {"model": "unpriced-vision-model"}, None, "anthropic") is None
    assert stories.cost_bound({"accounts": []}, None, "anthropic") is None


def test_omp_story_runs_cost_nothing_from_the_api():
    assert stories.cost_bound(OPTIONS | {"provider": "omp"}, None, "anthropic") == ("claude-haiku-5-5", 0.0)
