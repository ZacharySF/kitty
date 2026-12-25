"""The fact bank's shape: a mistake in it is named, never skipped, because a fact nobody read is a claim nobody checked."""
import pytest

from kitty.core.resume import bank
from kitty.core.resume.model import ResumeError


def one(**entry):
    return {"entries": {"lab": {"what": "Lab Assistant, State University", **entry}}}


def fact(**fields):
    return one(facts={"benches": {"fact": "Prepared 24 benches", "source": "roster", **fields}})


@pytest.mark.parametrize("data, message", [
    ("just text", "'entries'"),
    ({"person": "J"}, "'entries'"),
    ({"entries": {}, "gap": ["x"]}, "did you mean 'gaps'"),
    ({"entries": {"lab": None}}, "lab.*'what'"),
    ({"entries": {"lab": "Lab Assistant"}}, "lab.*'what'"),
    (one(what=""), "lab.*'what'"),
    (one(fact={"a": {"fact": "x"}}), "did you mean 'facts'"),
    (one(facts="Prepared 24 benches"), r"lab\.facts.*name each fact"),
    (one(facts=["Prepared 24 benches"]), r"lab\.facts.*name each fact"),
    (one(facts={"benches": "Prepared 24 benches"}), r"lab\.benches.*fact:.*source:"),
    (one(facts={"benches": {"source": "roster"}}), r"lab\.benches.*'fact'"),
    (one(facts={"benches": {"fact": {"Prepared": "24 benches"}}}), r"lab\.benches.*quote the whole line"),
    (fact(confidental="true"), "did you mean 'confidential'"),
    (fact(confidential="maybe"), "true or false"),
    (fact(role="helped"), r"lab\.benches\.role.*assisted"),
    (fact(exact="roughly"), r"lab\.benches\.exact.*estimate"),
    (one(status="nearly"), r"lab\.status.*in progress"),
    (one(start="last spring"), r"lab\.start.*YYYY-MM"),
    (one(tools="Python"), r"lab\.tools.*list"),
])
def test_a_mistake_in_the_bank_is_named_with_its_place(data, message):
    with pytest.raises(ResumeError, match=message):
        bank.parse(data)


def test_an_entry_may_still_be_waiting_for_its_facts():
    assert bank.parse(one(facts=None)).entries["lab"].facts == {}
    assert bank.parse(one()).entries["lab"].tools == ()


def test_capitals_in_fixed_words_do_not_matter():
    entry = bank.parse(one(status="In Progress", facts={"a": {"fact": "x", "role": "Led"}})).entries["lab"]
    assert (entry.status, entry.facts["a"].role) == ("in progress", "led")


def test_a_bank_read_from_disk_keeps_every_word_and_understands_no(tmp_path):
    path = tmp_path / "bank.yaml"
    path.write_text("entries:\n  shop:\n    what: Clerk, Corner Shop, Toronto, ON\n    start: 2024-06\n    tools: [3.10, NO]\n"
                    "    facts:\n      a: {fact: Opened at 07:30, source: said, confidential: false}\n      b: {fact: x, confidential: yes}\n", encoding="utf-8")
    entry = bank.load(path).entries["shop"]
    assert (entry.start, entry.tools, entry.facts["a"].text) == ("2024-06", ("3.10", "NO"), "Opened at 07:30")
    assert (entry.facts["a"].confidential, entry.facts["b"].confidential) == (False, True)


def test_a_fact_cut_short_by_a_hash_or_lost_to_a_repeated_name_is_refused(tmp_path):
    path = tmp_path / "bank.yaml"
    path.write_text("entries:\n  shop:\n    what: Clerk\n    facts:\n      a:\n        fact: Ranked #1 of 40 reps\n", encoding="utf-8")
    with pytest.raises(ResumeError, match="line 6.*#1 of 40 reps"):
        bank.load(path)
    path.write_text("entries:\n  shop:\n    what: Clerk\n    facts:\n      a: {fact: One}\n      a: {fact: Two}\n", encoding="utf-8")
    with pytest.raises(ResumeError, match="'a' is written twice"):
        bank.load(path)
