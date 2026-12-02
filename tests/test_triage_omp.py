"""Triage `provider: omp`: Claude through OMP's auth gateway (a JSON-lines child process)."""
import json
import sys
import textwrap
from dataclasses import replace

import anthropic
import pytest

from kitty.config import _inert_config
from kitty.core.triage import omp
from kitty.core.triage.run import input_hash

# A stand-in for `omp auth-gateway stdio`: ready, then one answer per request line.
FAKE_GATEWAY = textwrap.dedent("""
    import json, sys
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        request = json.loads(line)
        body = request["body"]
        with open(sys.argv[1], "a") as seen:
            seen.write(json.dumps(body) + "\\n")
        if body["model"].endswith("refused"):
            answer = {"status": 429, "body": {"error": {"message": "slow down"}}}
        elif body.get("tool_choice") and body["model"].endswith("garbled"):
            answer = {"status": 200, "body": {"content": [
                {"type": "tool_use", "name": "answer", "input": {"__parseError": "x", "__rawJson": "{"}}], "usage": {}}}
        elif body.get("tool_choice"):
            answer = {"status": 200, "body": {"content": [
                {"type": "tool_use", "name": "answer", "input": {"tier": "A", "job_id": 7}}], "usage": {}}}
        else:
            answer = {"status": 200, "body": {"content": [{"type": "text", "text": "hi"}], "usage": {}}}
        print(json.dumps({"id": request["id"], **answer}), flush=True)
""")


@pytest.fixture
def gateway(tmp_path, monkeypatch):
    script, seen = tmp_path / "gateway.py", tmp_path / "seen.jsonl"
    script.write_text(FAKE_GATEWAY)
    monkeypatch.setattr(omp, "COMMAND", [sys.executable, str(script), str(seen)])
    monkeypatch.setattr(omp, "_GATEWAY", None)
    client = omp.client(tmp_path / "omp-gateway.log")
    yield client, lambda: [json.loads(line) for line in seen.read_text().splitlines()]
    client.messages._gateway.close()


def test_a_structured_answer_comes_back_as_the_json_text_triage_reads(gateway):
    client, seen = gateway
    schema = {"type": "object", "properties": {"tier": {"type": "string"}}}
    answer = client.messages.create(model="claude-haiku-4-5", system=[{"type": "text", "text": "rank"}],
                                    messages=[{"role": "user", "content": "job"}], max_tokens=50,
                                    output_config={"format": {"type": "json_schema", "schema": schema}})
    assert json.loads(answer.content[0].text) == {"tier": "A", "job_id": 7}
    sent = seen()[0]
    assert sent["model"] == "anthropic/claude-haiku-4-5"                     # the gateway's model naming
    assert "output_config" not in sent and sent["tool_choice"] == {"type": "tool", "name": "answer"}
    assert sent["tools"][0]["input_schema"] == schema


def test_gateway_errors_are_anthropic_errors_triage_already_handles(gateway):
    client, _ = gateway
    with pytest.raises(anthropic.RateLimitError, match="slow down"):
        client.messages.create(model="claude-refused", system=[], messages=[], max_tokens=5)


def test_a_garbled_tool_answer_is_asked_again_as_text_also_with_a_plain_string_system(gateway):
    client, seen = gateway
    schema = {"type": "object", "properties": {"tier": {"type": "string"}}}
    answer = client.messages.create(model="claude-garbled", system="read the frame",
                                    messages=[{"role": "user", "content": "job"}], max_tokens=50,
                                    output_config={"format": {"type": "json_schema", "schema": schema}})
    assert answer.content[0].text == "hi"
    retry = seen()[1]
    assert "tool_choice" not in retry and retry["system"][0] == {"type": "text", "text": "read the frame"}
    assert json.dumps(schema) in retry["system"][1]["text"]


def test_omp_shares_anthropics_cached_answers_but_openrouter_does_not():
    base = _inert_config(("applyai",))
    with_provider = lambda name: replace(base, triage=base.triage.model_copy(update={"provider": name}))
    anthropic_hash = input_hash(with_provider("anthropic"), "system", "user")
    assert input_hash(with_provider("omp"), "system", "user") == anthropic_hash   # same model, same request
    assert input_hash(with_provider("openrouter"), "system", "user") != anthropic_hash


def test_omp_runs_now_only(workspace, monkeypatch):
    from types import SimpleNamespace

    from typer.testing import CliRunner

    from kitty import cli
    from kitty.cli import common as cli_common

    config = replace(workspace.config, triage=workspace.config.triage.model_copy(update={"provider": "omp"}))
    monkeypatch.setattr(cli_common, "open_workspace", lambda _settings: SimpleNamespace(
        settings=workspace.settings, config=config, conn=workspace.conn, close=lambda: None))
    result = CliRunner().invoke(cli.app, ["triage", "--batch"])
    assert result.exit_code == 1 and "OMP triage supports --now only" in result.output
