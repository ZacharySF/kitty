"""What every check returns, and how it is printed."""
from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

LEVELS = ("error", "warn", "info")


@dataclass(frozen=True)
class Finding:
    rule: str
    level: str
    where: str
    message: str


def order(findings: Iterable[Finding]) -> list[Finding]:
    return sorted(findings, key=lambda f: LEVELS.index(f.level))


def report(findings: list[Finding]) -> str:
    if not findings:
        return "no findings"
    places: dict[tuple[str, str, str], list[str]] = {}
    for f in order(findings):  # the same problem in several places is one row
        places.setdefault((f.level, f.rule, f.message), []).append(f.where)
    rows = [f"{level.upper():5} {rule:<16} {'; '.join(dict.fromkeys(where))}\n      {message}" for (level, rule, message), where in places.items()]
    counts = ", ".join(f"{sum(f.level == level for f in findings)} {level}" for level in LEVELS)
    return "\n".join([*rows, counts])
