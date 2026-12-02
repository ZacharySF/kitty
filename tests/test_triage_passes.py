"""Two-pass ranking (config/triage.yaml `first_pass`) with a fake Claude: a cheap model ranks jobs
several per request, then `model` re-ranks the shortlist with fresh descriptions."""
from __future__ import annotations

import json
import re
from dataclasses import replace
from types import SimpleNamespace

import pytest

from kitty.config import FirstPass
from kitty.core import jobs as jobs_core
from kitty.core import resumes as resumes_core
from kitty.core.triage import passes
from kitty.core.triage.run import plan_triage, run_now

JD = "You will write firmware in C and Python."
FIRST = "claude-haiku-4-5"


class Claude:
    """First-pass requests get one result per 'Job <id>' (tiers from `tiers`; ids in `silent` get
    none); others get one single answer."""

    def __init__(self, label, tiers, *, silent=()):
        self.label, self.tiers, self.silent, self.sent = label, tiers, set(silent), []
        self.messages = SimpleNamespace(create=self.create)

    def answer(self, tier):
        return {"tier": tier, "tier_reason": "Firmware work.", "resume": self.label,
                "resume_reason": "It lists Python.", "edit_notes": []}

    def create(self, **params):
        self.sent.append(params)
        content = params["messages"][0]["content"]
        if params["model"] == FIRST:
            ids = [int(found) for found in re.findall(r"^Job (\d+)$", content, re.M)]
            body = {"results": [{"job_id": job_id, **self.answer(self.tiers[job_id])}
                                for job_id in ids if job_id not in self.silent]}
        else:
            body = self.answer("A")
        usage = SimpleNamespace(input_tokens=500, output_tokens=100, cache_creation_input_tokens=0,
                                cache_read_input_tokens=0)
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=json.dumps(body))], usage=usage,
                               stop_reason="end_turn")


@pytest.fixture
def space(workspace):
    track = next(t for t in workspace.config.tracks.tracks if t.triage_depth == "llm" and t.default_resume)
    path = workspace.settings.root / "resumes" / "resume.txt"
    path.parent.mkdir(exist_ok=True)
    path.write_text("Pat Example\nProgramming: C, Python")
    resumes_core.add_resume(workspace.conn, track.default_resume, path)
    workspace.ids = [jobs_core.upsert_job(workspace.conn, company=f"Co {n}", title=f"Firmware Intern {n}",
                                          url=f"https://example.com/{n}", jd_text=JD, tracks=[track.name],
                                          eligibility="eligible")[0].id for n in range(3)]
    workspace.conn.commit()
    workspace.label = track.default_resume
    workspace.config = replace(workspace.config, triage=workspace.config.triage.model_copy(
        update={"first_pass": FirstPass(model=FIRST, jobs_per_request=2)}))
    return workspace


def test_the_first_pass_ranks_several_jobs_per_request_and_a_missing_answer_waits(space):
    a, b, c = space.ids
    claude = Claude(space.label, {a: "B", b: "C", c: "B"}, silent={c})
    config = passes.first_pass_config(space.config)
    result = passes.run_grouped(space.conn, config, plan_triage(space.conn, config, space.settings), claude,
                                per_request=2)
    assert len(claude.sent) == 2 and result.applied == 2                       # 3 jobs, 2 per request
    assert all(params["model"] == FIRST for params in claude.sent)
    assert any("had no answer" in error for error in result.errors)
    assert [job.id for job in plan_triage(space.conn, config, space.settings).to_send] == [c]   # waits


def test_the_shortlist_gets_fresh_descriptions_and_the_main_model(space):
    a, b, c = space.ids
    claude, refreshed = Claude(space.label, {a: "A", b: "C", c: "C"}), []
    result = passes.run_passes(space.conn, space.config, space.settings, claude,
                               refresh=lambda conn, config, settings, job_ids, limit: refreshed.append(job_ids))
    second = [params for params in claude.sent if params["model"] == space.config.triage.model]
    assert refreshed == [[a]]
    assert len(second) == 1 and f"Firmware Intern 0" in second[0]["messages"][0]["content"]
    assert result.applied == 4                                                 # 3 first-pass, 1 second
    assert jobs_core.get_job(space.conn, a).tier == "A"


def test_the_second_pass_gets_only_what_the_first_left_of_the_cap(space, monkeypatch):
    from kitty.core.triage.cost import Usage, cost_usd

    a, b, c = space.ids
    claude, handed = Claude(space.label, {a: "A", b: "C", c: "C"}), []
    real_run_now = passes.triage_run.run_now

    def second_pass(conn, config, plan, client, **options):
        handed.append(config.triage.max_cost_usd_per_run)
        return real_run_now(conn, config, plan, client, **options)
    monkeypatch.setattr(passes.triage_run, "run_now", second_pass)
    passes.run_passes(space.conn, space.config, space.settings, claude, refresh=lambda *a, **k: None)
    first_requests = sum(params["model"] == FIRST for params in claude.sent)
    per_request = cost_usd(Usage(input_tokens=500, output_tokens=100), space.config.triage.prices, batch=False)
    assert first_requests == 2
    assert handed == [pytest.approx(space.config.triage.max_cost_usd_per_run - first_requests * per_request)]


def test_an_unusable_answer_is_not_cached_so_the_job_is_asked_again(space):
    claude = Claude(space.label, {})
    claude.answer = lambda tier: {"tier": "Z"}                                  # fails the answer check
    plan = plan_triage(space.conn, space.config, space.settings)
    result = run_now(space.conn, space.config, plan, claude)
    assert result.applied == 0 and result.errors
    assert len(plan_triage(space.conn, space.config, space.settings).to_send) == 3


def test_ranking_guidance_reaches_the_prompt_and_changes_the_cache_key(space):
    from kitty.core.triage.run import input_hash

    before = plan_triage(space.conn, space.config, space.settings)
    guided = replace(space.config, triage=space.config.triage.model_copy(
        update={"guidance": "Rank robotics above web work."}))
    after = plan_triage(space.conn, guided, space.settings)
    assert "Rank robotics above web work." in after.system and "Rank robotics" not in before.system
    assert input_hash(guided, after.system, "job") != input_hash(space.config, before.system, "job")
