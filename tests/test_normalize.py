"""Dedupe and normalization: the rules that decide what counts as one job."""

import pytest

from kitty.normalize import (
    canonical_url,
    company_from_url,
    dedupe_key,
    norm_company,
    norm_location,
    norm_title,
    question_hash,
    same_place,
    same_title,
)


def test_company_suffixes_are_dropped():
    assert norm_company("Jane Street, Inc.") == norm_company("Jane Street")
    assert norm_company("Acme Technologies LLC") == "acme"


def test_titles_ignore_season_and_year_noise():
    assert norm_title("Quantitative Trader Intern (Summer 2027)") == norm_title(
        "Quantitative Trader Internship"
    )


def test_locations_collapse_state_names_and_remote():
    assert norm_location("Waco, Texas") == norm_location("Waco, TX")
    assert norm_location("Remote - US") == "remote"
    assert norm_location(None) == ""


@pytest.mark.parametrize("one, other", [
    ("USA, Eden Prairie, Minnesota, 55344", "Eden Prairie, MN, US"),
    ("Kent, OH, US, 44240", "Kent, Ohio"),
    ("San Jose, California, United States of America", "San Jose CA 95110"),
    ("US - OH, Dayton", "Dayton, OH"),
    ("US-AZ-Phoenix", "Phoenix, AZ"),
    ("USA - California - Santa Clara; USA - Texas - Austin", "Santa Clara, CA,US, US; Austin, TX,US, US"),
    ("Menlo Park, CA, Seattle, WA, New York, NY", "New York, NY, US"),
    ("New York, United States", "NYC"),
    ("Washington, District of Columbia", "Washington, D.C."),
    ("Remote in USA", "US-Remote"),
])
def test_a_place_is_the_same_in_every_spelling(one, other):
    assert same_place(one, other) and same_place(other, one)


@pytest.mark.parametrize("one, other", [
    ("Kent, OH", "Franklin, MA, US"),
    ("Franklin, MA", "Franklin, TN"),
    ("Buffalo, New York", "New York, NY"),
    ("Seattle, Washington", "Washington, DC"),
    ("Texas", "TX, US"),                       # a whole state is not one place
    ("Austin, TX", None),
    ("2 Locations", "3 Locations"),
    ("Hybrid", "Hybrid"),
])
def test_two_places_are_not_the_same(one, other):
    assert not same_place(one, other) and not same_place(other, one)


def test_what_stands_in_brackets_tells_two_titles_apart():
    assert same_title("Software Engineer Intern (Summer 2027)", "Software Engineer Internship - 2027")
    assert not same_title("Software Engineer Intern (Backend)", "Software Engineer Intern (Frontend)")


def test_same_posting_from_two_boards_shares_a_dedupe_key():
    first = dedupe_key("NVIDIA Corporation", "GPU Software Intern", "Santa Clara, California")
    second = dedupe_key("NVIDIA", "GPU Software Internship (Summer 2027)", "Santa Clara, CA")
    assert first == second


def test_tracking_parameters_are_stripped_from_urls():
    assert canonical_url("https://Boards.Greenhouse.io/x/jobs/1?utm_source=a&gh_src=b") == (
        "https://boards.greenhouse.io/x/jobs/1"
    )
    # gh_jid is the job id on a company-hosted Greenhouse page: two postings, two URLs.
    assert canonical_url("https://acme.com/careers/?gh_jid=77&gh_src=x") == (
        "https://acme.com/careers?gh_jid=77"
    )


def test_company_guess_uses_path_for_ats_hosts_and_nothing_for_aggregators():
    assert company_from_url("https://boards.greenhouse.io/hudson-river-trading/jobs/1") == (
        "Hudson River Trading"
    )
    assert company_from_url("https://www.indeed.com/viewjob?jk=1") is None


def test_question_hash_ignores_case_and_punctuation():
    assert question_hash("Why this role?") == question_hash("why this role")
