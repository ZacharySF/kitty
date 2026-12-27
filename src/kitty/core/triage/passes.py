"""Two-pass ranking (config/triage.yaml `first_pass`).

1. `first_pass.model` ranks every waiting job, `jobs_per_request` per request. Each answer
   carries its job id and must pass the same check as a single answer; a missing or bad one
   leaves that job waiting for the next run.
2. The shortlist (jobs the first pass put in tier A, and tier B at companies of at least
   `shortlist_priority`) gets its full description fetched (kitty.core.refresh, which also checks
   the posting is still open), then `model` ranks those jobs one by one (run.run_now).

The shortlist comes from the first pass's own cached answers, not the job's current tier: a
fetched description resets a model tier to the rules tier (new evidence), and the deep reading
still has to happen. Both passes share one `max_cost_usd_per_run`. Answers are cached per job and
model, so each pass judges a job once.
"""
from __future__ import annotations

import json
import sqlite3
from collections.abc import Callable
from dataclasses import fields, replace

import anthropic

from kitty.config import Config
from kitty.core import sources as sources_core
from kitty.core.refresh import refresh_jobs
from kitty.core.triage import run as triage_run
from kitty.core.triage.cost import Usage, cost_usd, estimate
from kitty.core.triage.prompt import AnswerError
from kitty.db.connection import transaction
from kitty.settings import Settings

#: Output tokens allowed per job in a grouped request.
OUTPUT_TOKENS_PER_JOB = 300
_GROUP_NOTE = ("\n\nSeveral postings follow, each headed 'Job <id>'. Judge each one on its own, exactly as "
               "you would if it were the only posting, and answer with one result per job carrying its job_id.")


def first_pass_config(config: Config) -> Config:
    """The triage config with the first pass's model (and prices) in place of `model`."""
    first = config.triage.first_pass
    if first is None:
        raise ValueError("config/triage.yaml has no first_pass")
    update = {"model": first.model, **({"prices": first.prices} if first.prices else {})}
    return replace(config, triage=config.triage.model_copy(update=update))


def plan_first(conn: sqlite3.Connection, config: Config, settings: Settings, *,
               track: str | None = None, limit: int | None = None) -> triage_run.TriagePlan:
    return triage_run.plan_triage(conn, first_pass_config(config), settings, track=track, limit=limit)


def _group_schema(answer: dict) -> dict:
    item = json.loads(json.dumps(answer))
    item["properties"] = {"job_id": {"type": "integer"}, **item["properties"]}
    item["required"] = ["job_id", *item.get("required", [])]
    return {"type": "object", "properties": {"results": {"type": "array", "items": item}},
            "required": ["results"], "additionalProperties": False}


def run_grouped(conn: sqlite3.Connection, config: Config, plan: triage_run.TriagePlan, client, *,
                per_request: int, progress: Callable[[str], None] | None = None) -> triage_run.RunResult:
    """Like run.run_now, but `per_request` jobs in each request; stops before the cap could pass."""
    say = progress or (lambda message: None)
    result = triage_run.RunResult(mode="now")
    result.run_id = sources_core.start_run(conn, triage_run.KIND)
    result.rules_set = triage_run._apply_rules(conn, plan)
    triage_run._apply_cached(conn, config, plan, result)
    schema, keys = _group_schema(plan.schema), list(plan.schema["properties"])
    prices, cap = config.triage.prices, config.triage.max_cost_usd_per_run
    groups = [plan.to_send[start:start + per_request] for start in range(0, len(plan.to_send), per_request)]
    for number, group in enumerate(groups, 1):
        users = [f"Job {job.id}\n{plan.users[job.id]}" for job in group]
        bound = estimate(plan.system + _GROUP_NOTE, ["\n\n".join(users)], prices,
                         OUTPUT_TOKENS_PER_JOB * len(group), batch=False).usd
        if result.cost_usd + bound > cap:
            result.cap_hit = True
            result.skipped_for_cap = sum(len(rest) for rest in groups[number - 1:])
            say(f"cost cap ${cap:.2f} reached; {result.skipped_for_cap} job(s) left for the next run")
            break
        say(f"[{number}/{len(groups)}] {len(group)} job(s)")
        try:
            message = client.messages.create(
                model=config.triage.model, max_tokens=OUTPUT_TOKENS_PER_JOB * len(group),
                system=[{"type": "text", "text": plan.system + _GROUP_NOTE,
                         "cache_control": {"type": "ephemeral", "ttl": "1h"}}],
                messages=[{"role": "user", "content": "\n\n".join(users)}],
                output_config={"format": {"type": "json_schema", "schema": schema}},
            )
        except anthropic.APIError as exc:
            result.errors.append(f"group {number}: {type(exc).__name__}: {exc}")
            if isinstance(exc, triage_run._STOP_ERRORS):
                break
            continue
        result.sent += len(group)
        usage = Usage.from_api(message.usage)
        cost = cost_usd(usage, prices, batch=False)
        result.cost_usd += cost
        try:
            items = json.loads(triage_run._answer_text(message))["results"]
        except (AnswerError, ValueError, KeyError, TypeError) as exc:
            result.errors.append(f"group {number}: unusable answer ({exc}); its jobs stay waiting")
            continue
        waiting = {job.id: job for job in group}
        share = Usage(**{f.name: getattr(usage, f.name) // len(group) for f in fields(Usage)})
        with transaction(conn, immediate=True):
            for item in items if isinstance(items, list) else []:
                job = waiting.pop(item.get("job_id"), None) if isinstance(item, dict) else None
                if job is None:
                    continue
                answer = json.dumps({key: item.get(key) for key in keys})
                if triage_run._use_answer(conn, config, plan, job, answer, result):
                    result.applied += 1
                    triage_run._cache(conn, job.id, config.triage.model, plan.hashes[job.id], answer,
                                      share, cost / len(group))
        if waiting:
            result.errors.append(f"group {number}: {len(waiting)} job(s) had no answer; they stay waiting")
    sources_core.finish_run(conn, result.run_id, stats=result.stats())
    return result


def shortlist(conn: sqlite3.Connection, config: Config, job_ids: list[int]) -> list[int]:
    """Of `job_ids`, those the first pass put in tier A, or B at a company of high enough priority."""
    first = config.triage.first_pass
    if first is None or not job_ids:
        return []
    wanted = set(job_ids)
    picked = []
    for job_id, answer, priority in conn.execute(
            "SELECT c.job_id, c.response_json, COALESCE(co.priority, 0) FROM llm_cache c "
            "JOIN jobs j ON j.id = c.job_id LEFT JOIN companies co ON co.id = j.company_id "
            "WHERE c.kind = ? AND c.model = ? ORDER BY c.created_at DESC", (triage_run.KIND, first.model)):
        if job_id not in wanted or job_id in picked:
            continue
        try:
            tier = json.loads(answer).get("tier")
        except (ValueError, AttributeError):
            continue
        if tier == "A" or (tier == "B" and priority >= first.shortlist_priority):
            picked.append(job_id)
    return picked


def _merged(first: triage_run.RunResult, second: triage_run.RunResult) -> triage_run.RunResult:
    return replace(
        first, rules_set=first.rules_set + second.rules_set,
        cached_applied=first.cached_applied + second.cached_applied, sent=first.sent + second.sent,
        applied=first.applied + second.applied, errors=first.errors + second.errors,
        notes_dropped=first.notes_dropped + second.notes_dropped, cost_usd=first.cost_usd + second.cost_usd,
        cap_hit=first.cap_hit or second.cap_hit, skipped_for_cap=first.skipped_for_cap + second.skipped_for_cap)


def run_passes(conn: sqlite3.Connection, config: Config, settings: Settings, client, *,
               track: str | None = None, limit: int | None = None,
               progress: Callable[[str], None] | None = None,
               refresh: Callable[..., object] = refresh_jobs) -> triage_run.RunResult:
    """Both passes, within one `max_cost_usd_per_run`."""
    say = progress or (lambda message: None)
    first = config.triage.first_pass
    if first is None:
        raise ValueError("config/triage.yaml has no first_pass")
    say(f"first pass: {first.model}, {first.jobs_per_request} job(s) per request")
    first_result = run_grouped(conn, first_pass_config(config), plan_first(conn, config, settings,
                               track=track, limit=limit), client, per_request=first.jobs_per_request,
                               progress=say)
    conn.commit()
    if first_result.cap_hit:
        return first_result
    waiting = triage_run.plan_triage(conn, config, settings, track=track)
    picked = shortlist(conn, config, [job.id for job in waiting.to_send])
    if not picked:
        return first_result
    say(f"shortlist: fetching {len(picked)} full description(s)")
    for start in range(0, len(picked), 100):
        chunk = picked[start:start + 100]
        refresh(conn, config, settings, job_ids=chunk, limit=len(chunk))
    deep = triage_run.plan_triage(conn, config, settings, track=track)      # descriptions changed the prompts
    keep = set(picked)
    deep.to_send = [job for job in deep.to_send if job.id in keep]
    deep.users = {key: value for key, value in deep.users.items() if key in keep}
    deep.hashes = {key: value for key, value in deep.hashes.items() if key in keep}
    remaining = max(config.triage.max_cost_usd_per_run - first_result.cost_usd, 0.0)
    say(f"second pass: {config.triage.model} on {len(deep.to_send)} job(s)")
    second = triage_run.run_now(conn, replace(config, triage=config.triage.model_copy(
        update={"max_cost_usd_per_run": remaining})), deep, client, progress=say)
    return _merged(first_result, second)
