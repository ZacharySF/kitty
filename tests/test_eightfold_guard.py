import pytest

from kitty.core.apply.guard import Request, policy

ORIGIN = "https://globalfoundries.eightfold.ai"


def _request(method, path, *, navigation=False, origin=ORIGIN):
    return Request(method, origin, path, frozenset(), None, navigation, None)


@pytest.mark.parametrize("method, path, navigation, origin, verdict", [
    ("PUT", "/api/application/v2/draft_applications", False, ORIGIN, "continue"),
    ("POST", "/api/application/v2/draft_applications", False, ORIGIN, "continue"),
    ("POST", "/api/application/v2/applications", False, ORIGIN, "fail"),
    ("POST", "/api/application/v2/draft_applications/submit", False, ORIGIN, "fail"),
    ("GET", "/careers/apply/submit", True, ORIGIN, "fail"),
    ("PUT", "/api/application/v2/draft_applications", False, "https://careers.example.com", "fail"),
])
def test_eightfold_allows_only_its_draft_autosave(method, path, navigation, origin, verdict):
    decision = policy(_request(method, path, navigation=navigation, origin=origin), "eightfold", [])
    assert decision.verdict == verdict
